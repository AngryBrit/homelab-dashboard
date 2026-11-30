# Configuration

Everything is set with environment variables. With Compose they go in `.env` (copy `.env.example`). With the unRAID template they're the fields on the container's settings page. The template shows the common ones; add any others with **Add another Path, Port, Variable, Label or Device → Variable**.

## How values are read

- **Services turn themselves on.** A card appears once its required variables have values, and stays hidden while they're blank. The unRAID card is the exception: it's always shown.
- **Leading and trailing spaces are trimmed.** A trailing `/` on a URL is removed.
- **True or false** settings accept `1`, `true`, `yes` or `on` (in any case) as true. Anything else, or blank, is false.
- **Lists** (`DOCKER_HIDE`, `STORAGE_PATHS`) are separated by commas. `HTTP_CHECKS` uses semicolons, because its entries contain other punctuation.
- **Use LAN addresses** such as `http://192.168.1.10:8989`. A container's name only resolves when both containers are on the same custom Docker network, and the default bridge network isn't one.
- **Watch the sample values.** `.env.example` comes with sample values for `UNRAID_URL`, `UNIFI_URL`, `PLEX_URL` and `HTTP_CHECKS`. `UNIFI_URL` and `HTTP_CHECKS` switch their cards on by themselves, so clear them if you don't use UniFi or that check.

Changes take effect when the container restarts.

## General

| Variable | Default | What it does |
|---|---|---|
| `DASHBOARD_TITLE` | `HomeLab` | The heading and browser tab title. |
| `REFRESH_SECONDS` | `30` | How often each service is polled, in seconds. The minimum is 10. Spotify (2 minutes), Steam (1 minute) and Maintainerr (2 minutes) use their own fixed intervals. The page asks the server for new data every 15 seconds, whatever this is set to. |
| `TZ` | container default (UTC) | The server's time zone. It affects date labels worked out on the server, such as Sonarr's *today* and *tomorrow*. The clock in the header uses the browser's time zone. |
| `DEMO` | `false` | Show sample data instead of polling anything. Running with `--demo` does the same. |
| `DASHBOARD_USERNAME` | blank | Username for HTTP basic auth. |
| `DASHBOARD_PASSWORD` | blank | Setting a password turns basic auth on. The username can be blank. `/api/health` is never protected. |
| `PORT` | `3000` | The port the server listens on inside the container. Change the published port mapping rather than this. |
| `DEBUG` | unset | Log full stack traces for failing services. **Any** value turns it on, including `0` and `false`, so remove it to turn it off. |

## Links

Every card links to its service. The link defaults to the service's URL. Set `<PREFIX>_LINK` to send it somewhere else, for example `PLEX_LINK=https://app.plex.tv`.

This works for `UNRAID`, `UNIFI`, `PLEX`, `JELLYFIN`, `SONARR`, `RADARR`, `PROWLARR`, `SEERR`, `BAZARR`, `MAINTAINERR`, `DELUGE`, `QBIT`, `AUTHENTIK`, `STEAM`, `CLOUDFLARED` and `YOUR_SPOTIFY`. There are three special cases:

- `YOUR_SPOTIFY_LINK` has no default, because `YOUR_SPOTIFY_URL` points at the API rather than the web client. Without it the Spotify card isn't clickable.
- `STEAM_LINK` defaults to your Steam profile.
- `CLOUDFLARED_LINK` defaults to `https://one.dash.cloudflare.com/`.

HTTP checks link to the URL they check.

## unRAID

| Variable | Default | What it does |
|---|---|---|
| `UNRAID_URL` | blank | The unRAID web UI address, for example `http://192.168.1.10`. |
| `UNRAID_API_KEY` | blank | An API key from **Settings → Management Access → API Keys** (unRAID 7.2 or later). A read-only key is enough. On older releases, install the *Unraid Connect* plugin to get the API. |
| `UNRAID_NAME` | `unRAID` | The card's name. |
| `STORAGE_PATHS` | blank | Storage to show when there's no API key, as `Label=/path` pairs separated by commas, for example `Array=/host/mnt/user,Cache=/host/mnt/cache,Fast=/host/mnt/fast`. A path on its own uses the path as its label. When blank, `/host/mnt/user` and `/host/mnt/cache` are used if they're mounted. |
| `HOST_PROC` | `/proc` | Where to read CPU, memory and uptime from when the API doesn't supply them. Inside Docker, `/proc` already shows the host's figures. |

## Docker (running apps)

| Variable | Default | What it does |
|---|---|---|
| `DOCKER_HOST` | `unix:///var/run/docker.sock` | The Docker Engine API. Use `tcp://<host>:2375` for a docker-socket-proxy. |
| `DOCKER_HIDE` | blank (`homelab-dashboard` in the examples) | Container names to leave out of the table, separated by commas. Not case-sensitive. |
| `DOCKER_SHOW_STOPPED` | `false` | Also list stopped containers. |
| `DOCKER_DISABLED` | `false` | Turn off the Docker integration completely. |
| `DOCKER_UPDATE_STATUS_FILE` | `/host/unraid-update-status.json` | Where unRAID's update status file is mounted in the container. |

## UniFi

| Variable | Default | What it does |
|---|---|---|
| `UNIFI_URL` | blank | The gateway or controller address, for example `https://192.168.1.1`. Setting this turns the card on. |
| `UNIFI_API_KEY` | blank | An API key from **Network → Settings → Control Plane → Integrations**. Use this, or a username and password. |
| `UNIFI_USERNAME` | blank | A local admin account without two-factor authentication. |
| `UNIFI_PASSWORD` | blank | That account's password. |
| `UNIFI_SITE` | `default` | The site's short name, as it appears in the controller's URLs. |
| `UNIFI_CONTROLLER` | `unifios` | `unifios` for UDM, UDR and Cloud Gateways. `classic` for a self-hosted Network application. |
| `UNIFI_NAME` | gateway name | The card's subtitle. |

## Media and downloads

| Variable | Required | What it does |
|---|---|---|
| `PLEX_URL`, `PLEX_TOKEN` | both | Plex server address and [token](https://support.plex.tv/articles/204059436). |
| `JELLYFIN_URL`, `JELLYFIN_API_KEY` | both | Key from **Dashboard → API keys**. |
| `SONARR_URL`, `SONARR_API_KEY` | both | Key from **Settings → General**. |
| `RADARR_URL`, `RADARR_API_KEY` | both | Key from **Settings → General**. |
| `PROWLARR_URL`, `PROWLARR_API_KEY` | both | Key from **Settings → General**. |
| `SEERR_URL`, `SEERR_API_KEY` | both | Seerr, Overseerr or Jellyseerr. Key from **Settings → General**. |
| `SEERR_NAME` | no | The card's name (default `Seerr`). If it contains *Overseerr*, the Overseerr icon is used. |
| `BAZARR_URL`, `BAZARR_API_KEY` | both | Key from **Settings → General → Security**. |
| `MAINTAINERR_URL` | yes | Maintainerr's address, for example `http://192.168.1.10:6246`. |
| `MAINTAINERR_API_KEY` | no | Only if your instance needs one. |
| `DELUGE_URL`, `DELUGE_PASSWORD` | both | The Web UI address and password. |
| `QBIT_URL` | yes | The qBittorrent Web UI address. |
| `QBIT_USERNAME`, `QBIT_PASSWORD` | no | Leave the username blank if the dashboard's IP is on qBittorrent's *Bypass authentication* list. |

## Personal

| Variable | Required | What it does |
|---|---|---|
| `YOUR_SPOTIFY_URL` | yes | The address of a self-hosted [your_spotify](https://github.com/Yooooomi/your_spotify) **API server**, not its web client. |
| `YOUR_SPOTIFY_TOKEN` | yes | your_spotify's public token, from **Settings → Public token**. |
| `STEAM_API_KEY` | yes | From [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey). |
| `STEAM_ID` | yes | Your 17-digit SteamID64. Your profile's game details must be public. |

## Network and security

| Variable | Required | What it does |
|---|---|---|
| `AUTHENTIK_URL`, `AUTHENTIK_TOKEN` | both | Token from **Admin interface → Directory → Tokens**. It needs to read users, outposts, events and the version. |
| `CLOUDFLARED_METRICS_URL` | yes | cloudflared's metrics endpoint, for example `http://192.168.1.10:2000/metrics`. Set `TUNNEL_METRICS=0.0.0.0:2000` on the cloudflared container and publish port 2000 on your LAN. |
| `HTTP_CHECKS` | yes | Up/down checks, written as `Name\|URL\|icon` entries separated by semicolons, for example `Home Assistant\|http://192.168.1.10:8123\|home-assistant; NAS\|https://192.168.1.20`. The icon is optional. Names come from [dashboardicons.com](https://dashboardicons.com), and without one the name is used in lower case with hyphens. |
