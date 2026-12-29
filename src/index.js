
require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionsBitField,
  SlashCommandBuilder,
  REST,
  Routes
} = require("discord.js");

const pool = require("./database/connection");
const initializeDatabase = require("./database/init");
const { buscarTransferencias } = require("./services/gmail");

// CARGOS ADMINISTRATIVOS
const ADMIN_ROLE_IDS = new Set([
  "1586652158592557136",
  "1587360089281663078",
  "1587360367418409070"
]);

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

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

// COMANDOS
const commands = [
  new SlashCommandBuilder()
    .setName("painel")
    .setDescription("Envia o painel de suporte do Diário Solo Duo"),

  new SlashCommandBuilder()
    .setName("anunciar")
    .setDescription("Envia um anúncio em um canal")
    .addChannelOption(option =>
      option.setName("canal")
        .setDescription("Canal do anúncio")
        .setRequired(true)
        .addChannelTypes(ChannelType.GuildText)
    )
    .addStringOption(option =>
      option.setName("mensagem")
        .setDescription("Conteúdo do anúncio")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("registrar")
    .setDescription("Cadastra seu jogador do Free Fire")
    .addStringOption(option =>
      option.setName("id_free_fire")
        .setDescription("Seu ID do Free Fire")
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName("nick")
        .setDescription("Seu nick no Free Fire (opcional)")
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("registrar-admin")
    .setDescription("Cadastra um jogador em nome de um usuário")
    .addUserOption(option =>
      option.setName("jogador")
        .setDescription("Usuário do Discord")
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName("id_free_fire")
        .setDescription("ID do Free Fire")
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName("nick")
        .setDescription("Nick no Free Fire (opcional)")
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("consultar")
    .setDescription("Consulta um jogador pelo ID do Free Fire")
    .addStringOption(option =>
      option.setName("id_free_fire")
        .setDescription("ID do Free Fire do jogador")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("listar-jogadores")
    .setDescription("Lista os jogadores cadastrados"),

  new SlashCommandBuilder()
    .setName("testar-gmail")
    .setDescription("Testa a conexão com o Gmail (administração)")
].map(command => command.toJSON());

// INICIALIZAÇÃO
client.once("ready", async () => {
  console.log(`Bot conectado como ${client.user.tag}`);

  try {
    await initializeDatabase();

    console.log("PostgreSQL conectado e estrutura verificada!");

    const rest = new REST({ version: "10" })
      .setToken(process.env.DISCORD_TOKEN);

    await rest.put(
      Routes.applicationGuildCommands(
        process.env.CLIENT_ID,
        process.env.GUILD_ID
      ),
      { body: commands }
    );

    console.log("Comandos registrados com sucesso!");

  } catch (error) {
    console.error("Erro na inicialização:", error);
  }
});

// LISTAGEM PAGINADA
async function createPlayersPage(requestedPage) {
  const pageSize = 10;

  const countResult = await pool.query(
    "SELECT COUNT(*)::int AS total FROM players"
  );

  const total = countResult.rows[0].total;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const page = Math.min(
    Math.max(0, requestedPage),
    totalPages - 1
  );

  const result = await pool.query(
    `SELECT discord_id, free_fire_id, nickname, status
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
        ? "Nenhum jogador cadastrado ainda."
        : result.rows.map((player, index) =>
            `**${page * pageSize + index + 1}. ${player.nickname || "Nick não informado"}**\n` +
            `🆔 Free Fire: \`${player.free_fire_id || "Não informado"}\`\n` +
            `👤 Discord: <@${player.discord_id}>\n` +
            `📌 Status: ${player.status || "active"}`
          ).join("\n\n")
    )
    .setFooter({
      text: `Página ${page + 1}/${totalPages} • Total: ${total} jogador(es)`
    })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`lista_jogadores_${page - 1}`)
      .setLabel("Anterior")
      .setEmoji("◀️")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page === 0 || total === 0),

    new ButtonBuilder()
      .setCustomId(`lista_jogadores_${page + 1}`)
      .setLabel("Próxima")
      .setEmoji("▶️")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(page >= totalPages - 1 || total === 0)
  );

  return {
    embeds: [embed],
    components: [row]
  };
}

// INTERAÇÕES
client.on("interactionCreate", async interaction => {
  try {
    if (interaction.isChatInputCommand()) {

      // PAINEL DE SUPORTE
      if (interaction.commandName === "painel") {
        const embed = new EmbedBuilder()
          .setColor("#2563EB")
          .setTitle("🎫 DIÁRIO SOLO DUO")
          .setDescription(
            "Precisa de ajuda?\n\nClique no botão abaixo para abrir um ticket privado com nossa equipe."
          )
          .setFooter({
            text: "DIÁRIO SOLO DUO • Central de Atendimento"
          });

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId("abrir_ticket")
            .setLabel("Abrir atendimento")
            .setEmoji("🎫")
            .setStyle(ButtonStyle.Primary)
        );

        return interaction.reply({
          embeds: [embed],
          components: [row]
        });
      }

      // TESTAR GMAIL
      if (interaction.commandName === "testar-gmail") {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Comando exclusivo da administração.",
            ephemeral: true
          });
        }

        await interaction.deferReply({ ephemeral: true });

        try {
          const transferencias = await buscarTransferencias();

          console.log(
            `Teste Gmail: ${transferencias.length} transferência(s) encontrada(s).`
          );

          return interaction.editReply({
            embeds: [
              new EmbedBuilder()
                .setColor("#16A34A")
                .setTitle("📧 TESTE DO GMAIL")
                .setDescription(
                  "A conexão com o Gmail foi realizada com sucesso."
                )
                .addFields({
                  name: "E-mails encontrados",
                  value: String(transferencias.length),
                  inline: true
                })
                .setFooter({
                  text: "DIÁRIO SOLO DUO • Teste de conexão"
                })
                .setTimestamp()
            ]
          });

        } catch (error) {
          console.error("Erro no teste Gmail:", error);

          return interaction.editReply({
            content:
              "❌ Não foi possível consultar o Gmail. Verifique as credenciais e as variáveis de ambiente na hospedagem."
          });
        }
      }

      // ANUNCIAR
      if (interaction.commandName === "anunciar") {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Você não tem permissão para anunciar.",
            ephemeral: true
          });
        }

        const canal = interaction.options.getChannel("canal");
        const mensagem = interaction.options.getString("mensagem");

        await canal.send({
          embeds: [
            new EmbedBuilder()
              .setColor("#2563EB")
              .setTitle("📢 COMUNICADO")
              .setDescription(mensagem)
              .setTimestamp()
              .setFooter({ text: "DIÁRIO SOLO DUO" })
          ]
        });

        return interaction.reply({
          content: "Anúncio enviado com sucesso!",
          ephemeral: true
        });
      }

      // REGISTRAR JOGADOR
      if (interaction.commandName === "registrar") {
        const freeFireId = interaction.options
          .getString("id_free_fire")
          .trim();

        const nickname = interaction.options
          .getString("nick")?.trim() || null;

        const discordId = interaction.user.id;

        if (!/^\d+$/.test(freeFireId)) {
          return interaction.reply({
            content: "❌ O ID do Free Fire deve conter apenas números.",
            ephemeral: true
          });
        }

        if (freeFireId.length > 30) {
          return interaction.reply({
            content: "❌ O ID informado é muito longo.",
            ephemeral: true
          });
        }

        if (nickname && nickname.length > 100) {
          return interaction.reply({
            content: "❌ O nick deve ter no máximo 100 caracteres.",
            ephemeral: true
          });
        }

        await interaction.deferReply({ ephemeral: true });

        try {
          if (!isAdmin(interaction)) {
            const existente = await pool.query(
              "SELECT 1 FROM players WHERE discord_id = $1 LIMIT 1",
              [discordId]
            );

            if (existente.rowCount > 0) {
              return interaction.editReply({
                content: "❌ Você já possui um jogador cadastrado. Entre em contato com a administração para solicitar alterações."
              });
            }
          }

          const resultado = await pool.query(
            `INSERT INTO players
              (discord_id, free_fire_id, nickname)
             VALUES ($1, $2, $3)
             RETURNING id, free_fire_id, nickname`,
            [discordId, freeFireId, nickname]
          );

          const jogador = resultado.rows[0];

          return interaction.editReply({
            embeds: [
              new EmbedBuilder()
                .setColor("#16A34A")
                .setTitle("✅ CADASTRO REALIZADO")
                .setDescription(
                  "Seu cadastro no Diário Solo Duo foi concluído!"
                )
                .addFields(
                  {
                    name: "ID do Free Fire",
                    value: jogador.free_fire_id,
                    inline: true
                  },
                  {
                    name: "Nick",
                    value: jogador.nickname || "Não informado",
                    inline: true
                  },
                  {
                    name: "Discord",
                    value: interaction.user.username,
                    inline: true
                  }
                )
                .setFooter({
                  text: "DIÁRIO SOLO DUO"
                })
                .setTimestamp()
            ]
          });

        } catch (error) {
          if (error.code === "23505") {
            return interaction.editReply({
              content: "❌ Esse ID do Free Fire já está cadastrado."
            });
          }

          console.error("Erro no cadastro:", error);

          return interaction.editReply({
            content: "❌ Ocorreu um erro ao cadastrar. Tente novamente."
          });
        }
      }

      // REGISTRAR JOGADOR EM NOME DE OUTRO USUÁRIO
      if (interaction.commandName === "registrar-admin") {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Este comando é exclusivo da administração.",
            ephemeral: true
          });
        }

        const target = interaction.options.getUser("jogador");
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
          const result = await pool.query(
            `INSERT INTO players
              (discord_id, free_fire_id, nickname)
             VALUES ($1, $2, $3)
             RETURNING free_fire_id, nickname`,
            [target.id, ffid, nick]
          );

          const player = result.rows[0];

          return interaction.editReply({
            embeds: [
              new EmbedBuilder()
                .setColor("#16A34A")
                .setTitle("✅ JOGADOR CADASTRADO PELA ADMINISTRAÇÃO")
                .addFields(
                  {
                    name: "Discord",
                    value: `<@${target.id}>`,
                    inline: true
                  },
                  {
                    name: "ID do Free Fire",
                    value: player.free_fire_id,
                    inline: true
                  },
                  {
                    name: "Nick",
                    value: player.nickname || "Não informado",
                    inline: true
                  }
                )
                .setTimestamp()
            ]
          });

        } catch (error) {
          if (error.code === "23505") {
            return interaction.editReply({
              content: "❌ Esse ID do Free Fire já está cadastrado."
            });
          }

          console.error("Erro no cadastro administrativo:", error);

          return interaction.editReply({
            content: "❌ Não foi possível cadastrar o jogador."
          });
        }
      }

      // CONSULTAR JOGADOR
      if (interaction.commandName === "consultar") {
        const freeFireId = interaction.options
          .getString("id_free_fire")
          .trim();

        if (!/^\d+$/.test(freeFireId) || freeFireId.length > 30) {
          return interaction.reply({
            content: "❌ Informe um ID do Free Fire válido, contendo apenas números.",
            ephemeral: true
          });
        }

        await interaction.deferReply({ ephemeral: true });

        try {
          const resultado = await pool.query(
            `SELECT discord_id, free_fire_id, nickname, status
             FROM players
             WHERE free_fire_id = $1
             LIMIT 1`,
            [freeFireId]
          );

          if (resultado.rows.length === 0) {
            return interaction.editReply({
              content: "🔎 Nenhum jogador cadastrado foi encontrado com esse ID."
            });
          }

          const jogador = resultado.rows[0];

          return interaction.editReply({
            embeds: [
              new EmbedBuilder()
                .setColor("#2563EB")
                .setTitle("🔎 JOGADOR ENCONTRADO")
                .addFields(
                  {
                    name: "ID do Free Fire",
                    value: jogador.free_fire_id,
                    inline: true
                  },
                  {
                    name: "Nick",
                    value: jogador.nickname || "Não informado",
                    inline: true
                  },
                  {
                    name: "Discord",
                    value: `<@${jogador.discord_id}>`,
                    inline: true
                  },
                  {
                    name: "Status",
                    value: jogador.status || "active",
                    inline: true
                  }
                )
                .setFooter({ text: "DIÁRIO SOLO DUO" })
                .setTimestamp()
            ]
          });

        } catch (error) {
          console.error("Erro ao consultar jogador:", error);

          return interaction.editReply({
            content: "❌ Ocorreu um erro ao consultar o jogador. Tente novamente."
          });
        }
      }

      // LISTAR JOGADORES
      if (interaction.commandName === "listar-jogadores") {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Você não tem permissão para listar os jogadores.",
            ephemeral: true
          });
        }

        await interaction.deferReply({ ephemeral: true });

        try {
          return interaction.editReply(
            await createPlayersPage(0)
          );
        } catch (error) {
          console.error("Erro ao listar jogadores:", error);

          return interaction.editReply({
            content: "❌ Não foi possível carregar a lista de jogadores."
          });
        }
      }
    }

    // BOTÕES
    if (interaction.isButton()) {

      // PAGINAÇÃO
      if (interaction.customId.startsWith("lista_jogadores_")) {
        if (!isAdmin(interaction)) {
          return interaction.reply({
            content: "❌ Você não tem permissão para usar esta lista.",
            ephemeral: true
          });
        }

        const page = Number(
          interaction.customId.replace("lista_jogadores_", "")
        );

        if (!Number.isInteger(page) || page < 0) {
          return interaction.reply({
            content: "❌ Página inválida.",
            ephemeral: true
          });
        }

        try {
          return interaction.update(
            await createPlayersPage(page)
          );
        } catch (error) {
          console.error("Erro na paginação dos jogadores:", error);

          return interaction.reply({
            content: "❌ Não foi possível carregar esta página.",
            ephemeral: true
          });
        }
      }

      // ABRIR TICKET DE SUPORTE
      if (interaction.customId === "abrir_ticket") {
        const guild = interaction.guild;

        const existente = guild.channels.cache.find(
          channel => channel.name === `ticket-${interaction.user.id}`
        );

        if (existente) {
          return interaction.reply({
            content: "Você já possui um ticket aberto.",
            ephemeral: true
          });
        }

        await interaction.deferReply({ ephemeral: true });

        const canal = await guild.channels.create({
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
            }
          ]
        });

        const fechar = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId("fechar_ticket")
            .setLabel("Fechar ticket")
            .setEmoji("🔒")
            .setStyle(ButtonStyle.Danger)
        );

        await canal.send({
          content: `${interaction.user}, seu atendimento foi aberto!`,
          embeds: [
            new EmbedBuilder()
              .setColor("#2563EB")
              .setTitle("🎫 Atendimento")
              .setDescription(
                "Explique seu problema e aguarde nossa equipe."
              )
              .setFooter({ text: "DIÁRIO SOLO DUO" })
          ],
          components: [fechar]
        });

        return interaction.editReply({
          content: `Seu ticket foi criado: ${canal}`
        });
      }

      // FECHAR TICKET
      if (interaction.customId === "fechar_ticket") {
        const canal = interaction.channel;

        if (!canal.name.startsWith("ticket-")) {
          return interaction.reply({
            content: "Este botão não está em um ticket.",
            ephemeral: true
          });
        }

        if (!interaction.memberPermissions?.has(
          PermissionsBitField.Flags.ManageChannels
        )) {
          const dono = canal.name.replace("ticket-", "");

          if (interaction.user.id !== dono) {
            return interaction.reply({
              content: "Você não tem permissão para fechar este ticket.",
              ephemeral: true
            });
          }
        }

        await interaction.reply({
          content: "Ticket será fechado em 5 segundos."
        });

        setTimeout(() => {
          canal.delete().catch(console.error);
        }, 5000);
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
        content: "Ocorreu um erro ao executar essa ação.",
        ephemeral: true
      }).catch(console.error);
    }
  }
});

// ERROS
process.on("unhandledRejection", error => {
  console.error("Erro não tratado:", error);
});

// LOGIN
client.login(process.env.DISCORD_TOKEN);
