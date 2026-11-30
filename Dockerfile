FROM node:22-alpine

# CI passes the git commit so the page and /api/health can show which build is running.
ARG REVISION=""

WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    CONFIG_DIR=/config \
    APP_REVISION=$REVISION

LABEL org.opencontainers.image.title="homelab-dashboard" \
      org.opencontainers.image.description="A single-page homelab dashboard for unRAID, UniFi and self-hosted apps." \
      org.opencontainers.image.revision=$REVISION

# No npm dependencies: just copy the app. package.json also carries the version.
COPY package.json ./
COPY server ./server
COPY public ./public

# Settings saved from the settings page. Map this to a folder on the host to keep them.
RUN mkdir -p /config

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

# Runs as root so it can read /var/run/docker.sock, which is root-owned on unRAID.
CMD ["node", "server/index.js"]
