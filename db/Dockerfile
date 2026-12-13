# One-off setup for Docker Compose: apply the migrations, then load the demo seed
# into an empty database. Used only by docker-compose.yml, never by the live site.
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-client \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /db
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY migrate.js setup.sh ./
COPY migrations ./migrations
COPY seeds ./seeds
# COPY keeps the files' permissions from your computer, which can be "owner only"
# (root here): make them readable by everyone so the node user below can run them.
RUN chmod -R a+rX /db
USER node
CMD ["sh", "setup.sh"]
