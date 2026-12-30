
const { google } = require("googleapis");

const oauth2Client = new google.auth.OAuth2(
  process.env.GMAIL_CLIENT_ID,
  process.env.GMAIL_CLIENT_SECRET,
  "https://developers.google.com/oauthplayground"
);

oauth2Client.setCredentials({
  refresh_token: process.env.GMAIL_REFRESH_TOKEN
});

const gmail = google.gmail({
  version: "v1",
  auth: oauth2Client
});

function decodeMessage(data) {
  if (!data) return "";

  return Buffer.from(
    data.replace(/-/g, "+").replace(/_/g, "/"),
    "base64"
  ).toString("utf8");
}

function getBody(payload) {
  if (!payload) return "";

  let body = "";

  if (payload.body?.data) {
    body += decodeMessage(payload.body.data) + "\n";
  }

  for (const part of payload.parts || []) {
    body += getBody(part) + "\n";
  }

  return body;
}

function limparTexto(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

async function buscarTransferencias() {
  const response = await gmail.users.messages.list({
    userId: "me",
    q: "newer_than:30d from:nubank",
    maxResults: 50
  });

  const messages = response.data.messages || [];
  const transferencias = [];

  for (const message of messages) {
    const result = await gmail.users.messages.get({
      userId: "me",
      id: message.id,
      format: "full"
    });

    const payload = result.data.payload;
    const headers = payload.headers || [];

    const from = headers.find(
      h => h.name.toLowerCase() === "from"
    )?.value || "";

    if (!/@nubank\.com\.br/i.test(from)) {
      continue;
    }

    const body = limparTexto(getBody(payload));

    const payerMatch = body.match(
      /Você recebeu uma transferência de (.+?) e o valor já tá na sua conta/i
    );

    const amountMatch = body.match(
      /Valor recebido:\s*R\$\s*([\d.,]+)/i
    );

    if (!payerMatch || !amountMatch) {
      continue;
    }

    const amountCents = Number(
      amountMatch[1]
        .replace(/\./g, "")
        .replace(",", "")
    );

    // Aceitar somente valores entre R$ 1,00 e R$ 200,00
    if (
      !Number.isSafeInteger(amountCents) ||
      amountCents < 100 ||
      amountCents > 20000
    ) {
      continue;
    }

    transferencias.push({
      messageId: message.id,
      payer: payerMatch[1].trim(),
      amountCents,
      internalDate: result.data.internalDate
    });
  }

  console.log(
    `Gmail: ${transferencias.length} transferência(s) identificada(s).`
  );

  return transferencias;
}

module.exports = {
  buscarTransferencias
};
