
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

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds
  ]
});

const commands = [
  new SlashCommandBuilder()
    .setName("painel")
    .setDescription("Envia o painel de suporte da CASH"),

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

client.once("ready", async () => {
  console.log(`Bot conectado como ${client.user.tag}`);

  try {
    const rest = new REST({ version: "10" })
      .setToken(process.env.DISCORD_TOKEN);

    await rest.put(
      Routes.applicationGuildCommands(
        process.env.CLIENT_ID,
        process.env.GUILD_ID
      ),
      { body: commands }
    );

    console.log("Comandos registrados!");
  } catch (error) {
    console.error("Erro ao registrar comandos:", error);
  }
});

client.on("interactionCreate", async interaction => {
  try {
    if (interaction.isChatInputCommand()) {

      if (interaction.commandName === "painel") {
        const embed = new EmbedBuilder()
          .setColor("#E53935")
          .setTitle("🎫 SUPORTE CASH")
          .setDescription(
            "Precisa de ajuda?\n\n" +
            "Clique no botão abaixo para abrir um ticket privado com a equipe."
          )
          .setFooter({ text: "CASH • Central de Atendimento" });

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId("abrir_ticket")
            .setLabel("Abrir atendimento")
            .setEmoji("🎫")
            .setStyle(ButtonStyle.Danger)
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
              .setColor("#E53935")
              .setTitle("📢 COMUNICADO CASH")
              .setDescription(mensagem)
              .setTimestamp()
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
          channel =>
            channel.name === `ticket-${interaction.user.id}`
        );

        if (existente) {
          return interaction.reply({
            content: "Você já possui um ticket aberto.",
            ephemeral: true
          });
        }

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
                PermissionsBitField.Flags.ManageChannels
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
              .setColor("#E53935")
              .setTitle("🎫 Atendimento CASH")
              .setDescription(
                "Explique seu problema e aguarde a equipe de suporte."
              )
          ],
          components: [fechar]
        });

        return interaction.reply({
          content: `Seu ticket foi criado: ${canal}`,
          ephemeral: true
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

        await interaction.reply("Ticket será fechado em 5 segundos.");

        setTimeout(() => {
          canal.delete().catch(console.error);
        }, 5000);
      }
    }
  } catch (error) {
    console.error(error);

    if (interaction.isRepliable() && !interaction.replied) {
      await interaction.reply({
        content: "Ocorreu um erro ao executar essa ação.",
        ephemeral: true
      }).catch(console.error);
    }
  }
});

client.login(process.env.DISCORD_TOKEN);
