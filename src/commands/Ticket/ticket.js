import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, Client, Events } from 'discord.js';
import { sendPanel, handleTicketInteraction } from './ticketSystem.js';

// Commands are loaded before login, so attach the ticket button/menu listener when the bot logs in
const originalLogin = Client.prototype.login;
Client.prototype.login = function (...args) {
    this.on(Events.InteractionCreate, handleTicketInteraction);
    return originalLogin.apply(this, args);
};

export default {
    data: new SlashCommandBuilder()
        .setName('ticket')
        .setDescription('Send the ticket panel to this channel')
        .addRoleOption((o) => o.setName('staff_role').setDescription('Role that can see and manage tickets'))
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
        .setDMPermission(false),
    category: 'ticket',

    async execute(interaction, config, client) {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
            return interaction.reply({ content: '❌ You need the **Manage Channels** permission.', flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await sendPanel(interaction, interaction.options.getRole('staff_role'));
        await interaction.editReply('✅ Ticket panel sent to this channel.');
    },
};
