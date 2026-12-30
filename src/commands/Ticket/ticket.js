import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { buildDashboard } from '../../services/ticketSystem.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';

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
