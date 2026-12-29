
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

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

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
    )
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

// INTERAÇÕES
client.on("interactionCreate", async interaction => {
  try {
    if (interaction.isChatInputCommand()) {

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

      if (interaction.commandName === "anunciar") {
        if (!interaction.memberPermissions.has(
          PermissionsBitField.Flags.ManageGuild
        )) {
          return interaction.reply({
            content: "Você não tem permissão para anunciar.",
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
    }

    if (interaction.isButton()) {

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

      if (interaction.customId === "fechar_ticket") {
        const canal = interaction.channel;

        if (!canal.name.startsWith("ticket-")) {
          return interaction.reply({
            content: "Este botão não está em um ticket.",
            ephemeral: true
          });
        }

        if (!interaction.memberPermissions.has(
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

process.on("unhandledRejection", error => {
  console.error("Erro não tratado:", error);
});

client.login(process.env.DISCORD_TOKEN);
