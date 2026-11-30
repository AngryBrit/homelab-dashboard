# HomeLab dashboard

A single-page dashboard for an unRAID server. It shows array and pool usage, CPU, memory, alerts and app updates from unRAID, WAN traffic and top clients from UniFi, your media and download apps, network services, and a live table of running containers.

It's a small Node.js app with no npm dependencies. The server polls each service every 30 seconds, and the page polls the server.

## Try it first with sample data

```bash
node server/index.js --demo      # needs Node 20+
# open http://localhost:3000
```

## Run it on unRAID

unRAID can't build images from its web UI, so pick one of these routes.

### Option A: build on the server (quickest)

1. Copy this folder to `/mnt/user/appdata/homelab-dashboard-src/`.
2. Copy `.env.example` to `.env` and fill in the services you use.
3. In the unRAID terminal:
   ```bash
   cd /mnt/user/appdata/homelab-dashboard-src
   docker compose up -d --build
   ```
   With the **Docker Compose Manager** plugin, you can instead add a stack that points at this folder and press *Compose up*.

### Option B: publish the image, then use the unRAID template

1. Push this folder to a GitHub repository. `.github/workflows/docker.yml` builds the image and publishes it to `ghcr.io/<you>/<repo>:latest`. If the package is private, make it public, or add registry credentials on unRAID.
2. Copy `unraid/homelab-dashboard.xml` to `/boot/config/plugins/dockerMan/templates-user/my-homelab-dashboard.xml`, then set `<Repository>` to your image.
3. Go to **Docker → Add Container**, choose the *homelab-dashboard* template, fill in your services, then select **Apply**.

Open `http://<unraid-ip>:3000`.

## What each card needs

Any card whose variables are blank is hidden. The full list is in `.env.example`.

| Card | Variables | Notes |
|---|---|---|
| unRAID | `UNRAID_URL`, `UNRAID_API_KEY` | Uses unRAID's built-in GraphQL API (7.2+, or the Unraid Connect plugin). Without a key it still shows CPU, memory and uptime (read from `/proc`), plus storage if you mount shares and set `STORAGE_PATHS`. |
| App updates / Running apps | Docker socket mount | Mount `/var/run/docker.sock` read-only. For *Update available* flags, also mount `/var/lib/docker/unraid-update-status.json`. |
| UniFi | `UNIFI_URL` + `UNIFI_API_KEY` (or `UNIFI_USERNAME`/`UNIFI_PASSWORD`) | UDM, UDR and Cloud Gateways work out of the box. For a self-hosted Network app, set `UNIFI_CONTROLLER=classic`. If you use a username and password, use a local account without 2FA. |
| Plex | `PLEX_URL`, `PLEX_TOKEN` | Library counts refresh every 10 minutes. |
| Jellyfin | `JELLYFIN_URL`, `JELLYFIN_API_KEY` | Dashboard → API keys. |
| Sonarr / Radarr / Prowlarr | `*_URL`, `*_API_KEY` | Settings → General. Health warnings and stuck imports show as notes. |
| Seerr | `SEERR_URL`, `SEERR_API_KEY` | Also works with Overseerr and Jellyseerr (set `SEERR_NAME`). |
| Bazarr | `BAZARR_URL`, `BAZARR_API_KEY` | Shows episodes and movies missing subtitles, and throttled providers. Health issues and throttling flag the card. |
| Maintainerr | `MAINTAINERR_URL` (+ optional `MAINTAINERR_API_KEY`) | Shows active rules, collections, items queued for removal, and the next removal date. |
| Deluge | `DELUGE_URL`, `DELUGE_PASSWORD` | Web UI password. Connects the Web UI to the first daemon if it isn't connected. |
| qBittorrent | `QBIT_URL`, `QBIT_USERNAME`, `QBIT_PASSWORD` | Leave the username blank if the dashboard's IP is on qBittorrent's auth-bypass list. |
| Spotify | `YOUR_SPOTIFY_URL`, `YOUR_SPOTIFY_TOKEN` | Needs a self-hosted [your_spotify](https://github.com/Yooooomi/your_spotify) server. Point it at the API URL and use a public token. |
| Steam | `STEAM_API_KEY`, `STEAM_ID` | Your profile's game details must be public. |
| Authentik | `AUTHENTIK_URL`, `AUTHENTIK_TOKEN` | Admin interface → Directory → Tokens. |
| Cloudflare | `CLOUDFLARED_METRICS_URL` | Set `TUNNEL_METRICS=0.0.0.0:2000` on the cloudflared container and publish port 2000 on your LAN. |
| HTTP checks | `HTTP_CHECKS` | `Name\|URL\|icon; Name\|URL\|icon`. Uptime covers the last 24 hours since the container started. |

Use LAN addresses (`http://192.168.x.x:port`). A container's own name only resolves when both containers are on the same custom Docker network. Self-signed HTTPS certificates are accepted.

## Good to know

- **Docker socket access** is effectively root on the host. If that worries you, run [docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy) with `CONTAINERS=1` and set `DOCKER_HOST=tcp://<proxy>:2375`.
- **Exposing it outside your LAN?** Put it behind Authentik or Cloudflare Access, or at least set `DASHBOARD_USERNAME` and `DASHBOARD_PASSWORD`.
- **Header counts**: each card is *online*, *needs attention* (a health warning, alerts, pending requests, an update) or *offline* (unreachable). The *Needs attention* button lists every issue.
- **Icons** load from the [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) CDN. If one can't load, the card shows the service's first letter instead.
- **Debugging**: `docker logs homelab-dashboard` shows one line per failing service. Set `DEBUG=1` to get stack traces.

## Project layout

```
server/index.js        HTTP server, /api/state, static files
server/poller.js       Runs each collector on its own timer
server/collectors/     One file per integration
server/demo.js         Sample data (DEMO=true)
public/                The page: index.html, styles.css, app.js
unraid/                unRAID container template
```
