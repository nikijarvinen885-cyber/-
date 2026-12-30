import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, Client, Events } from 'discord.js';
import { buildDashboard, handleTicketInteraction } from './ticketSystem.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';

// Commands are loaded before login, so attach the ticket button/menu listener when the bot logs in
const originalLogin = Client.prototype.login;
Client.prototype.login = function (...args) {
    this.on(Events.InteractionCreate, handleTicketInteraction);
    return originalLogin.apply(this, args);
};

export default {
    data: new SlashCommandBuilder()
        .setName('ticket')
        .setDescription('Open the ticket system dashboard')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
        .setDMPermission(false),
    category: 'ticket',

    async execute(interaction, config, client) {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
            return interaction.reply({ content: '❌ You need the **Manage Channels** permission.', flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const guildConfig = await getGuildConfig(client, interaction.guildId);
        await interaction.editReply(buildDashboard(guildConfig ?? {}));
    },
};
