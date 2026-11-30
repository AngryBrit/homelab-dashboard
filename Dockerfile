FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000

# No npm dependencies: just copy the app.
COPY package.json ./
COPY server ./server
COPY public ./public

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

# Runs as root so it can read /var/run/docker.sock, which is root-owned on unRAID.
CMD ["node", "server/index.js"]
