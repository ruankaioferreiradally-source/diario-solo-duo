
const { google } = require("googleapis");

// =========================================
// AUTENTICAÇÃO GMAIL
// =========================================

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

// =========================================
// CONFIGURAÇÕES
// =========================================

const CONFIG = {
  remetentePermitido: /@nubank\.com\.br/i,
  valorMinimo: 100,
  valorMaximo: 20000,
  diasBusca: 7,
  maxResultados: 10,
  intervaloConsulta: 60000
};

let ultimaConsulta = 0;
let cacheTransferencias = [];
let consultaEmAndamento = null;

// =========================================
// DECODIFICAÇÃO
// =========================================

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

// =========================================
// LIMPEZA DO TEXTO
// =========================================

function limparTexto(texto) {
  return String(texto || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, n) =>
      String.fromCharCode(Number(n))
    )
    .replace(/\s+/g, " ")
    .trim();
}

// =========================================
// NORMALIZAÇÃO
// =========================================

function normalizarNome(nome) {
  return String(nome || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function converterValor(valor) {
  if (!valor) return null;

  let normalizado = valor.trim().replace(/[^\d.,]/g, "");

  if (normalizado.includes(",")) {
    normalizado = normalizado
      .replace(/\./g, "")
      .replace(",", ".");
  }

  const numero = Number(normalizado);

  if (!Number.isFinite(numero)) return null;

  return Math.round(numero * 100);
}

// =========================================
// IDENTIFICAÇÃO DA TRANSFERÊNCIA
// =========================================

function extrairPagador(body) {
  const padroes = [
    /Você recebeu uma transferência de (.+?) e o valor já tá na sua conta/i,
    /Você recebeu uma transferência de (.+?)(?:\.|,|$)/i
  ];

  for (const padrao of padroes) {
    const resultado = body.match(padrao);

    if (resultado?.[1]) {
      return resultado[1].trim();
    }
  }

  return null;
}

function extrairValor(body) {
  const padroes = [
    /Valor recebido:\s*R\$\s*([\d.,]+)/i,
    /Valor da transferência:\s*R\$\s*([\d.,]+)/i
  ];

  for (const padrao of padroes) {
    const resultado = body.match(padrao);

    if (resultado?.[1]) {
      return converterValor(resultado[1]);
    }
  }

  return null;
}

// =========================================
// DATA
// =========================================

function formatarData(timestamp) {
  const data = new Date(timestamp);

  return {
    date: data.toLocaleDateString("pt-BR", {
      timeZone: "America/Bahia"
    }),

    time: data.toLocaleTimeString("pt-BR", {
      timeZone: "America/Bahia",
      hour: "2-digit",
      minute: "2-digit"
    })
  };
}

// =========================================
// BUSCAR TRANSFERÊNCIAS
// =========================================

async function buscarTransferencias() {
  const agora = Date.now();

  // Evita duas consultas simultâneas.
  if (consultaEmAndamento) {
    return consultaEmAndamento;
  }

  // Evita consumir a quota com consultas repetidas.
  if (agora - ultimaConsulta < CONFIG.intervaloConsulta) {
    console.log("Gmail: intervalo mínimo entre consultas ainda ativo.");

    return cacheTransferencias;
  }

  consultaEmAndamento = (async () => {
    try {
      console.log("Gmail: iniciando consulta controlada...");

      const response = await gmail.users.messages.list({
        userId: "me",
        q: `newer_than:${CONFIG.diasBusca}d from:nubank`,
        maxResults: CONFIG.maxResultados
      });

      const messages = response.data.messages || [];
      const transferencias = [];
      const idsProcessados = new Set();

      for (const message of messages) {
        if (!message.id || idsProcessados.has(message.id)) {
          continue;
        }

        idsProcessados.add(message.id);

        const result = await gmail.users.messages.get({
          userId: "me",
          id: message.id,
          format: "full"
        });

        const payload = result.data.payload;
        const headers = payload?.headers || [];

        const from = headers.find(
          h => h.name?.toLowerCase() === "from"
        )?.value || "";

        if (!CONFIG.remetentePermitido.test(from)) {
          continue;
        }

        const body = limparTexto(getBody(payload));

        const payer = extrairPagador(body);
        const amountCents = extrairValor(body);

        if (!payer || !amountCents) {
          continue;
        }

        if (
          !Number.isSafeInteger(amountCents) ||
          amountCents < CONFIG.valorMinimo ||
          amountCents > CONFIG.valorMaximo
        ) {
          continue;
        }

        const timestamp = Number(result.data.internalDate);

        if (!Number.isFinite(timestamp) || timestamp <= 0) {
          continue;
        }

        const dataFormatada = formatarData(timestamp);

        transferencias.push({
          messageId: message.id,

          payer,
          payerNormalized: normalizarNome(payer),

          amountCents,
          amount: (amountCents / 100).toFixed(2),

          bankOrigin: "Não identificado",
          bankDestination: "Nubank",

          sender: from,

          date: dataFormatada.date,
          time: dataFormatada.time,

          internalDate: timestamp,

          status: "pending"
        });
      }

      cacheTransferencias = transferencias;
      ultimaConsulta = Date.now();

      console.log(
        `Gmail: ${transferencias.length} transferência(s) identificada(s).`
      );

      return transferencias;

    } catch (error) {
      console.error(
        "Erro na consulta Gmail:",
        error.message || error
      );

      throw error;

    } finally {
      consultaEmAndamento = null;
    }
  })();

  return consultaEmAndamento;
}

// =========================================
// EXPORTAÇÕES
// =========================================

module.exports = {
  buscarTransferencias,
  normalizarNome
};
