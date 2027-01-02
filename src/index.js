
require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ChannelType,
  PermissionsBitField,
  SlashCommandBuilder,
  REST,
  Routes
} = require("discord.js");

const pool = require("./database/connection");
const initializeDatabase = require("./database/init");
const {
  buscarTransferencias,
  normalizarNome
} = require("./services/gmail");

const ADMIN_ROLE_IDS = new Set([
  "1586652158592557136",
  "1587360089281663078",
  "1587360367418409070"
]);

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

function isAdmin(interaction) {
  const roles = interaction.member?.roles;

  if (roles?.cache) {
    return [...roles.cache.keys()].some(id =>
      ADMIN_ROLE_IDS.has(id)
    );
  }

  if (Array.isArray(roles)) {
    return roles.some(id => ADMIN_ROLE_IDS.has(id));
  }

  return false;
}


async function getSetting(key, fallback = null) {
  const result = await pool.query(
    "SELECT setting_value FROM app_settings WHERE setting_key = $1",
    [key]
  );

  const value = result.rows[0]?.setting_value;

  return value !== undefined && value !== null
    ? String(value)
    : fallback;
}

async function setSetting(key, value) {
  await pool.query(
    `INSERT INTO app_settings ("key", setting_key, setting_value)
     VALUES ($1, $1, $2)
     ON CONFLICT ("key")
     DO UPDATE SET
       setting_key = EXCLUDED.setting_key,
       setting_value = EXCLUDED.setting_value,
       updated_at = CURRENT_TIMESTAMP`,
    [key, String(value)]
  );
}

function money(cents) {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });
}

function validName(value) {
  return typeof value === "string" &&
    value.trim().length > 0 &&
    value.trim().length <= 100;
}

const commands = [
  new SlashCommandBuilder()
    .setName("painel")
    .setDescription("Envia o painel de suporte"),

  new SlashCommandBuilder()
  .setName("painel-vagas")
  .setDescription("Envia o painel público de vagas")
  .addChannelOption(option =>
    option
      .setName("canal")
      .setDescription("Canal onde o painel será publicado")
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(true)
  ),

    new SlashCommandBuilder()
    .setName("resolver-solicitacao")
    .setDescription("Adiciona os botões para resolver uma solicitação pendente")
    .addIntegerOption(option =>
      option
        .setName("numero")
        .setDescription("Número da solicitação")
        .setMinValue(1)
        .setRequired(true)
    ),

    new SlashCommandBuilder()
    .setName("criar-solicitacao-teste")
    .setDescription("Cria uma solicitação de vaga para teste")
    .addStringOption(o =>
      o.setName("modo")
        .setDescription("Modalidade da vaga")
        .setRequired(true)
        .addChoices(
          { name: "Solo", value: "solo" },
          { name: "Duo", value: "duo" }
        )
    )
    .addStringOption(o =>
      o.setName("nome")
        .setDescription("Nome do responsável")
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("nick")
        .setDescription("Nick do responsável")
        .setRequired(true)
    )
    .addIntegerOption(o =>
      o.setName("valor_centavos")
        .setDescription("Valor de teste em centavos")
        .setMinValue(1)
        .setMaxValue(20000)
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("parceiro")
        .setDescription("Nome do parceiro (somente Duo)")
        .setRequired(false)
    )
    .addStringOption(o =>
      o.setName("nick_parceiro")
        .setDescription("Nick do parceiro (somente Duo)")
        .setRequired(false)
    ),
  
  new SlashCommandBuilder()
    .setName("criar-vaga")
    .setDescription("Cria uma vaga Solo ou Duo")
    .addStringOption(o =>
      o.setName("modo")
        .setDescription("Modalidade da vaga")
        .setRequired(true)
        .addChoices(
          { name: "Solo", value: "solo" },
          { name: "Duo", value: "duo" }
        )
    )
    .addStringOption(o =>
      o.setName("nome")
        .setDescription("Nome do responsável pelo pagamento")
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("nick")
        .setDescription("Nick do responsável no Free Fire")
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("parceiro")
        .setDescription("Nome do parceiro (somente Duo)")
        .setRequired(false)
    )
    .addStringOption(o =>
      o.setName("nick_parceiro")
        .setDescription("Nick do parceiro (somente Duo)")
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("criar-vaga-teste")
    .setDescription("Cria uma vaga de teste com valor definido pela administração")
    .addStringOption(o =>
      o.setName("modo")
        .setDescription("Modalidade da vaga")
        .setRequired(true)
        .addChoices(
          { name: "Solo", value: "solo" },
          { name: "Duo", value: "duo" }
        )
    )
    .addStringOption(o =>
      o.setName("nome")
        .setDescription("Nome do responsável")
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("nick")
        .setDescription("Nick do responsável no Free Fire")
        .setRequired(true)
    )
    .addIntegerOption(o =>
      o.setName("valor_centavos")
        .setDescription("Valor em centavos (500 = R$ 5,00)")
        .setMinValue(1)
        .setMaxValue(20000)
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("parceiro")
        .setDescription("Nome do parceiro (somente Duo)")
        .setRequired(false)
    )
    .addStringOption(o =>
      o.setName("nick_parceiro")
        .setDescription("Nick do parceiro (somente Duo)")
        .setRequired(false)
    ),
   new SlashCommandBuilder()
    .setName("listar-vagas")
    .setDescription("Lista as vagas disponíveis"),
  
  new SlashCommandBuilder()
    .setName("minhas-vagas")
    .setDescription("Consulta suas vagas"),

  new SlashCommandBuilder()
    .setName("configurar-vagas")
    .setDescription("Configura valores e canais das vagas")
    .addIntegerOption(o =>
      o.setName("preco_solo")
        .setDescription("Preço da vaga Solo em centavos")
        .setMinValue(1)
        .setRequired(true)
    )
    .addIntegerOption(o =>
      o.setName("preco_duo")
        .setDescription("Preço da vaga Duo em centavos")
        .setMinValue(1)
        .setRequired(true)
    )
    .addChannelOption(o =>
      o.setName("categoria")
        .setDescription("Categoria dos canais privados das vagas")
        .addChannelTypes(ChannelType.GuildCategory)
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("pix")
        .setDescription("Chave Pix para exibição")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("verificar-gmail")
    .setDescription("Consulta transferências encontradas no Gmail"),

  new SlashCommandBuilder()
    .setName("confirmar-pagamento")
    .setDescription("Confirma um pagamento após validação")
    .addIntegerOption(o =>
      o.setName("vaga")
        .setDescription("Número da vaga")
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("email_id")
        .setDescription("ID da mensagem do Gmail")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("anunciar")
    .setDescription("Envia um anúncio em um canal")
    .addChannelOption(o =>
      o.setName("canal")
        .setDescription("Canal do anúncio")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("mensagem")
        .setDescription("Conteúdo do anúncio")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("registrar")
    .setDescription("Cadastra seu jogador do Free Fire")
    .addStringOption(o =>
      o.setName("id_free_fire")
        .setDescription("Seu ID do Free Fire")
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("nick")
        .setDescription("Seu nick no Free Fire")
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("registrar-admin")
    .setDescription("Cadastra um jogador em nome de outro usuário")
    .addUserOption(o =>
      o.setName("jogador")
        .setDescription("Usuário do Discord")
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("id_free_fire")
        .setDescription("ID do Free Fire")
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("nick")
        .setDescription("Nick no Free Fire")
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("consultar")
    .setDescription("Consulta um jogador pelo ID do Free Fire")
    .addStringOption(o =>
      o.setName("id_free_fire")
        .setDescription("ID do Free Fire")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("listar-jogadores")
    .setDescription("Lista os jogadores cadastrados"),

  new SlashCommandBuilder()
    .setName("mensagem-massa")
    .setDescription("Prepara mensagem para canais registrados")
    .addStringOption(o =>
      o.setName("destino")
        .setDescription("Quais canais receberão a mensagem")
        .setRequired(true)
        .addChoices(
          { name: "Tickets abertos", value: "tickets_open" },
          { name: "Tickets arquivados", value: "tickets_closed" },
          { name: "Vagas", value: "vacancies" }
        )
    )
    .addStringOption(o =>
      o.setName("mensagem")
        .setDescription("Mensagem a ser enviada")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("testar-gmail")
    .setDescription("Testa a conexão com o Gmail")
].map(command => command.toJSON());

// ======================================
// PÁGINA DE JOGADORES
// ======================================

async function createPlayersPage(requestedPage) {
  const pageSize = 10;

  const count = await pool.query(
    "SELECT COUNT(*)::int AS total FROM players"
  );

  const total = count.rows[0].total;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(
    Math.max(0, requestedPage),
    totalPages - 1
  );

  const result = await pool.query(
    `SELECT discord_user_id, free_fire_id, nickname, status
     FROM players
     ORDER BY id DESC
     LIMIT $1 OFFSET $2`,
    [pageSize, page * pageSize]
  );

  const embed = new EmbedBuilder()
    .setColor("#2563EB")
    .setTitle("📋 JOGADORES CADASTRADOS")
    .setDescription(
      total === 0
        ? "Nenhum jogador cadastrado."
        : result.rows.map((p, i) =>
            `**${page * pageSize + i + 1}. ${p.nickname}**\n` +
            `🆔 Free Fire: \`${p.free_fire_id}\`\n` +
            `👤 Discord: <@${p.discord_user_id}>\n` +
            `📌 Status: ${p.status || "active"}`
          ).join("\n\n")
    )
    .setFooter({
      text: `Página ${page + 1}/${totalPages} • Total: ${total}`
    });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`lista_jogadores_${page - 1}`)
      .setLabel("Anterior")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page === 0 || total === 0),

    new ButtonBuilder()
      .setCustomId(`lista_jogadores_${page + 1}`)
      .setLabel("Próxima")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(page >= totalPages - 1 || total === 0)
  );

  return { embeds: [embed], components: [row] };
}

// ======================================
// CRIAÇÃO DE VAGA
// ======================================

async function criarVaga(interaction, teste = false) {
  const modo = interaction.options.getString("modo");
  const nome = interaction.options.getString("nome").trim();
  const nick = interaction.options.getString("nick").trim();
  const parceiro = interaction.options.getString("parceiro")?.trim();
  const nickParceiro = interaction.options.getString("nick_parceiro")?.trim();

  if (!validName(nome) || !validName(nick)) {
    return interaction.reply({
      content: "❌ Informe nome e nick válidos.",
      ephemeral: true
    });
  }

  if (
    modo === "duo" &&
    (!validName(parceiro) || !validName(nickParceiro))
  ) {
    return interaction.reply({
      content: "❌ Para uma vaga Duo, informe o nome e o nick do parceiro.",
      ephemeral: true
    });
  }

  if (modo === "solo" && (parceiro || nickParceiro)) {
    return interaction.reply({
      content: "❌ Vagas Solo não aceitam dados de parceiro.",
      ephemeral: true
    });
  }

  const categoryId = await getSetting("vacancy_category_id");
  const category = categoryId
    ? interaction.guild.channels.cache.get(categoryId)
    : null;

  if (!category || category.type !== ChannelType.GuildCategory) {
    return interaction.reply({
      content: "❌ A categoria das vagas ainda não foi configurada.",
      ephemeral: true
    });
  }

  const priceKey = modo === "solo" ? "price_solo" : "price_duo";

const amount = teste
  ? interaction.options.getInteger("valor_centavos")
  : Number(await getSetting(priceKey));

  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return interaction.reply({
      content: "❌ O preço desta modalidade não está configurado.",
      ephemeral: true
    });
  }

  await interaction.deferReply({ ephemeral: true });

  const result = await pool.query(
  `INSERT INTO vacancies (
    mode, creator_discord_id, creator_name, creator_nick,
    partner_name, partner_nick, amount_cents, is_test
  )
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
  RETURNING id`,
  [
    modo,
    interaction.user.id,
    nome,
    nick,
    modo === "duo" ? parceiro : null,
    modo === "duo" ? nickParceiro : null,
    amount,
    teste
  ]
);
  const vacancyId = result.rows[0].id;

  try {
    const channel = await interaction.guild.channels.create({
  name: `vaga-${String(vacancyId).padStart(3, "0")}-${teste ? "teste" : "pendente"}`,
      type: ChannelType.GuildText,
      parent: category.id,
      permissionOverwrites: [
        {
          id: interaction.guild.roles.everyone.id,
          deny: [PermissionsBitField.Flags.ViewChannel]
        },
        {
          id: interaction.user.id,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ReadMessageHistory
          ]
        },
        {
          id: client.user.id,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ManageChannels,
            PermissionsBitField.Flags.ReadMessageHistory
          ]
        },
        ...[...ADMIN_ROLE_IDS].map(roleId => ({
          id: roleId,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ReadMessageHistory
          ]
        }))
      ]
    });

    await pool.query(
      "UPDATE vacancies SET channel_id = $1 WHERE id = $2",
      [channel.id, vacancyId]
    );

    const pix = await getSetting("pix_key", "Chave não configurada");

    const embed = new EmbedBuilder()
      .setColor("#D4AF37")
      .setTitle(`🎮 VAGA #${vacancyId} • ${modo.toUpperCase()}`)
      .setDescription(
        `**Responsável:** ${nome}\n` +
        `**Nick:** ${nick}\n` +
        (modo === "duo"
          ? `**Parceiro:** ${parceiro}\n**Nick do parceiro:** ${nickParceiro}\n`
          : "") +
        `\n**Valor total:** ${money(amount)}\n` +
        (teste ? "**🧪 VAGA DE TESTE — NÃO REALIZE PAGAMENTO.**\n" : "") +
        `**Pagamento:** Aguardando confirmação\n\n` +
        `**Chave Pix:** \`${pix}\`\n\n` +
        "O responsável pela vaga é quem realiza o pagamento. " +
        "O parceiro da modalidade Duo não paga outro valor."
      )
      .setFooter({ text: "DIÁRIO SOLO DUO" })
      .setTimestamp();

    await channel.send({ embeds: [embed] });

    return interaction.editReply({
  content: teste
    ? `🧪 Vaga de TESTE #${vacancyId} criada: ${channel}. Não realize pagamento.`
    : `✅ Vaga #${vacancyId} criada: ${channel}`
});

  } catch (error) {
    console.error("Erro ao criar canal da vaga:", error);

    await pool.query(
      "UPDATE vacancies SET status = 'cancelled' WHERE id = $1",
      [vacancyId]
    );

    return interaction.editReply({
      content: "❌ Não foi possível criar o canal. A vaga foi cancelada."
    });
  }
}

// ======================================
// LISTAGEM DE VAGAS
// ======================================

async function listarVagas(interaction, apenasMinhas = false) {
  const query = apenasMinhas
    ? `SELECT id, mode, creator_name, creator_nick,
              amount_cents, status, channel_id
       FROM vacancies
       WHERE creator_discord_id = $1
       ORDER BY id DESC LIMIT 15`
    : `SELECT id, mode, creator_name, creator_nick,
              amount_cents, status, channel_id
       FROM vacancies
       WHERE status = 'awaiting_payment'
       ORDER BY id DESC LIMIT 15`;

  const result = await pool.query(
    query,
    apenasMinhas ? [interaction.user.id] : []
  );

  const embed = new EmbedBuilder()
    .setColor("#2563EB")
    .setTitle(apenasMinhas ? "📋 MINHAS VAGAS" : "🎮 VAGAS DISPONÍVEIS")
    .setDescription(
      result.rows.length
        ? result.rows.map(v =>
            `**Vaga #${v.id} • ${v.mode.toUpperCase()}**\n` +
            `Responsável: ${v.creator_name}\n` +
            `Valor: ${money(v.amount_cents)}\n` +
            `Status: ${v.status}\n` +
            (v.channel_id ? `Canal: <#${v.channel_id}>` : "")
          ).join("\n\n")
        : "Nenhuma vaga encontrada."
    );

  return interaction.reply({
    embeds: [embed],
    ephemeral: true
  });
}

// ======================================
// PAGAMENTO
// ======================================


async function confirmarPagamento(interaction) {
  const vacancyId = interaction.options.getInteger("vaga");
  const emailId = interaction.options.getString("email_id").trim();

  await interaction.deferReply({ ephemeral: true });

const testCheck = await pool.query(
  "SELECT is_test FROM vacancies WHERE id = $1",
  [vacancyId]
);

if (!testCheck.rows.length) {
  return interaction.editReply("❌ Vaga não encontrada.");
}

if (testCheck.rows[0].is_test === true) {
  return interaction.editReply(
    "🧪 Esta é uma vaga de TESTE. Pagamentos reais não podem ser confirmados nela."
  );
}

let transfers;

  try {
    transfers = await buscarTransferencias();
  } catch (error) {
    console.error("Erro ao consultar Gmail:", error);
    return interaction.editReply(
      "❌ Não foi possível consultar o Gmail."
    );
  }

  const transfer = transfers.find(
    t => t.messageId === emailId
  );

  if (!transfer) {
    return interaction.editReply(
      "❌ Transferência não encontrada no Gmail."
    );
  }

  let clientDb;
  let vacancy;
  let transactionStarted = false;

  try {
    clientDb = await pool.connect();

    await clientDb.query("BEGIN");
    transactionStarted = true;

    const vacancyResult = await clientDb.query(
      `SELECT *
       FROM vacancies
       WHERE id = $1
       FOR UPDATE`,
      [vacancyId]
    );

    vacancy = vacancyResult.rows[0];

    if (!vacancy) {
      throw new Error("Vaga não encontrada.");
    }

    if (vacancy.is_test === true) {
  throw new Error("Esta é uma vaga de TESTE. Pagamentos reais não podem ser confirmados nela.");
    }

    if (vacancy.payment_status === "paid") {
      throw new Error("Esta vaga já está marcada como paga.");
    }

    const payerMatches =
      normalizarNome(transfer.payer) ===
      normalizarNome(vacancy.creator_name);

    const amountMatches =
      Number(transfer.amountCents) ===
      Number(vacancy.amount_cents);

    if (!payerMatches || !amountMatches) {
      throw new Error(
        "Nome ou valor não corresponde aos dados da vaga. " +
        "Nenhuma confirmação foi realizada."
      );
    }

    const usedEmail = await clientDb.query(
      `SELECT vacancy_id
       FROM payments
       WHERE gmail_message_id = $1
       FOR UPDATE`,
      [emailId]
    );

    if (
      usedEmail.rows.length &&
      Number(usedEmail.rows[0].vacancy_id) !== Number(vacancyId)
    ) {
      throw new Error(
        "Este e-mail já foi utilizado em outra vaga."
      );
    }

    const confirmedPayment = await clientDb.query(
      `SELECT id
       FROM payments
       WHERE vacancy_id = $1
       AND status = 'confirmed'
       LIMIT 1
       FOR UPDATE`,
      [vacancyId]
    );

    if (confirmedPayment.rows.length) {
      throw new Error(
        "Já existe um pagamento confirmado para esta vaga."
      );
    }

    const manualPayment = await clientDb.query(
      `SELECT id
       FROM payments
       WHERE vacancy_id = $1
       AND status = 'manual_review'
       ORDER BY id DESC
       LIMIT 1
       FOR UPDATE`,
      [vacancyId]
    );

    const paymentData = [
      emailId,
      transfer.payer,
      transfer.amountCents,
      transfer.bankDestination || "Nubank",
      transfer.internalDate
    ];

    if (manualPayment.rows.length) {
      await clientDb.query(
        `UPDATE payments
         SET gmail_message_id = $1,
             payer_name = $2,
             amount_cents = $3,
             bank_destination = $4,
             payment_date = TO_TIMESTAMP($5 / 1000.0),
             status = 'confirmed',
             confirmed_at = CURRENT_TIMESTAMP
         WHERE id = $6`,
        [
          ...paymentData,
          manualPayment.rows[0].id
        ]
      );

    } else {
      await clientDb.query(
        `INSERT INTO payments (
          vacancy_id,
          gmail_message_id,
          payer_name,
          amount_cents,
          bank_destination,
          payment_date,
          status,
          confirmed_at
        )
        VALUES (
          $1, $2, $3, $4, $5,
          TO_TIMESTAMP($6 / 1000.0),
          'confirmed',
          CURRENT_TIMESTAMP
        )`,
        [
          vacancyId,
          ...paymentData
        ]
      );
    }

    await clientDb.query(
      `UPDATE vacancies
       SET status = 'paid',
           payment_status = 'paid',
           paid_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [vacancyId]
    );

    await clientDb.query("COMMIT");
    transactionStarted = false;

  } catch (error) {
    if (clientDb && transactionStarted) {
      try {
        await clientDb.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Erro no rollback:", rollbackError);
      }
    }

    console.error("Erro ao confirmar pagamento:", error);

    if (error.code === "23505") {
      return interaction.editReply(
        "❌ Este pagamento já foi registrado ou utilizado."
      );
    }

    return interaction.editReply(
      `❌ ${error.message || "Não foi possível confirmar o pagamento."}`
    );

  } finally {
    if (clientDb) {
      clientDb.release();
    }
  }

  const channel = vacancy.channel_id
    ? await interaction.guild.channels.fetch(
        vacancy.channel_id
      ).catch(() => null)
    : null;

  if (channel) {
    await channel.setName(
      `vaga-${String(vacancyId).padStart(3, "0")}-paga`
    ).catch(console.error);

    await channel.send({
      embeds: [
        new EmbedBuilder()
          .setColor("#16A34A")
          .setTitle("✅ PAGAMENTO CONFIRMADO")
          .setDescription(
            `Vaga: #${vacancyId}\n` +
            `Responsável: ${vacancy.creator_name}\n` +
            `Valor: ${money(vacancy.amount_cents)}`
          )
          .setTimestamp()
      ]
    }).catch(console.error);
  }

  return interaction.editReply(
    `✅ Pagamento da vaga #${vacancyId} confirmado!`
  );
}

// ======================================
// MENSAGEM EM MASSA COM CONFIRMAÇÃO
// ======================================

async function prepararMensagemMassa(interaction) {
  const destino = interaction.options.getString("destino");
  const mensagem = interaction.options.getString("mensagem");

  let result;

  if (destino === "tickets_open" || destino === "tickets_closed") {
    const status = destino === "tickets_open" ? "open" : "closed";

    result = await pool.query(
      "SELECT channel_id FROM tickets WHERE status = $1 AND channel_id IS NOT NULL",
      [status]
    );
  } else {
    result = await pool.query(
      "SELECT channel_id FROM vacancies WHERE channel_id IS NOT NULL AND status <> 'cancelled'"
    );
  }

  const ids = [...new Set(result.rows.map(r => r.channel_id))];

  if (!ids.length) {
    return interaction.reply({
      content: "Não encontrei canais registrados para esse destino.",
      ephemeral: true
    });
  }

  const saved = await pool.query(
    `INSERT INTO mass_messages (
      admin_discord_id, message_content, target_type, total_targets
    )
    VALUES ($1, $2, $3, $4)
    RETURNING id`,
    [interaction.user.id, mensagem, destino, ids.length]
  );

  const massId = saved.rows[0].id;

  for (const channelId of ids) {
    await pool.query(
      `INSERT INTO mass_message_targets (mass_message_id, channel_id)
       VALUES ($1, $2)`,
      [massId, channelId]
    );
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`massa_confirmar_${massId}`)
      .setLabel("Confirmar envio")
      .setStyle(ButtonStyle.Success),

    new ButtonBuilder()
      .setCustomId(`massa_cancelar_${massId}`)
      .setLabel("Cancelar")
      .setStyle(ButtonStyle.Danger)
  );

  return interaction.reply({
    content:
      `**Prévia da mensagem em massa**\n\n` +
      `Destino: ${destino}\n` +
      `Canais: ${ids.length}\n\n` +
      `Mensagem:\n${mensagem}\n\n` +
      "Confirme para iniciar o envio.",
    components: [row],
    ephemeral: true
  });
}

async function executarMensagemMassa(interaction, massId) {
  const mass = await pool.query(
    "SELECT * FROM mass_messages WHERE id = $1",
    [massId]
  );

  if (!mass.rows.length) {
    return interaction.reply({
      content: "Mensagem em massa não encontrada.",
      ephemeral: true
    });
  }

  const data = mass.rows[0];

  if (data.admin_discord_id !== interaction.user.id) {
    return interaction.reply({
      content: "Somente quem preparou o envio pode confirmá-lo.",
      ephemeral: true
    });
  }

  await interaction.update({
    content: "⏳ Envio iniciado. Aguarde o relatório final.",
    components: []
  });

  const targets = await pool.query(
    `SELECT id, channel_id
     FROM mass_message_targets
     WHERE mass_message_id = $1 AND status = 'pending'`,
    [massId]
  );

  let success = 0;
  let failure = 0;

  for (const target of targets.rows) {
    try {
      const channel = await interaction.guild.channels.fetch(
        target.channel_id
      );

      if (!channel || !channel.isTextBased()) {
        throw new Error("Canal indisponível");
      }

      await channel.send({
        embeds: [
          new EmbedBuilder()
            .setColor("#2563EB")
            .setTitle("📢 COMUNICADO")
            .setDescription(data.message_content)
            .setFooter({ text: "DIÁRIO SOLO DUO" })
            .setTimestamp()
        ]
      });

      await pool.query(
        `UPDATE mass_message_targets
         SET status = 'sent', sent_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [target.id]
      );

      success++;

    } catch (error) {
      failure++;

      await pool.query(
        `UPDATE mass_message_targets
         SET status = 'failed', error_message = $2
         WHERE id = $1`,
        [target.id, String(error.message).slice(0, 500)]
      );
    }

    // Intervalo para reduzir o risco de atingir limites de envio.
    await new Promise(resolve => setTimeout(resolve, 1100));
  }

  await pool.query(
    `UPDATE mass_messages
     SET success_count = $1, failure_count = $2
     WHERE id = $3`,
    [success, failure, massId]
  );

  return interaction.editReply({
    content:
      `✅ **Envio finalizado**\n\n` +
      `Total: ${targets.rows.length}\n` +
      `Enviadas: ${success}\n` +
      `Falhas: ${failure}`
  });
}

// ======================================
// INICIALIZAÇÃO
// ======================================

client.once("ready", async () => {
  console.log(`Bot conectado como ${client.user.tag}`);

  try {
    await initializeDatabase();

    const rest = new REST({ version: "10" })
      .setToken(process.env.DISCORD_TOKEN);

    await rest.put(
      Routes.applicationGuildCommands(
        process.env.CLIENT_ID,
        process.env.GUILD_ID
      ),
      { body: commands }
    );

    console.log("Banco verificado e comandos registrados.");

        // Iniciar painel administrativo.
    try {
      const { startAdminPanel } = require("../admin-panel/server");
      await startAdminPanel();
    } catch (panelError) {
      console.error("Erro ao iniciar painel administrativo:", panelError);
    }

  } catch (error) {
    console.error("Erro na inicialização:", error);
  }
});

// ======================================
// INTERAÇÕES
// ======================================

client.on("interactionCreate", async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      const command = interaction.commandName;

      // PAINEL DE SUPORTE
      if (command === "painel") {
        const embed = new EmbedBuilder()
          .setColor("#2563EB")
          .setTitle("🎫 DIÁRIO SOLO DUO")
          .setDescription(
            "Precisa de ajuda?\nClique abaixo para abrir um atendimento privado."
          );

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId("abrir_ticket")
            .setLabel("Abrir atendimento")
            .setEmoji("🎫")
            .setStyle(ButtonStyle.Primary)
        );

        return interaction.reply({ embeds: [embed], components: [row] });
      }

      // PAINEL DE VAGAS
if (command === "painel-vagas") {
  if (!isAdmin(interaction)) {
    return interaction.reply({
      content: "❌ Somente a administração pode publicar o painel.",
      ephemeral: true
    });
  }

  const canal = interaction.options.getChannel("canal");

  const embed = new EmbedBuilder()
    .setColor("#D4AF37")
    .setTitle("🎮 DIÁRIO SOLO DUO • VAGAS")
    .setDescription(
      "Solicite sua vaga pelo botão abaixo.\n\n" +
      "📌 Escolha entre Solo ou Duo.\n" +
      "📋 Preencha os dados solicitados.\n" +
      "💰 Aguarde a confirmação da administração."
    )
    .setFooter({ text: "DIÁRIO SOLO DUO" });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("solicitar_vaga")
      .setLabel("Solicitar vaga")
      .setEmoji("🎮")
      .setStyle(ButtonStyle.Success)
  );

  await canal.send({
    embeds: [embed],
    components: [row]
  });

  return interaction.reply({
    content: `✅ Painel de vagas publicado em ${canal}.`,
    ephemeral: true
  });
}
      
      // RESOLVER SOLICITAÇÃO PENDENTE
      if (command === "resolver-solicitacao") {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Comando exclusivo da administração.",
            ephemeral: true
          });
        }

        const requestId = interaction.options.getInteger("numero");

        const result = await pool.query(
          `SELECT *
           FROM vacancy_requests
           WHERE id = $1 AND status = 'pending'`,
          [requestId]
        );

        if (!result.rows.length) {
          return interaction.reply({
            content: "❌ Solicitação não encontrada ou já resolvida.",
            ephemeral: true
          });
        }

        const request = result.rows[0];

        const channel = await interaction.guild.channels
          .fetch(request.channel_id)
          .catch(() => null);

        if (!channel) {
          return interaction.reply({
            content: "❌ O canal desta solicitação não foi encontrado.",
            ephemeral: true
          });
        }

        const adminRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`solicitacao_confirmar_${request.id}`)
            .setLabel("Confirmar vaga")
            .setEmoji("✅")
            .setStyle(ButtonStyle.Success),

          new ButtonBuilder()
            .setCustomId(`solicitacao_cancelar_${request.id}`)
            .setLabel("Cancelar solicitação")
            .setEmoji("❌")
            .setStyle(ButtonStyle.Danger)
        );

        const embed = new EmbedBuilder()
          .setColor("#D4AF37")
          .setTitle(`📋 SOLICITAÇÃO DE VAGA #${request.id}`)
          .addFields(
            { name: "Modalidade", value: request.mode.toUpperCase(), inline: true },
            { name: "Responsável", value: request.creator_name, inline: true },
            { name: "Nick", value: request.creator_nick, inline: true },
            ...(request.mode === "duo" ? [
              { name: "Parceiro", value: request.partner_name, inline: true },
              { name: "Nick do parceiro", value: request.partner_nick, inline: true }
            ] : []),
            { name: "Valor", value: money(request.amount_cents), inline: true },
            { name: "Status", value: "Aguardando análise da administração" }
          );

        await channel.send({
          embeds: [embed],
          components: [adminRow]
        });

        return interaction.reply({
          content: `✅ Botões publicados no canal ${channel}.`,
          ephemeral: true
        });
      }

      // CRIAR VAGA
      if (command === "criar-vaga") {
        return criarVaga(interaction);
      }

      // CRIAR VAGA DE TESTE
if (command === "criar-vaga-teste") {
  if (!isAdmin(interaction)) {
    return interaction.reply({
      content: "❌ Comando exclusivo da administração.",
      ephemeral: true
    });
  }

  return criarVaga(interaction, true);
}

      if (command === "listar-vagas") {
        return listarVagas(interaction);
      }

      if (command === "minhas-vagas") {
        return listarVagas(interaction, true);
      }

      // CONFIGURAÇÃO
      if (command === "configurar-vagas") {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Comando exclusivo da administração.",
            ephemeral: true
          });
        }

        const solo = interaction.options.getInteger("preco_solo");
        const duo = interaction.options.getInteger("preco_duo");
        const category = interaction.options.getChannel("categoria");
        const pix = interaction.options.getString("pix").trim();

        await setSetting("price_solo", solo);
        await setSetting("price_duo", duo);
        await setSetting("vacancy_category_id", category.id);
        await setSetting("pix_key", pix);

        return interaction.reply({
          content:
            `✅ Configurações salvas.\n` +
            `Solo: ${money(solo)}\n` +
            `Duo: ${money(duo)}\n` +
            `Categoria: ${category}\n` +
            `Chave Pix: \`${pix}\``,
          ephemeral: true
        });
      }

      // GMAIL
      if (command === "testar-gmail" || command === "verificar-gmail") {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Comando exclusivo da administração.",
            ephemeral: true
          });
        }

        await interaction.deferReply({ ephemeral: true });

        try {
          const transfers = await buscarTransferencias();

          const description = transfers.length
            ? transfers.slice(0, 10).map(t =>
                `**${t.payer}** • ${money(t.amountCents)}\n` +
                `ID: \`${t.messageId}\`\n` +
                `Data: ${t.date} ${t.time}`
              ).join("\n\n")
            : "Nenhuma transferência identificada.";

          return interaction.editReply({
            embeds: [
              new EmbedBuilder()
                .setColor("#2563EB")
                .setTitle("📧 CONSULTA DO GMAIL")
                .setDescription(description.slice(0, 4000))
                .setFooter({
                  text: `Transferências encontradas: ${transfers.length}`
                })
            ]
          });

        } catch (error) {
          console.error("Erro no Gmail:", error);

          return interaction.editReply(
            "❌ Não foi possível consultar o Gmail. Verifique as credenciais."
          );
        }
      }

      if (command === "confirmar-pagamento") {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Comando exclusivo da administração.",
            ephemeral: true
          });
        }

        return confirmarPagamento(interaction);
      }

      // ANUNCIAR
      if (command === "anunciar") {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Você não tem permissão para anunciar.",
            ephemeral: true
          });
        }

        const channel = interaction.options.getChannel("canal");
        const message = interaction.options.getString("mensagem");

        await channel.send({
          embeds: [
            new EmbedBuilder()
              .setColor("#2563EB")
              .setTitle("📢 COMUNICADO")
              .setDescription(message)
              .setTimestamp()
              .setFooter({ text: "DIÁRIO SOLO DUO" })
          ]
        });

        return interaction.reply({
          content: "✅ Anúncio enviado.",
          ephemeral: true
        });
      }

      // REGISTRAR JOGADOR
      if (command === "registrar" || command === "registrar-admin") {
        const adminRegistration = command === "registrar-admin";

        if (adminRegistration && !isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Comando exclusivo da administração.",
            ephemeral: true
          });
        }

        const target = adminRegistration
          ? interaction.options.getUser("jogador")
          : interaction.user;

        const ffid = interaction.options.getString("id_free_fire").trim();
        const nick = interaction.options.getString("nick")?.trim() || null;

        if (!/^\d+$/.test(ffid) || ffid.length > 30) {
          return interaction.reply({
            content: "❌ ID do Free Fire inválido.",
            ephemeral: true
          });
        }

        if (nick && nick.length > 100) {
          return interaction.reply({
            content: "❌ O nick deve ter no máximo 100 caracteres.",
            ephemeral: true
          });
        }

        await interaction.deferReply({ ephemeral: true });

        try {
          if (!adminRegistration && !isAdmin(interaction)) {
            const existing = await pool.query(
              "SELECT 1 FROM players WHERE discord_user_id = $1 LIMIT 1",
              [target.id]
            );

            if (existing.rowCount > 0) {
              return interaction.editReply(
                "❌ Você já possui um jogador cadastrado."
              );
            }
          }

          const result = await pool.query(
            `INSERT INTO players
              (discord_user_id, free_fire_id, nickname)
             VALUES ($1, $2, $3)
             RETURNING free_fire_id, nickname`,
            [target.id, ffid, nick || "Não informado"]
          );

          return interaction.editReply({
            embeds: [
              new EmbedBuilder()
                .setColor("#16A34A")
                .setTitle("✅ CADASTRO REALIZADO")
                .addFields(
                  {
                    name: "Discord",
                    value: `<@${target.id}>`,
                    inline: true
                  },
                  {
                    name: "ID do Free Fire",
                    value: result.rows[0].free_fire_id,
                    inline: true
                  },
                  {
                    name: "Nick",
                    value: result.rows[0].nickname,
                    inline: true
                  }
                )
            ]
          });

        } catch (error) {
          if (error.code === "23505") {
            return interaction.editReply(
              "❌ Esse ID do Free Fire já está cadastrado."
            );
          }

          console.error("Erro no cadastro:", error);

          return interaction.editReply(
            "❌ Não foi possível cadastrar o jogador."
          );
        }
      }

      // CONSULTAR JOGADOR
      if (command === "consultar") {
        const ffid = interaction.options.getString("id_free_fire").trim();

        if (!/^\d+$/.test(ffid) || ffid.length > 30) {
          return interaction.reply({
            content: "❌ ID inválido.",
            ephemeral: true
          });
        }

        await interaction.deferReply({ ephemeral: true });

        const result = await pool.query(
          `SELECT discord_user_id, free_fire_id, nickname, status
           FROM players WHERE free_fire_id = $1 LIMIT 1`,
          [ffid]
        );

        if (!result.rows.length) {
          return interaction.editReply("🔎 Jogador não encontrado.");
        }

        const p = result.rows[0];

        return interaction.editReply({
          embeds: [
            new EmbedBuilder()
              .setColor("#2563EB")
              .setTitle("🔎 JOGADOR ENCONTRADO")
              .addFields(
                { name: "ID Free Fire", value: p.free_fire_id, inline: true },
                { name: "Nick", value: p.nickname, inline: true },
                { name: "Discord", value: `<@${p.discord_user_id}>`, inline: true },
                { name: "Status", value: p.status || "active", inline: true }
              )
          ]
        });
      }

      // LISTAR JOGADORES
      if (command === "listar-jogadores") {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Sem permissão.",
            ephemeral: true
          });
        }

        return interaction.reply({
          ...(await createPlayersPage(0)),
          ephemeral: true
        });
      }

      // MENSAGEM EM MASSA
      if (command === "mensagem-massa") {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Comando exclusivo da administração.",
            ephemeral: true
          });
        }

        return prepararMensagemMassa(interaction);
      }
    }

 // ==================================
 // RECEBER FORMULÁRIO DE SOLICITAÇÃO DE VAGA
 // ==================================

if (interaction.isModalSubmit()) {
  const id = interaction.customId;

  if (id === "form_vaga_solo" || id === "form_vaga_duo") {
    const modo = id.endsWith("solo") ? "solo" : "duo";

    const nome = interaction.fields.getTextInputValue("creator_name").trim();
    const nick = interaction.fields.getTextInputValue("creator_nick").trim();

    const parceiro = modo === "duo"
      ? interaction.fields.getTextInputValue("partner_name").trim()
      : null;

    const nickParceiro = modo === "duo"
      ? interaction.fields.getTextInputValue("partner_nick").trim()
      : null;

    if (!validName(nome) || !validName(nick) ||
        (modo === "duo" &&
        (!validName(parceiro) || !validName(nickParceiro)))) {
      return interaction.reply({
        content: "❌ Confira os dados informados e tente novamente.",
        ephemeral: true
      });
    }

    await interaction.deferReply({ ephemeral: true });

    const categoryId = await getSetting("vacancy_category_id");
    const category = categoryId
      ? await interaction.guild.channels.fetch(categoryId).catch(() => null)
      : null;

    if (!category || category.type !== ChannelType.GuildCategory) {
      return interaction.editReply(
        "❌ A categoria das vagas não está configurada."
      );
    }

    const priceKey = modo === "solo" ? "price_solo" : "price_duo";
    const amount = Number(await getSetting(priceKey));

    if (!Number.isSafeInteger(amount) || amount <= 0) {
      return interaction.editReply(
        "❌ O preço desta modalidade não está configurado."
      );
    }

    let request;

    try {
      const result = await pool.query(
        `INSERT INTO vacancy_requests (
          discord_user_id, guild_id, mode,
          creator_name, creator_nick,
          partner_name, partner_nick, amount_cents
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING id`,
        [
          interaction.user.id,
          interaction.guild.id,
          modo,
          nome,
          nick,
          parceiro,
          nickParceiro,
          amount
        ]
      );

      request = result.rows[0];

    } catch (error) {
      if (error.code === "23505") {
        return interaction.editReply(
          "⚠️ Você já possui uma solicitação de vaga pendente."
        );
      }

      throw error;
    }

    let channel;

    try {
      channel = await interaction.guild.channels.create({
        name: `vaga-pendente-${request.id}`,
        type: ChannelType.GuildText,
        parent: category.id,
        permissionOverwrites: [
          {
            id: interaction.guild.roles.everyone.id,
            deny: [PermissionsBitField.Flags.ViewChannel]
          },
          {
            id: interaction.user.id,
            allow: [
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.SendMessages,
              PermissionsBitField.Flags.ReadMessageHistory
            ]
          },
          {
            id: client.user.id,
            allow: [
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.SendMessages,
              PermissionsBitField.Flags.ManageChannels,
              PermissionsBitField.Flags.ReadMessageHistory
            ]
          },
          ...[...ADMIN_ROLE_IDS].map(roleId => ({
            id: roleId,
            allow: [
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.SendMessages,
              PermissionsBitField.Flags.ReadMessageHistory
            ]
          }))
        ]
      });

      await pool.query(
        "UPDATE vacancy_requests SET channel_id = $1 WHERE id = $2",
        [channel.id, request.id]
      );

      
const adminRow = new ActionRowBuilder().addComponents(
  new ButtonBuilder()
    .setCustomId(`solicitacao_confirmar_${request.id}`)
    .setLabel("Confirmar vaga")
    .setEmoji("✅")
    .setStyle(ButtonStyle.Success),

  new ButtonBuilder()
    .setCustomId(`solicitacao_cancelar_${request.id}`)
    .setLabel("Cancelar solicitação")
    .setEmoji("❌")
    .setStyle(ButtonStyle.Danger)
);

await channel.send({
  embeds: [
    new EmbedBuilder()
      .setColor("#D4AF37")
      .setTitle(`📋 SOLICITAÇÃO DE VAGA #${request.id}`)
      .addFields(
        { name: "Modalidade", value: modo.toUpperCase(), inline: true },
        { name: "Responsável", value: nome, inline: true },
        { name: "Nick", value: nick, inline: true },
        ...(modo === "duo" ? [
          { name: "Parceiro", value: parceiro, inline: true },
          { name: "Nick do parceiro", value: nickParceiro, inline: true }
        ] : []),
        { name: "Valor", value: money(amount), inline: true },
        { name: "Status", value: "Aguardando análise da administração" }
      )
      .setFooter({ text: `Solicitante: ${interaction.user.tag}` })
  ],
  components: [adminRow]
});

      return interaction.editReply(
        `✅ Sua solicitação foi enviada!\nAcompanhe pelo canal ${channel}.`
      );

    } catch (error) {
      await pool.query(
        `UPDATE vacancy_requests
         SET status = 'cancelled', resolved_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [request.id]
      ).catch(console.error);

      if (channel) {
        await channel.delete().catch(console.error);
      }

      throw error;
    }
  }
}

    // ==================================
    // BOTÕES
    // ==================================

    if (interaction.isButton()) {
      const id = interaction.customId;

            // CONFIRMAR OU CANCELAR SOLICITAÇÃO DE VAGA
      if (
        id.startsWith("solicitacao_confirmar_") ||
        id.startsWith("solicitacao_cancelar_")
      ) {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Somente a administração pode resolver solicitações.",
            ephemeral: true
          });
        }

        const confirmar = id.startsWith("solicitacao_confirmar_");
        const requestId = Number(id.split("_").pop());

        if (!Number.isSafeInteger(requestId) || requestId <= 0) {
          return interaction.reply({
            content: "❌ ID da solicitação inválido.",
            ephemeral: true
          });
        }

        await interaction.deferUpdate();

        const db = await pool.connect();
        let request;
        let vacancyId;

        try {
          await db.query("BEGIN");

          const result = await db.query(
            `SELECT *
             FROM vacancy_requests
             WHERE id = $1
             FOR UPDATE`,
            [requestId]
          );

          request = result.rows[0];

          if (!request || request.status !== "pending") {
            throw new Error("Esta solicitação já foi resolvida ou não existe.");
          }

          if (confirmar) {
            const created = await db.query(
              `INSERT INTO vacancies (
                mode,
                creator_discord_id,
                creator_name,
                creator_nick,
                partner_name,
                partner_nick,
                amount_cents,
                is_test,
                channel_id
              )
              VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, $8)
              RETURNING id`,
              [
                request.mode,
                request.discord_user_id,
                request.creator_name,
                request.creator_nick,
                request.partner_name,
                request.partner_nick,
                request.amount_cents,
                interaction.channel.id
              ]
            );

            vacancyId = created.rows[0].id;

            await db.query(
              `UPDATE vacancy_requests
               SET status = 'confirmed',
                   vacancy_id = $1,
                   resolved_at = CURRENT_TIMESTAMP
               WHERE id = $2`,
              [vacancyId, requestId]
            );
          } else {
            await db.query(
              `UPDATE vacancy_requests
               SET status = 'cancelled',
                   resolved_at = CURRENT_TIMESTAMP
               WHERE id = $1`,
              [requestId]
            );
          }

          await db.query("COMMIT");

        } catch (error) {
          await db.query("ROLLBACK").catch(console.error);

          console.error("Erro ao resolver solicitação:", error);

          return interaction.followUp({
            content: `❌ ${error.message}`,
            ephemeral: true
          });
        } finally {
          db.release();
        }

        try {
          if (confirmar) {
            await interaction.channel.setName(
              `vaga-${String(vacancyId).padStart(3, "0")}`
            );

            const pix = await getSetting(
              "pix_key",
              "Chave não configurada"
            );

            const embed = new EmbedBuilder()
              .setColor("#D4AF37")
              .setTitle(`🎮 VAGA #${vacancyId} • ${request.mode.toUpperCase()}`)
              .setDescription(
                `**Responsável:** ${request.creator_name}\n` +
                `**Nick:** ${request.creator_nick}\n` +
                (request.mode === "duo"
                  ? `**Parceiro:** ${request.partner_name}\n` +
                    `**Nick do parceiro:** ${request.partner_nick}\n`
                  : "") +
                `\n**Valor total:** ${money(request.amount_cents)}\n` +
                `**Pagamento:** Aguardando confirmação\n\n` +
                `**Chave Pix:** \`${pix}\`\n\n` +
                "O responsável pela vaga é quem realiza o pagamento. " +
                "O parceiro da modalidade Duo não paga outro valor."
              )
              .setFooter({ text: "DIÁRIO SOLO DUO" })
              .setTimestamp();

            await interaction.channel.send({ embeds: [embed] });

            await interaction.message.edit({
              content: `✅ Solicitação confirmada! Vaga oficial #${vacancyId}.`,
              components: []
            });

            return interaction.followUp({
              content: `✅ Vaga #${vacancyId} criada com sucesso.`,
              ephemeral: true
            });
          }

          await interaction.channel.setName(
            `solicitacao-cancelada-${requestId}`
          );

          await interaction.message.edit({
            content: "❌ Solicitação cancelada pela administração.",
            components: []
          });

          return interaction.followUp({
            content: "✅ Solicitação cancelada. O histórico foi preservado.",
            ephemeral: true
          });

        } catch (error) {
          console.error("Erro ao atualizar canal da solicitação:", error);

          return interaction.followUp({
            content:
              "⚠️ A solicitação foi resolvida no banco, mas houve um erro ao atualizar o canal. Verifique o canal e o registro antes de tentar novamente.",
            ephemeral: true
          });
        }
      }

      if (id.startsWith("lista_jogadores_")) {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Sem permissão.",
            ephemeral: true
          });
        }

        const page = Number(id.replace("lista_jogadores_", ""));

        return interaction.update(await createPlayersPage(page));
      }

      if (id.startsWith("massa_cancelar_")) {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Sem permissão.",
            ephemeral: true
          });
        }

        return interaction.update({
          content: "Envio cancelado.",
          components: []
        });
      }

      if (id.startsWith("massa_confirmar_")) {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Sem permissão.",
            ephemeral: true
          });
        }

        const massId = Number(id.replace("massa_confirmar_", ""));
        return executarMensagemMassa(interaction, massId);
      }

      
      // SOLICITAR VAGA
      if (id === "solicitar_vaga") {
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId("escolher_vaga_solo")
            .setLabel("Solo")
            .setStyle(ButtonStyle.Primary),

          new ButtonBuilder()
            .setCustomId("escolher_vaga_duo")
            .setLabel("Duo")
            .setStyle(ButtonStyle.Success)
        );

        return interaction.reply({
          content: "🎮 Escolha a modalidade da sua vaga:",
          components: [row],
          ephemeral: true
        });
      }

      // ESCOLHER MODALIDADE E ABRIR FORMULÁRIO
      if (
        id === "escolher_vaga_solo" ||
        id === "escolher_vaga_duo"
      ) {
        const modo = id.endsWith("solo") ? "solo" : "duo";

        const modal = new ModalBuilder()
          .setCustomId(`form_vaga_${modo}`)
          .setTitle(`Solicitar vaga ${modo.toUpperCase()}`);

        const nome = new TextInputBuilder()
          .setCustomId("creator_name")
          .setLabel("Nome do responsável")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(100);

        const nick = new TextInputBuilder()
          .setCustomId("creator_nick")
          .setLabel("Nick do responsável no FF")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(100);

        modal.addComponents(
          new ActionRowBuilder().addComponents(nome),
          new ActionRowBuilder().addComponents(nick)
        );

        if (modo === "duo") {
          const parceiro = new TextInputBuilder()
            .setCustomId("partner_name")
            .setLabel("Nome do parceiro")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(100);

          const nickParceiro = new TextInputBuilder()
            .setCustomId("partner_nick")
            .setLabel("Nick do parceiro no FF")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(100);

          modal.addComponents(
            new ActionRowBuilder().addComponents(parceiro),
            new ActionRowBuilder().addComponents(nickParceiro)
          );
        }

        return interaction.showModal(modal);
      }

      // ABRIR TICKET
      if (id === "abrir_ticket") {
        const guild = interaction.guild;

        const existing = await pool.query(
          `SELECT channel_id FROM tickets
           WHERE discord_user_id = $1 AND status = 'open'
           LIMIT 1`,
          [interaction.user.id]
        );

        if (existing.rows.length) {
          const oldChannel = await guild.channels.fetch(
            existing.rows[0].channel_id
          ).catch(() => null);

          if (oldChannel) {
            return interaction.reply({
              content: `Você já possui um ticket aberto: ${oldChannel}`,
              ephemeral: true
            });
          }

          await pool.query(
            "UPDATE tickets SET status = 'closed', closed_at = CURRENT_TIMESTAMP WHERE channel_id = $1",
            [existing.rows[0].channel_id]
          );
        }

        await interaction.deferReply({ ephemeral: true });

        const ticket = await guild.channels.create({
          name: `ticket-${interaction.user.id}`,
          type: ChannelType.GuildText,
          permissionOverwrites: [
            {
              id: guild.roles.everyone.id,
              deny: [PermissionsBitField.Flags.ViewChannel]
            },
            {
              id: interaction.user.id,
              allow: [
                PermissionsBitField.Flags.ViewChannel,
                PermissionsBitField.Flags.SendMessages,
                PermissionsBitField.Flags.ReadMessageHistory
              ]
            },
            {
              id: client.user.id,
              allow: [
                PermissionsBitField.Flags.ViewChannel,
                PermissionsBitField.Flags.SendMessages,
                PermissionsBitField.Flags.ManageChannels,
                PermissionsBitField.Flags.ReadMessageHistory
              ]
            },
            ...[...ADMIN_ROLE_IDS].map(roleId => ({
              id: roleId,
              allow: [
                PermissionsBitField.Flags.ViewChannel,
                PermissionsBitField.Flags.SendMessages,
                PermissionsBitField.Flags.ReadMessageHistory
              ]
            }))
          ]
        });

        await pool.query(
          `INSERT INTO tickets (discord_user_id, channel_id, category)
           VALUES ($1, $2, 'suporte')`,
          [interaction.user.id, ticket.id]
        );

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId("fechar_ticket")
            .setLabel("Arquivar atendimento")
            .setEmoji("🔒")
            .setStyle(ButtonStyle.Danger)
        );

        await ticket.send({
          content: `${interaction.user}, seu atendimento foi aberto!`,
          embeds: [
            new EmbedBuilder()
              .setColor("#2563EB")
              .setTitle("🎫 Atendimento")
              .setDescription("Explique seu problema e aguarde a equipe.")
          ],
          components: [row]
        });

        return interaction.editReply({
          content: `Seu ticket foi criado: ${ticket}`
        });
      }

      // FECHAR / ARQUIVAR TICKET
      if (id === "fechar_ticket") {
        const channel = interaction.channel;

        const result = await pool.query(
          "SELECT * FROM tickets WHERE channel_id = $1 AND status = 'open'",
          [channel.id]
        );

        if (!result.rows.length) {
          return interaction.reply({
            content: "Este ticket não está registrado como aberto.",
            ephemeral: true
          });
        }

        const ticket = result.rows[0];
        const admin = isAdmin(interaction);

        if (
          interaction.user.id !== ticket.discord_user_id &&
          !admin &&
          !interaction.memberPermissions?.has(
            PermissionsBitField.Flags.ManageChannels
          )
        ) {
          return interaction.reply({
            content: "Você não tem permissão para arquivar este ticket.",
            ephemeral: true
          });
        }

        await pool.query(
          `UPDATE tickets
           SET status = 'closed', closed_at = CURRENT_TIMESTAMP
           WHERE channel_id = $1`,
          [channel.id]
        );

        await channel.permissionOverwrites.edit(
          ticket.discord_user_id,
          {
            SendMessages: false
          }
        ).catch(console.error);

        await channel.setName(
          `arquivado-${ticket.id}`
        ).catch(console.error);

        return interaction.reply({
          content: "🔒 Atendimento arquivado. O histórico foi preservado."
        });
      }
    }

  } catch (error) {
    console.error("Erro na interação:", error);

    if (
      interaction.isRepliable() &&
      !interaction.replied &&
      !interaction.deferred
    ) {
      await interaction.reply({
        content: "❌ Ocorreu um erro ao executar esta ação.",
        ephemeral: true
      }).catch(console.error);
    }
  }
});

// ======================================
// ERROS E LOGIN
// ======================================

process.on("unhandledRejection", error => {
  console.error("Erro não tratado:", error);
});

client.login(process.env.DISCORD_TOKEN);
