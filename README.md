# stvtf-voice-bot

A bot that sits in a team's voice channel, in Discord or Mumble, and passes what is said to a
live match on [stv.tf](https://stv.tf), where it is heard as the speakers' players: on the site,
and in TF2 through a room's relay. A team's comms come out as late as the match's SourceTV
(`tv_delay`), held by the stream's ticks so a pause or a lagging server does not put them out of
step; with `delay:0` it is live commentary by people watching the stream.

## What leaves the channel

The bot records, and shows it: in Discord its name becomes `stv.tf ● recording` and it says so
where the command was given; in Mumble it carries the recording sign and says so in the channel's
chat. While it is there, this goes to the stv.tf the match is on:

- **Voice**: every speaker's audio, as it is said. Anyone watching the match on stv.tf hears it
  (as late as the match itself), and it is written into the match's demo, which anyone with the
  match's page can download for 30 days.
- **Who is there**: the id and display name of everyone in the channel, speaking or not (Discord
  user ids; in Mumble the name and the certificate's hash, or without one the id on that server),
  so whoever runs the match can say which player each is. stv.tf remembers that from one match to
  the next. With it, where the bot is: in the channel, could not join, or left.
- **Steam links**: each Discord user's id is asked of stv.tf, for the Steam account they linked
  there (`/stv link`).

Not of someone who opted out (`/stv optout`; in Mumble a message `!optout` to the bot or its
channel): none of their voice is passed on, and neither their id nor their name, not to ask for
their Steam link either. It holds from then on (what they said before is with stv.tf already), in
every server and every match, until they opt back in (`optin`): "do not record me" is about the
person, not about one server. In Mumble they are known again by their certificate, or by their
registration on that server; someone with neither is opted out until they disconnect.

`/stv unlink` (in Mumble `!unlink`) has stv.tf forget them: the Steam account they linked, and
who they were said to be in matches before, in every region. It does not opt them out, and does
not take their voice out of demos already recorded.

While stv.tf is away or restarting, or the match's stream is not there yet, a post goes again each
second, saying how long it has waited, so it still comes out at its moment, and under the same
`id`, for stv.tf to tell a post it already took. What has waited longer than the delay (5 s at
least) is dropped, and the oldest of more than 8 MB waiting in one channel (some 10 minutes of
speech).

No more is passed on than people can say: from each speaker a second of sound a second (5 s at
once, for what a slow connection delivers late), from a channel as much as 16 talking at once,
and no packet larger than stv.tf takes (1500 bytes for 20 ms). The rest is dropped. A channel
that keeps sending too much (over 1000 packets dropped in 10 s) is left, as when kicked.

The bot keeps no voice. This it does keep:

- **Its log** (what it prints; whoever runs it decides how long that is kept): the names of the
  Discord servers and voice channels and the Mumble servers and channels it is in, the matches'
  pages, how many are in a Mumble channel, what stv.tf answers, and the display name of whoever
  sent it away (`/stv leave by …`).
- **With `STVTF_STATE`**: which Discord channels it is in (server, channel, the match's link with
  its invite, the delay), until it leaves them.
- **With `STVTF_MUMBLE_STATE`**: which Mumble channels it was sent out of or could not join (the
  stv.tf host, the match's id and which of its channels), until they are asked for anew or the
  match is over.
- **With `STVTF_OPTOUT`**: who opted out (Discord user ids; for Mumble the certificate's hash, or
  the server and the id registered there), until they opt back in. 100,000 at most; from one
  Mumble channel no more than 64 are kept, as its server could ask in any number of names.

It leaves when told to, when it is moved, when the match ends or its invite is refused, or when
a channel keeps sending more voice than people say; in Discord also when the channel is empty. A Discord voice connection that drops has 5 s to come back.

What goes wrong in the bot is told to Sentry when `SENTRY_DSN` is set: the error and its stack,
the name of the machine it runs on, the addresses of its last requests to stv.tf (they name
matches; what follows a `?` is left out), and when a `/stv` command went wrong the Discord id of
whoever gave it. Not what was said, nor what the bot prints.

## Commands

| | |
|---|---|
| `/stv join link:<the link from stv.tf, with its invite> [delay:<seconds>]` | joins your voice channel, says it is recording, and passes it on; `delay` is the server's `tv_delay` (90 unless said), `0` for commentary |
| `/stv delay delay:<seconds>` | changes the delay as it goes; only those in the voice channel, and it is said there |
| `/stv leave` | leaves (only for those in the voice channel); it also leaves when the channel is empty or the match is gone |
| `/stv link` | where to link your Steam account (the one on your Discord profile), so your voice is your player's |
| `/stv unlink` | stv.tf forgets your Steam account and who you were said to be; for yourself, anywhere |
| `/stv optout` | the bot no longer records you, in any server; for yourself, anywhere |
| `/stv optin` | it records you again |

Voice only comes into a match with its invite: stv.tf gives the `/stv join` command to whoever
started the match and to casters (the match's or room's page, the 🔊 list), to paste here or to
pass on to a team. Anyone in the voice channel may run it. One channel per server (a second bot
account for two teams in one server, run with `STVTF_MUMBLE=0`: two that both do Mumble post
each Mumble channel's voice twice).

## Running

It is one half of a pair: it only talks to stv.tf servers
([stvtf-web](https://github.com/Arie/stvtf-web)) named in `STVTF_HOSTS`, each started with the
key the bot has for it. The one at stv.tf is the author's; to run your own, run stvtf-web too.

```
npm ci
DISCORD_TOKEN=… STVTF_VOICE_KEY=… STVTF_HOSTS=your.host npm start
```

| setting | |
|---|---|
| `DISCORD_TOKEN` | the bot's token, from its Discord application; without, it is in Mumble only and never signs in to Discord |
| `STVTF_VOICE_KEY` | the key the stv.tf servers were started with (their `STVTF_VOICE_KEY`), for every host that has none of its own; required unless every host has |
| `STVTF_BOT_KEYS` | each host's own key (its `STVTF_BOT_KEY`), as `host=key` pairs with commas or spaces between (`stv.tf=…,na.stv.tf=…`), the host written as in `STVTF_HOSTS`. A key is sent to its own host only, so one that leaks from a host opens no other |
| `STVTF_HOSTS` | the only hosts voice and a key are ever sent to, comma separated; required. Over https; plain http only to one named with it (`http://192.168.1.10:8080`, at a LAN) and to `localhost`. The first is where people link Steam and where the bot asks who they are, for matches on any of them: only it needs the Discord application |
| `STVTF_STATE` | a file to keep the Discord channels it is in, to go back into them when it starts; without, it goes back into none |
| `STVTF_MUMBLE_STATE` | a file to keep the Mumble channels it was kicked or moved out of or could not join, to stay out of them when it starts; without, it goes back into those too |
| `STVTF_OPTOUT` | a file to keep who opted out; without, they are recorded again once it restarts. Each bot keeps its own: who opted out with one is not opted out with a second |
| `SENTRY_DSN` | where errors are told (a Sentry project); without, nowhere. `SENTRY_RELEASE` and `SENTRY_ENVIRONMENT` say which version and where |
| `STVTF_MUMBLE_CERTS` | the certificates it signs in to Mumble servers by: base64 of the certificates and then their keys (PEM), in the same order; without, it signs in by none |
| `STVTF_MUMBLE` | `0` keeps it out of Mumble: for every bot but one, as each bot with Mumble on joins every channel stv.tf wants |
| `STVTF_MUMBLE_ANYWHERE` | `1` lets it join a Mumble server on this machine or its network: for trying out, and at a LAN. stv.tf refuses such servers too, until it is started with the same setting |
| `STVTF_OWN_HOSTS` | the public names or addresses of the machine it runs on, comma separated: it joins no Mumble server at their addresses (looked up when a server is joined, and kept 5 minutes), nor at those of its own network interfaces. In a container or behind NAT the interfaces do not have the public address, so name it here |

Node 26 or later. Without a key for each host or the hosts, or with a token Discord refuses, it says so and
exits. Stopped (`SIGINT`, `SIGTERM`), it leaves its channels, posts what it still holds, and exits
within 5 s. In Discord the bot is invited with the `bot` and `applications.commands` scopes and
the View Channels, Connect, Send Messages and Change Nickname permissions; it uses no privileged
intents. `npm test` runs the tests, none of which need Discord or a Mumble server.

## Checks

| command | |
|---|---|
| `mise run setup` | once per clone: Node and the linters `mise.toml` pins (checksums in `mise.lock`), the packages, the git hooks |
| `script/test` | every check: eslint, prettier, tsc, shellcheck, hadolint, actionlint, zizmor, the tests, `npm audit` and the image scan (`--help` for the rest; also `mise run test`); a linter that is not installed is skipped |
| `script/test --fix` | fixes what eslint and prettier can, then checks |
| `script/test -t image-scan` | builds the image (Docker) and fails on a HIGH or CRITICAL vulnerability that has a fix, in its Debian packages or `node_modules` (trivy) |
| `mise run lock-check` | fails when `mise.lock` and `mise.toml` differ; `mise lock` writes the lockfile again |

CI (`.github/workflows/ci.yml`) runs `script/test` on every push, pull request and weekly; CodeQL
(`codeql.yml`) reads `src/` and the workflows then too.

Before each commit the git hooks ([hk](https://hk.jdx.dev), `hk.pkl`) run the quick checks
(`mise run check`: all but the audit and the image scan), repair trailing whitespace and a missing
last newline in what is staged, and stop a commit with merge conflict markers, a file over 500 KB
or a secret (betterleaks, `.betterleaks.toml`). `hk check --all` runs them over every file.

## Mumble

Teams on Mumble need no command: on the match's page on stv.tf, whoever started it (or a caster)
gives the server's address, its password and the channel, and the bot joins there at once, marked
as recording (Mumble's own sign), and says so in the channel, with how to opt out. A message to
it or to its channel that is `!optout`, `!optin` or `!unlink` (the `!` may be left out) is taken
as in Discord, and answered to the sender alone. It works with any server it can
reach with a password. With certificates (`STVTF_MUMBLE_CERTS`) it signs in by one, the same each
time, under that one's name (`stv.tf`; a second bot on the same server at once by the second,
`stv.tf-2`, and so on): a server's admins know it again by its fingerprint, listed at
<https://stv.tf/mumble> (the bot's comment says so), and may register it, or let only
certificates in. More bots on a server than certificates, and the rest sign in by none.
Speakers are known by their certificate, or without one by who they are on that server, and put
on players on the match's page. Whatever length of packet they send (10 to 60 ms) is regrouped
into 20 ms without decoding. The server must be out on the internet and not on the bot's own
machine (`STVTF_OWN_HOSTS`), unless `STVTF_MUMBLE_ANYWHERE` is set. When no connection can be
made the page says `Could not join: unreachable`, whatever went wrong (refused, no answer, no
Mumble server there): which it was is in the bot's log only, so the bot cannot be used to find
open ports. What a Mumble server itself answers (a wrong password, no such channel) is shown. When the connection is lost (the server restarts, the network
fails) the bot joins again: after 2 s, then longer each time, for some 8 minutes. Kicked or
moved, or gone from a server that sent too much voice, it stays out until it is asked in again
on the page; also after a restart, with `STVTF_MUMBLE_STATE`.

## At a LAN

Mumble only, with no internet:

```
STVTF_VOICE_KEY=… STVTF_HOSTS=http://192.168.1.10:8080 STVTF_MUMBLE_ANYWHERE=1 npm start
```

- No `DISCORD_TOKEN`: it never signs in to Discord.
- `http://` before a host: plain http to it.
- stvtf-web runs with the same `STVTF_VOICE_KEY` and `STVTF_MUMBLE_ANYWHERE=1`.

## Deploying

`config/deploy.yml` is the Kamal config: one container on the stv.tf host in Europe, no proxy
and no ports (it only connects out). Secrets are read from `~/.config/stvtf/`:

| file | |
|---|---|
| `ghcr.token` | the registry token `bin/build` pushes with |
| `ghcr-pull.token` | the registry token the host pulls with, if there is one |
| `voice-bot.token` | the bot's token, from its Discord application |
| `bot-eu.key`, `bot-na.key`, `bot-au.key`, `bot-sea.key` | `openssl rand -hex 32` each; the key that stv.tf region is started with (`STVTF_BOT_KEY`), and the bot sends to it alone |
| `voice.key` | the one key from before regions had their own, for a region whose file above is not there; not needed once all four are |

| command | |
|---|---|
| `bin/build` | builds and pushes the image, tagged with the commit |
| `bin/deploy` | stops the running bot, then starts the new one |
| `kamal logs` | follows its log |

A deploy takes the bot out of its voice channels for some seconds, and what is said meanwhile is
not heard. It goes back into each when it starts. Discord's are kept in `STVTF_STATE`
(`/data/discord.json`, on the `stvtf-voice-bot` volume): it says nothing there and keeps its name,
and forgets one it cannot go back into. Mumble's are asked of stv.tf: it says there that it
leaves and, back, that it records. Those it was kicked or moved out of, or could not join, are
kept in `STVTF_MUMBLE_STATE` (`/data/mumble.json`): it stays out of them until asked in anew.
Who opted out is kept in `STVTF_OPTOUT` (`/data/optout.json`).

The `/stv` command is set at Discord anew each time the bot starts, so a deploy that adds a
subcommand makes it known there; a Discord client may show the old list until it is restarted.
