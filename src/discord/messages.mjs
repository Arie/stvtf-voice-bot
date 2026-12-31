// How the bot answers in Discord: to the caller alone, or where others see it.
import { MessageFlags, escapeMarkdown } from "discord.js";

/** @param {import("discord.js").ChatInputCommandInteraction} i @param {string} content */
export const reply = (i, content) => i.reply({ content, flags: MessageFlags.Ephemeral });

/** A message others can see. It mentions nobody, because a name in it could be `@everyone`. @param {string} content */
export const noMentions = content => ({ content, allowedMentions: { parse: /** @type {[]} */ ([]) } });

/**
 * Text someone chose (a display name), to show as it is written: none of its markdown is rendered,
 * so a name like `[x](https://…)` is no link.
 * @param {string} text
 */
export const plain = text =>
  escapeMarkdown(text, { maskedLink: true, heading: true, bulletedList: true, numberedList: true });

/** A message others can see with names in it: it mentions nobody and previews no link. @param {string} content */
export const named = content => ({ ...noMentions(content), flags: /** @type {const} */ (MessageFlags.SuppressEmbeds) });
