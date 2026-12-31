# The stv.tf voice bot: one small Node process.
# The base image is pinned by digest; Dependabot moves the digest (.github/dependabot.yml).
FROM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS base

FROM base AS packages
WORKDIR /app
COPY package.json package-lock.json ./
# No package needs its install script: those with native code ship it built.
RUN npm ci --omit=dev --ignore-scripts

FROM base
# The bot never runs npm, and npm's own packages have advisories the image scan would report.
RUN rm -r /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
COPY package.json ./
COPY --from=packages /app/node_modules ./node_modules
COPY src ./src
# /data is a volume for the STVTF_STATE and STVTF_MUMBLE_STATE files (the channels the bot is in,
# and those it stays out of). The node user owns it, so the bot can write there.
RUN mkdir /data && chown node:node /data
USER node
CMD ["node", "--import", "./src/instrument.mjs", "src/bot.mjs"]
