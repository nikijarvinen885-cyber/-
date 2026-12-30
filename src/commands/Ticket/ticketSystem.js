import {
    ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder,
    ChannelType, EmbedBuilder, MessageFlags, ModalBuilder, OverwriteType, PermissionFlagsBits,
    RoleSelectMenuBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} from 'discord.js';
import { getGuildConfig, setGuildConfig } from '../../services/config/guildConfig.js';
import { logger } from '../../utils/logger.js';

const COLORS = { main: 0x5865f2, success: 0x57f287, warning: 0xfee75c, danger: 0xed4245 };

// Edit this list to change the topics (max 25)
const TOPICS = [
    { value: 'support', label: 'General Support', emoji: '🛠️', description: 'Questions and general help' },
    { value: 'bug', label: 'Bug Report', emoji: '🐛', description: 'Something is not working' },
    { value: 'billing', label: 'Purchases & Billing', emoji: '💳', description: 'Payments, orders and refunds' },
    { value: 'report', label: 'Report a User', emoji: '🚨', description: 'Report rule-breaking behaviour' },
    { value: 'partner', label: 'Partnership', emoji: '🤝', description: 'Partnership and collaboration requests' },
    { value: 'other', label: 'Other', emoji: '❓', description: 'Anything else' },
];

const DEFAULT_TITLE = '🎫 Support Center';
const DEFAULT_MESSAGE = 'Need help? Choose a topic from the menu below and a private ticket will be opened for you.\n\n> Describe your issue clearly so our team can help you faster.';
const creating = new Set();

const embed = (color, title, description) => new EmbedBuilder().setColor(color).setTitle(title).setDescription(description);
const row = (...components) => new ActionRowBuilder().addComponents(...components);
const button = (id, label, emoji, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(`tk.${id}`).setLabel(label).setEmoji(emoji).setStyle(style);
const whisper = (content) => ({ content, flags: MessageFlags.Ephemeral });
const noPing = { parse: [] };

async function loadConfig(interaction) {
    return { ...(await getGuildConfig(interaction.client, interaction.guildId)) };
}

async function saveConfig(interaction, changes) {
    const next = { ...(await loadConfig(interaction)), ...changes };
    await setGuildConfig(interaction.client, interaction.guildId, next);
    return next;
}

// ---------- Views ----------

export function buildDashboard(c, notice) {
    const channel = (id, fallback = '`Not set`') => (id ? `<#${id}>` : fallback);
    const view = embed(COLORS.main, '🎛️ Ticket Dashboard',
        `${notice ? `${notice}\n\n` : ''}Manage your ticket system here.\n**Quick start:** pick a staff role → set the channels → send the panel.`)
        .addFields(
            { name: '📨 Panel channel', value: channel(c.ticketPanelChannelId), inline: true },
            { name: '📂 Open tickets', value: channel(c.ticketCategoryId, '`Automatic`'), inline: true },
            { name: '🗄️ Closed tickets', value: channel(c.ticketClosedCategoryId, '`Stay in place`'), inline: true },
            { name: '🛡️ Staff role', value: c.ticketStaffRoleId ? `<@&${c.ticketStaffRoleId}>` : '`Not set`', inline: true },
            { name: '📋 Log channel', value: channel(c.ticketLogChannelId), inline: true },
            { name: '🔢 Limit per user', value: `\`${c.maxTicketsPerUser || 3}\``, inline: true },
        );

    const roles = new RoleSelectMenuBuilder().setCustomId('tk.set_role').setPlaceholder('🛡️ Select the staff role');
    const limit = new StringSelectMenuBuilder().setCustomId('tk.set_limit').setPlaceholder('🔢 Max open tickets per user')
        .addOptions([1, 2, 3, 4, 5, 10].map((n) => ({ label: `${n} open ticket(s)`, value: String(n) })));
    const dm = c.dmOnClose !== false;

    return {
        embeds: [view],
        components: [
            row(roles),
            row(limit),
            row(
                button('channels', 'Channels', '📁', ButtonStyle.Primary),
                button('texts', 'Edit Texts', '✏️', ButtonStyle.Primary),
                button('dm', `DM on close: ${dm ? 'On' : 'Off'}`, '✉️', dm ? ButtonStyle.Success : ButtonStyle.Secondary),
            ),
            row(
                button('send', 'Send / Update Panel', '🚀', ButtonStyle.Success),
                button('home', 'Refresh', '🔄'),
                button('reset', 'Delete System', '🗑️', ButtonStyle.Danger),
            ),
        ],
    };
}

function buildChannelPage() {
    const select = (id, placeholder, type) => row(new ChannelSelectMenuBuilder()
        .setCustomId(`tk.set_${id}`).setPlaceholder(placeholder).setChannelTypes(type));
    return {
        embeds: [embed(COLORS.main, '📁 Channel Settings', 'Choose each channel or category below. Changes are saved instantly.')],
        components: [
            select('panel', '📨 Panel channel', ChannelType.GuildText),
            select('category', '📂 Category for open tickets', ChannelType.GuildCategory),
            select('closed', '🗄️ Category for closed tickets', ChannelType.GuildCategory),
            select('log', '📋 Log channel (make it staff only)', ChannelType.GuildText),
            row(button('home', 'Back', '⬅️')),
        ],
    };
}

function buildPanel(c) {
    const menu = new StringSelectMenuBuilder().setCustomId('tk.open')
        .setPlaceholder((c.ticketButtonLabel || '📩 Select a topic to open a ticket').slice(0, 150))
        .addOptions(TOPICS);
    return {
        embeds: [embed(COLORS.main, c.ticketPanelTitle || DEFAULT_TITLE, c.ticketPanelMessage || DEFAULT_MESSAGE)],
        components: [row(menu)],
    };
}

const controls = (closed) => row(...(closed
    ? [button('reopen', 'Reopen', '🔓', ButtonStyle.Success), button('delete', 'Delete', '🗑️', ButtonStyle.Danger)]
    : [button('claim', 'Claim', '🙋', ButtonStyle.Primary), button('close', 'Close', '🔒', ButtonStyle.Danger)]));

function input(id, label, style, value, max) {
    const field = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(true);
    if (value) field.setValue(value.slice(0, max));
    return row(field);
}

// ---------- Helpers ----------

async function log(interaction, c, title, description, files = []) {
    if (!c.ticketLogChannelId) return;
    const target = await interaction.guild.channels.fetch(c.ticketLogChannelId).catch(() => null);
    await target?.send({ embeds: [embed(COLORS.warning, title, description).setTimestamp()], files })
        .catch((e) => logger.warn('Ticket log failed', { error: e.message }));
}

// Ticket channels store "ticket:<ownerId>:<topic>" in the channel topic
function ticketInfo(channel) {
    const [tag, ownerId, topic] = channel?.topic?.split(':') ?? [];
    if (tag !== 'ticket') return null;
    const closed = channel.permissionOverwrites.cache.get(ownerId)?.deny.has(PermissionFlagsBits.SendMessages) ?? false;
    return { ownerId, topic, closed };
}

async function transcript(channel) {
    const lines = [];
    let before;
    for (let page = 0; page < 5; page++) {
        const batch = await channel.messages.fetch({ limit: 100, before });
        for (const m of batch.values()) {
            const files = m.attachments.map((a) => a.url).join(' ');
            lines.push(`[${m.createdAt.toISOString()}] ${m.author.tag}: ${m.content} ${files}`);
        }
        if (batch.size < 100) break;
        before = batch.last().id;
    }
    return new AttachmentBuilder(Buffer.from(lines.reverse().join('\n') || 'No messages'), { name: `${channel.name}.txt` });
}

// ---------- Ticket actions ----------

async function createTicket(interaction, topicValue) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const key = `${interaction.guildId}:${interaction.user.id}`;
    if (creating.has(key)) return interaction.editReply('⏳ Your ticket is already being created.');
    creating.add(key);

    try {
        const { guild, user } = interaction;
        const c = await loadConfig(interaction);
        const topic = TOPICS.find((t) => t.value === topicValue) ?? TOPICS.at(-1);
        const max = c.maxTicketsPerUser || 3;
        const open = guild.channels.cache.filter((ch) => {
            const info = ticketInfo(ch);
            return info && info.ownerId === user.id && !info.closed;
        });
        if (open.size >= max) {
            return interaction.editReply(`❌ You already have ${open.size} open ticket(s): ${open.map(String).join(', ')}`);
        }

        let parent = c.ticketCategoryId ? guild.channels.cache.get(c.ticketCategoryId) : null;
        if (!parent) {
            parent = await guild.channels.create({ name: 'Tickets', type: ChannelType.GuildCategory });
            await saveConfig(interaction, { ticketCategoryId: parent.id });
        }

        const allow = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles];
        const overwrites = [
            { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [PermissionFlagsBits.ViewChannel] },
            { id: user.id, type: OverwriteType.Member, allow },
            { id: interaction.client.user.id, type: OverwriteType.Member, allow: [...allow, PermissionFlagsBits.ManageChannels] },
        ];
        const staff = c.ticketStaffRoleId && guild.roles.cache.get(c.ticketStaffRoleId);
        if (staff) overwrites.push({ id: staff.id, type: OverwriteType.Role, allow });

        const channel = await guild.channels.create({
            name: `${topic.value}-${user.username}`.slice(0, 100),
            type: ChannelType.GuildText,
            parent: parent.id,
            topic: `ticket:${user.id}:${topic.value}`,
            permissionOverwrites: overwrites,
        });

        const intro = embed(COLORS.main, `${topic.emoji} ${topic.label}`,
            `Hello ${user}, thanks for reaching out!\nA staff member will be with you shortly.`)
            .addFields(
                { name: 'Subject', value: interaction.fields.getTextInputValue('subject') },
                { name: 'Details', value: interaction.fields.getTextInputValue('details') },
            ).setTimestamp();

        await channel.send({
            content: `${user}${staff ? ` ${staff}` : ''}`,
            embeds: [intro],
            components: [controls(false)],
            allowedMentions: { users: [user.id], roles: staff ? [staff.id] : [] },
        });
        await interaction.editReply(`✅ Your ticket has been created: ${channel}`);
        await log(interaction, c, '🎫 Ticket opened', `${channel} by ${user}\nTopic: **${topic.label}**`);
    } finally {
        creating.delete(key);
    }
}

async function handleTicketButton(interaction, action) {
    const { channel, user } = interaction;
    const info = ticketInfo(channel);
    if (!info) return interaction.reply(whisper('❌ This is not a ticket channel.'));

    const c = await loadConfig(interaction);
    const isStaff = interaction.memberPermissions.has(PermissionFlagsBits.ManageChannels)
        || interaction.member.roles.cache.has(c.ticketStaffRoleId);
    const ownerAllowed = action === 'close' || action === 'confirm_close';
    if (!isStaff && !(ownerAllowed && user.id === info.ownerId)) {
        return interaction.reply(whisper('❌ Only staff can do that.'));
    }

    if (action === 'claim') {
        const current = interaction.message.embeds[0];
        if (current.fields.some((f) => f.name === 'Claimed by')) return interaction.reply(whisper('This ticket is already claimed.'));
        await interaction.update({ embeds: [EmbedBuilder.from(current).addFields({ name: 'Claimed by', value: `${user}` })] });
        return interaction.followUp({ content: `🙋 ${user} will be helping you.`, allowedMentions: noPing });
    }
    if (action === 'close') {
        if (info.closed) return interaction.reply(whisper('This ticket is already closed.'));
        return interaction.reply({ ...whisper('Are you sure you want to close this ticket?'),
            components: [row(button('confirm_close', 'Yes, close it', '🔒', ButtonStyle.Danger))] });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const overwrite = { type: OverwriteType.Member };

    if (action === 'confirm_close') {
        if (info.closed) return interaction.editReply('This ticket is already closed.');
        await channel.permissionOverwrites.edit(info.ownerId, { SendMessages: false }, overwrite);
        if (c.ticketClosedCategoryId) await channel.setParent(c.ticketClosedCategoryId, { lockPermissions: false });
        await channel.send({ embeds: [embed(COLORS.danger, '🔒 Ticket closed', `Closed by ${user}.`)], components: [controls(true)] });
        if (c.dmOnClose !== false) {
            const owner = await interaction.client.users.fetch(info.ownerId).catch(() => null);
            await owner?.send(`🔒 Your ticket **#${channel.name}** in **${interaction.guild.name}** has been closed.`).catch(() => {});
        }
        await log(interaction, c, '🔒 Ticket closed', `#${channel.name} by ${user}`);
        return interaction.editReply('✅ Ticket closed.');
    }
    if (action === 'reopen') {
        await channel.permissionOverwrites.edit(info.ownerId, { ViewChannel: true, SendMessages: true }, overwrite);
        if (c.ticketCategoryId) await channel.setParent(c.ticketCategoryId, { lockPermissions: false });
        await channel.send({ content: `🔓 Ticket reopened by ${user}.`, components: [controls(false)], embeds: [embed(COLORS.success, 'Ticket reopened', `<@${info.ownerId}>, you can reply again.`)], allowedMentions: noPing });
        return interaction.editReply('✅ Ticket reopened.');
    }
    if (action === 'delete') {
        if (!info.closed) return interaction.editReply('Close the ticket before deleting it.');
        if (c.ticketLogChannelId) await log(interaction, c, '🗑️ Ticket deleted', `#${channel.name} by ${user}`, [await transcript(channel)]);
        await interaction.editReply('🗑️ Deleting this channel...');
        return channel.delete();
    }
}

// ---------- Dashboard actions ----------

async function handleDashboard(interaction, action) {
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageChannels)) {
        return interaction.reply(whisper('❌ You need the **Manage Channels** permission.'));
    }

    if (action === 'texts') {
        const c = await loadConfig(interaction);
        return interaction.showModal(new ModalBuilder().setCustomId('tk.texts_save').setTitle('Edit panel texts').addComponents(
            input('title', 'Panel title', TextInputStyle.Short, c.ticketPanelTitle || DEFAULT_TITLE, 100),
            input('message', 'Panel message', TextInputStyle.Paragraph, c.ticketPanelMessage || DEFAULT_MESSAGE, 2000),
            input('placeholder', 'Menu placeholder', TextInputStyle.Short, c.ticketButtonLabel || 'Select a topic to open a ticket', 100),
        ));
    }

    await interaction.deferUpdate();
    if (action === 'channels') return interaction.editReply(buildChannelPage());

    let c = await loadConfig(interaction);
    let notice;
    const keys = {
        set_role: 'ticketStaffRoleId', set_panel: 'ticketPanelChannelId', set_category: 'ticketCategoryId',
        set_closed: 'ticketClosedCategoryId', set_log: 'ticketLogChannelId',
    };

    if (keys[action]) {
        const changes = { [keys[action]]: interaction.values[0] };
        if (action === 'set_panel' && interaction.values[0] !== c.ticketPanelChannelId) {
            if (c.ticketPanelMessageId) {
                const old = await interaction.guild.channels.fetch(c.ticketPanelChannelId).catch(() => null);
                await old?.messages.delete(c.ticketPanelMessageId).catch(() => {});
            }
            changes.ticketPanelMessageId = null;
        }
        c = await saveConfig(interaction, changes);
        notice = '✅ Saved. Press **Send / Update Panel** if the panel needs updating.';
    } else if (action === 'set_limit') {
        c = await saveConfig(interaction, { maxTicketsPerUser: Number(interaction.values[0]) });
        notice = '✅ Limit saved.';
    } else if (action === 'dm') {
        c = await saveConfig(interaction, { dmOnClose: c.dmOnClose === false });
    } else if (action === 'texts_save') {
        c = await saveConfig(interaction, {
            ticketPanelTitle: interaction.fields.getTextInputValue('title'),
            ticketPanelMessage: interaction.fields.getTextInputValue('message'),
            ticketButtonLabel: interaction.fields.getTextInputValue('placeholder'),
        });
        notice = '✅ Texts saved. Press **Send / Update Panel** to publish them.';
    } else if (action === 'send') {
        const target = c.ticketPanelChannelId && await interaction.guild.channels.fetch(c.ticketPanelChannelId).catch(() => null);
        if (!target) {
            notice = '⚠️ Set the panel channel first (**Channels** button).';
        } else {
            const old = c.ticketPanelMessageId && await target.messages.fetch(c.ticketPanelMessageId).catch(() => null);
            const message = old ? await old.edit(buildPanel(c)) : await target.send(buildPanel(c));
            c = await saveConfig(interaction, { ticketPanelMessageId: message.id });
            notice = `✅ Panel is live in ${target}.`;
        }
    } else if (action === 'reset') {
        return interaction.editReply({
            embeds: [embed(COLORS.danger, '⚠️ Delete ticket system?', 'This removes the panel and all settings. Existing ticket channels are kept.')],
            components: [row(button('confirm_reset', 'Yes, delete', '🗑️', ButtonStyle.Danger), button('home', 'Cancel', '⬅️'))],
        });
    } else if (action === 'confirm_reset') {
        const target = c.ticketPanelChannelId && await interaction.guild.channels.fetch(c.ticketPanelChannelId).catch(() => null);
        if (target && c.ticketPanelMessageId) await target.messages.delete(c.ticketPanelMessageId).catch(() => {});
        c = await saveConfig(interaction, Object.fromEntries([...Object.values(keys), 'ticketPanelMessageId',
            'ticketPanelMessage', 'ticketPanelTitle', 'ticketButtonLabel', 'maxTicketsPerUser', 'dmOnClose'].map((k) => [k, null])));
        notice = '🗑️ Ticket system deleted.';
    }

    return interaction.editReply(buildDashboard(c, notice));
}

// ---------- Router ----------

export async function handleTicketInteraction(interaction) {
    if (!interaction.inCachedGuild() || !interaction.customId?.startsWith('tk.')) return;
    const [, action, extra] = interaction.customId.split('.');

    try {
        if (action === 'open') {
            const topic = TOPICS.find((t) => t.value === interaction.values[0]);
            await interaction.showModal(new ModalBuilder().setCustomId(`tk.create.${topic.value}`).setTitle(topic.label).addComponents(
                input('subject', 'Subject', TextInputStyle.Short, '', 100),
                input('details', 'Describe your issue', TextInputStyle.Paragraph, '', 1000),
            ));
            // Reset the menu so the same topic can be selected again
            await interaction.message.edit({ components: interaction.message.components }).catch(() => {});
        } else if (action === 'create') {
            await createTicket(interaction, extra);
        } else if (['claim', 'close', 'confirm_close', 'reopen', 'delete'].includes(action)) {
            await handleTicketButton(interaction, action);
        } else {
            await handleDashboard(interaction, action);
        }
    } catch (error) {
        logger.error('Ticket interaction failed', { action, error: error.message, stack: error.stack });
        const reply = whisper('❌ Something went wrong. Check that the bot has Manage Channels, Manage Roles, View Channel and Send Messages permissions.');
        await (interaction.deferred || interaction.replied ? interaction.followUp(reply) : interaction.reply(reply)).catch(() => {});
    }
}
