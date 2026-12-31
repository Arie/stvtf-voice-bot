// `/stv optout`, `/stv optin` and `/stv unlink`: what anyone may ask for themselves, in any
// server or in a message to the bot.
import { MessageFlags } from "discord.js";
import { forget } from "../stvtf/forget.mjs";
import { homeOf, keyFor } from "../stvtf/match.mjs";
import { reply } from "./messages.mjs";

/**
 * @param {import("discord.js").ChatInputCommandInteraction} i
 * @param {Pick<Parameters<typeof import("./join.mjs").joinCommand>[1], "hosts" | "keys" | "sessions" | "optouts" | "whoFor" | "fetch">} o
 */
export async function privacyCommand(i, o) {
  const id = i.user.id;
  // Told to stv.tf at once where they are in a recorded channel: they go from, or come onto, its list.
  const changed = () => o.sessions.forEach(s => s.changed?.(id));
  switch (i.options.getSubcommand()) {
    case "optout":
      if (!o.optouts.add(id)) return reply(i, "Failed");
      changed();
      return reply(i, "Opted out");
    case "optin":
      o.optouts.remove(id);
      changed();
      return reply(i, "Opted in");
    case "unlink": {
      // stv.tf may take longer than Discord waits for a first answer.
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const home = homeOf(o.hosts);
      const done = await forget({ home, key: keyFor(o.keys, home), fetch: o.fetch }, id);
      // The bot knows their Steam account no longer either.
      if (done) o.whoFor(`${home}/voice/who`).forget(id);
      return i.editReply(done ? "Unlinked" : "Failed");
    }
  }
}
