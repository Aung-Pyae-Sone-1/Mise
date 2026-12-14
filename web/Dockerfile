# The web app (Next.js) as a container, for Cloud Run and Docker Compose.
# Three stages; only the last one becomes the image.

# 1. deps: every package, exactly as package-lock.json says
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# 2. build: the production build, with output "standalone" (next.config.ts)
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The site's public address, for the link preview image. About, Login and Logged
# out are made once, here, so the address must be known at build time. Not a secret.
ARG SITE_URL=""
# lib/db.ts needs DATABASE_URL to exist when a file imports it. Nothing connects
# while building, so a placeholder is enough. It is not a secret, and it is set for
# this one command only: the image gets the real address when it starts.
RUN SITE_URL="$SITE_URL" DATABASE_URL=postgres://build:build@localhost:5432/build npm run build

# 3. run: only what the running app needs
FROM node:22-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=8080
# standalone: server.js and only the node_modules it uses; static: CSS, JS, fonts
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
# Run as the image's normal user "node", never as root.
USER node
EXPOSE 8080
CMD ["node", "server.js"]
