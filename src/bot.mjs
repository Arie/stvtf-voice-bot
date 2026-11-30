// The stv.tf voice bot: it sits in a team's voice channel, in Discord (src/discord) or Mumble
// (src/mumble), says it is recording, and passes what is said to a match on stv.tf. Its settings
// are in src/config.mjs.
import { config } from "./config.mjs";
import { fault, told } from "./fault.mjs";
import { startDiscord } from "./discord/bot.mjs";
import { startMumble } from "./mumble/bot.mjs";
import { stopOnSignal } from "./shutdown.mjs";
import { start } from "./start.mjs";

// How long leaving Discord and Mumble may take in total before the process exits.
const GOODBYE_MS = 5000;

let settings;
try {
  settings = config(process.env);
} catch (e) {
  console.error(`stvtf-voice-bot: ${/** @type {Error} */ (e).message}`);
  process.exit(2);
}

const bot = start(settings, { discord: startDiscord, mumble: startMumble }, e => {
  fault("Discord login", e);
  void told(2000).then(() => process.exit(1));
});

stopOnSignal({ stop: () => bot.stop("restarting"), ms: GOODBYE_MS });
