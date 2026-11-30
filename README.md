# HomeLab dashboard

A single-page dashboard for an unRAID server. It shows array and pool usage, CPU, memory, alerts and app updates from unRAID, WAN traffic and top clients from UniFi, your media and download apps, network services, and a live table of running containers.

It's a small Node.js app with no npm dependencies. The server polls each service every 30 seconds, and the page polls the server. You set services up on its settings page, with a *Test connection* button for each one, or with environment variables. Any service you don't set up is simply hidden.

**Current version:** see [CHANGELOG.md](CHANGELOG.md). The running version shows under the date in the page header.

## Try it first with sample data

```bash
node server/index.js --demo      # needs Node 20+
# open http://localhost:3000
```

## Install on unRAID

**Quickest:** copy this folder to `/mnt/user/appdata/homelab-dashboard-src/`, copy `.env.example` to `.env`, then run `docker compose up -d --build` in that folder.

**Or use the published image**, `angrybrit/homelab-dashboard:latest` on Docker Hub or `ghcr.io/angrybrit/homelab-dashboard:latest` on GitHub, with the template in `unraid/homelab-dashboard.xml`. Both are the same image. Keep the *Config folder* mapping, which is where your settings are saved.

Then open `http://<unraid-ip>:3000`, select the gear in the header, choose an admin password and add your services. The [installation guide](docs/installation.md) covers both routes step by step, plus image tags, updating and security.

## What it supports

| Area | Services |
|---|---|
| System | unRAID (GraphQL API, or `/proc` and mounted shares), UniFi (UniFi OS gateways and self-hosted controllers), Docker |
| Media | Plex, Tautulli, Jellyfin, Sonarr, Radarr, Prowlarr, Seerr, Overseerr, Jellyseerr, Bazarr, Maintainerr |
| Downloads | Deluge, qBittorrent, SABnzbd, NZBGet |
| Personal | Spotify (through a self-hosted your_spotify), Steam |
| Network and security | Authentik, Cloudflare Tunnel, HTTP up/down checks |

[Integrations](docs/integrations.md) explains what each card shows and when it asks for attention. [Configuration](docs/configuration.md) lists every setting.

## Documentation

- [Installation](docs/installation.md): Compose, the unRAID template, image tags, updates and security
- [Configuration](docs/configuration.md): the settings page, and every environment variable and volume
- [Integrations](docs/integrations.md): what each card shows and which API calls it makes
- [Troubleshooting](docs/troubleshooting.md): what the error messages mean
- [HTTP API](docs/api.md): `/api/health` and `/api/state`
- [Development](docs/development.md): how the code fits together and how to add an integration
- [Versioning and releases](docs/releasing.md): version policy, image tags and cutting a release

## Versions

Releases follow [semantic versioning](https://semver.org/). Each release is tagged on GitHub and published as an image tagged `1.2.3`, `1.2`, `1` and `latest`. The newest build of `main` is tagged `edge`. Pin to a major version such as `1` to get fixes and features without breaking changes. The [changelog](CHANGELOG.md) lists what changed in each version.

## Good to know

- **The Docker socket is effectively root on the host.** If that worries you, use a [docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy) (see [installation](docs/installation.md#keep-it-secure)).
- **Choose the settings password as soon as you install it**, or set `SETTINGS_PASSWORD`. Until then, anyone who can reach the dashboard could choose it.
- **Don't expose it to the internet without a sign-in in front of it.** Use Authentik or Cloudflare Access, or at least set `DASHBOARD_USERNAME` and `DASHBOARD_PASSWORD`.
- **Something not showing?** `docker logs homelab-dashboard` shows one line for each failing service, and [troubleshooting](docs/troubleshooting.md) explains what they mean.
