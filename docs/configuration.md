# Configuration

There are two ways to configure the dashboard, and you can mix them:

- **The settings page.** Select the gear in the dashboard's header, or go to `http://<server>:3000/settings`. Changes apply as soon as you save them, with no restart.
- **Environment variables.** With Compose they go in `.env` (copy `.env.example`). With the unRAID template, add them on the container's edit page with **Add another Path, Port, Variable, Label or Device → Variable**. The template only lists the time zone and the passwords, which can't be set on the settings page.

Every setting on this page is listed under its environment variable name. The settings page uses the same names behind the scenes.

## The settings page

**Admin password.** The first time you open the settings page, it asks you to choose an admin password. Until you do, anyone who can reach the dashboard could choose it instead, so do this straight after installing. To avoid that window completely, set `SETTINGS_PASSWORD` before starting the container. The password protects only the settings page: the dashboard itself stays as open as it was (see `DASHBOARD_PASSWORD` below to protect that too).

**Environment variables win.** If an environment variable has a value, the matching setting is locked on the settings page and shows which variable sets it. To manage that setting from the page instead, remove the variable (or clear its value) and restart the container. Blank variables don't lock anything, so unRAID template fields you've left empty are fine.

**Secrets are write-only.** API keys, tokens and passwords are never sent back to your browser. The page shows whether each one is saved, and you can replace or remove it.

**Test connection** tries a service with what's on the screen, including changes you haven't saved yet, and shows what it found or why it failed.

**Where settings are kept.** Saved settings go in `settings.json` in the config folder: `/config` in the container. Map that to a folder on your server, such as `/mnt/user/appdata/homelab-dashboard`, or your settings are lost whenever the container is updated. The settings page warns you if the folder isn't mapped. The file holds your API keys in plain text, readable only by its owner, so treat the folder like any other appdata containing credentials. The admin password is stored as a salted scrypt hash.

Some settings can only be set with environment variables, because they need a restart or because they protect the dashboard itself: `PORT`, `TZ`, `DEBUG`, `DASHBOARD_USERNAME`, `DASHBOARD_PASSWORD`, `SETTINGS_PASSWORD`, `CONFIG_DIR`, `HOST_PROC` and `DOCKER_UPDATE_STATUS_FILE`.

## How values are read

- **Services turn themselves on.** A card appears once its required settings have values, and stays hidden while they're blank. The unRAID card is the exception: it's shown whenever the *System* section is (see [Sections](#sections)).
- **Blank means default.** A blank environment variable is treated as unset, so the setting falls back to the settings page or its default.
- **Leading and trailing spaces are trimmed.** A trailing `/` on a URL is removed.
- **True or false** settings accept `1`, `true`, `yes` or `on` (in any case) as true. Anything else, or blank, is false.
- **Lists** (`DOCKER_HIDE`, `STORAGE_PATHS`) are separated by commas. `HTTP_CHECKS` uses semicolons, because its entries contain other punctuation.
- **Use LAN addresses** such as `http://192.168.1.10:8989`. A container's name only resolves when both containers are on the same custom Docker network, and the default bridge network isn't one.
- **Only fill in what you mean to lock.** `.env.example` leaves every setting blank and the unRAID template leaves services out, so the settings page can manage all of them. Fill in a variable only if you want that setting fixed.

Changes to environment variables take effect when the container restarts. Changes on the settings page take effect when you save.

## General

| Variable | Default | What it does |
|---|---|---|
| `DASHBOARD_TITLE` | `HomeLab` | The heading and browser tab title. |
| `REFRESH_SECONDS` | `30` | How often each service is polled, in seconds. The minimum is 10. Spotify (2 minutes), Steam (1 minute) and Maintainerr (2 minutes) use their own fixed intervals. The page asks the server for new data every 15 seconds, whatever this is set to. |
| `TZ` | container default (UTC) | The server's time zone. It affects date labels worked out on the server, such as Sonarr's *today* and *tomorrow*. The clock in the header uses the browser's time zone. |
| `CARDS_PER_ROW` | blank (as many as fit) | `2`, `3` or `4` service cards per row. Cards widen to fill their row, including a last row with fewer cards, and narrow screens show fewer per row. The unRAID and UniFi cards and the running apps table still take a whole row. |
| `SHOW_POSTERS` | `true` | `false` hides the posters beside streams on the Plex, Jellyfin and Tautulli cards, and the dashboard stops fetching them. |
| `UPDATE_CHECK_DISABLED` | `false` | `true` stops the dashboard checking for new releases. Otherwise it asks GitHub's API for the latest release every 6 hours, and when there's a newer one, a yellow pill under the date links to its release notes. Nothing about your setup is sent. On the settings page it's under **General → More options**. |
| `DEMO` | `false` | Show sample data instead of polling anything. Running with `--demo` does the same. |
| `DASHBOARD_USERNAME` | blank | Username for HTTP basic auth. |
| `DASHBOARD_PASSWORD` | blank | Setting a password turns basic auth on for the whole dashboard, including the settings page. The username can be blank. `/api/health` is never protected. |
| `SETTINGS_PASSWORD` | blank | The settings page's admin password. When set, it replaces any password chosen on the page, and it can only be changed here. |
| `CONFIG_DIR` | `/config` in the image, `./config` otherwise | Where `settings.json` is kept. |
| `PORT` | `3000` | The port the server listens on inside the container. Change the published port mapping rather than this. |
| `DEBUG` | unset | Log full stack traces for failing services. **Any** value turns it on, including `0` and `false`, so remove it to turn it off. |

`DEMO` also turns on when the server is started with `--demo`, and in that case it can't be turned off from the settings page.

## Sections

The dashboard is made of sections, each with a heading and its cards. Arrange them under **Settings → Dashboard → Sections**:

- **Add, rename, reorder and delete sections.** Leave a name blank to show the cards without a heading. Deleting a section moves its cards to the section above it (or below, for the first one), so nothing is lost. There's always at least one section, and at most 20.
- **Move cards** by dragging them by the handle, icon or name, with the up and down arrows (which carry on into the next section at the ends), or by picking a section from the card's list. The arrows and list work with a keyboard and on touch screens.
- **Show or hide a section** with its switch. Services in a hidden section aren't checked, and don't count towards the totals or the *Needs attention* panel. Their settings are kept, so showing the section again brings its cards straight back. A good way to park a single card is a hidden section of its own.
- **Reset to the default layout** puts everything back as it was installed.

Every card can be placed, including unRAID, UniFi and the running apps table. All HTTP checks move together as one card. Cards for services that aren't set up are listed too, dimmed, so you can place them in advance. They appear on the dashboard once they're set up.

The running apps table takes a whole row, and so does the UniFi chart, unless unRAID is right next to it, in which case they share a row as in the default layout. While the unRAID card is shown, Docker is still checked even if the running apps table is hidden, because the unRAID card counts app updates from it.

On the settings page, a service that's set up but in a hidden section shows *Section hidden* instead of *On the dashboard*. **Test connection** still works for it.

| Variable | Default | What it does |
|---|---|---|
| `DASHBOARD_LAYOUT` | blank (the default layout) | The layout as JSON. It's much easier to use the settings page. Setting this locks the editor there. |

The JSON is a list of sections. `id` is lower-case letters, numbers and hyphens. `cards` takes the ids `unraid`, `unifi`, `docker`, `plex`, `tautulli`, `jellyfin`, `sonarr`, `sonarr-2`, `sonarr-3`, `radarr`, `radarr-2`, `radarr-3`, `prowlarr`, `seerr`, `bazarr`, `maintainerr`, `deluge`, `qbittorrent`, `sabnzbd`, `nzbget`, `spotify`, `steam`, `authentik`, `cloudflared` and `checks`. Cards you leave out are added to their usual section, or to the last section. For example:

```json
[
  { "id": "system", "title": "", "show": true, "cards": ["unraid", "unifi"] },
  { "id": "watch", "title": "Watching", "show": true, "cards": ["plex", "seerr", "sonarr", "radarr"] },
  { "id": "parked", "title": "Parked", "show": false, "cards": ["steam", "spotify"] }
]
```

If the JSON in `DASHBOARD_LAYOUT` isn't valid, the dashboard logs why and uses the default layout.

## Links

Every card links to its service. The link defaults to the service's URL. Set `<PREFIX>_LINK` to send it somewhere else, for example `PLEX_LINK=https://app.plex.tv`.

This works for `UNRAID`, `UNIFI`, `PLEX`, `TAUTULLI`, `JELLYFIN`, `SONARR` (and `SONARR_2`, `SONARR_3`), `RADARR` (and `RADARR_2`, `RADARR_3`), `PROWLARR`, `SEERR`, `BAZARR`, `MAINTAINERR`, `DELUGE`, `QBIT`, `SABNZBD`, `NZBGET`, `AUTHENTIK`, `STEAM`, `CLOUDFLARED` and `YOUR_SPOTIFY`. There are three special cases:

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
| `DOCKER_HIDE` | `homelab-dashboard` | Container names to leave out of the table, separated by commas. Not case-sensitive. The default hides the dashboard's own container. |
| `DOCKER_SHOW_STOPPED` | `false` | Also list stopped containers. |
| `DOCKER_DISABLED` | `false` | Turn off the Docker integration completely. |
| `DOCKER_UPDATE_STATUS_FILE` | `/host/unraid-update-status.json` | Where unRAID's update status file is mounted in the container. |

## UniFi

| Variable | Default | What it does |
|---|---|---|
| `UNIFI_URL` | blank | The gateway or controller address, for example `https://192.168.1.1`. Setting this turns the card on. |
| `UNIFI_API_KEY` | blank | An API key from **Network → Settings → Control Plane → Integrations**. Use this, or a username and password. |
| `UNIFI_USERNAME` | blank | A local admin account without two-factor authentication. Use it instead of an API key, or as well as one: some UniFi versions don't let API keys read traffic history, and the chart then uses the account for that. On Network 11 the account needs Full Admin access to Network for history. |
| `UNIFI_PASSWORD` | blank | That account's password. |
| `UNIFI_SITE` | `default` | The site's short name, as it appears in the controller's URLs. |
| `UNIFI_CONTROLLER` | `unifios` | `unifios` for UDM, UDR and Cloud Gateways. `classic` for a self-hosted Network application. |
| `UNIFI_NAME` | gateway name | The card's subtitle. |

## Media and downloads

| Variable | Required | What it does |
|---|---|---|
| `PLEX_URL`, `PLEX_TOKEN` | both | Plex server address and [token](https://support.plex.tv/articles/204059436). |
| `TAUTULLI_URL`, `TAUTULLI_API_KEY` | both | Key from **Settings → Web Interface → API**. Tick *Enable API* first. |
| `TAUTULLI_MERGE` | no | `true` (the default) puts Tautulli's figures on the Plex card when Plex is set up too, so streams are listed once. `false` gives Tautulli a card of its own. |
| `JELLYFIN_URL`, `JELLYFIN_API_KEY` | both | Key from **Dashboard → API keys**. |
| `SONARR_URL`, `SONARR_API_KEY` | both | Key from **Settings → General**. |
| `SONARR_NAME` | no | The card's name (default `Sonarr`). |
| `RADARR_URL`, `RADARR_API_KEY` | both | Key from **Settings → General**. |
| `RADARR_NAME` | no | The card's name (default `Radarr`). |
| `PROWLARR_URL`, `PROWLARR_API_KEY` | both | Key from **Settings → General**. |
| `SEERR_URL`, `SEERR_API_KEY` | both | Seerr, Overseerr or Jellyseerr. Key from **Settings → General**. |
| `SEERR_NAME` | no | The card's name (default `Seerr`). If it contains *Overseerr*, the Overseerr icon is used. |
| `BAZARR_URL`, `BAZARR_API_KEY` | both | Key from **Settings → General → Security**. |
| `MAINTAINERR_URL` | yes | Maintainerr's address, for example `http://192.168.1.10:6246`. |
| `MAINTAINERR_API_KEY` | no | Only if your instance needs one. |
| `DELUGE_URL`, `DELUGE_PASSWORD` | both | The Web UI address and password. |
| `QBIT_URL` | yes | The qBittorrent Web UI address. |
| `QBIT_API_KEY` | no | qBittorrent 5.2 or later. The key from **Options → Web UI → Authentication**. Use this, or a username and password. |
| `QBIT_USERNAME`, `QBIT_PASSWORD` | no | Instead of an API key. Leave both blank if the dashboard's IP is on qBittorrent's *Bypass authentication* list. |
| `SABNZBD_URL`, `SABNZBD_API_KEY` | both | The full API key from **Config → General → Security**, not the NZB key. |
| `NZBGET_URL` | yes | The NZBGet web interface address, for example `http://192.168.1.10:6789`. |
| `NZBGET_USERNAME`, `NZBGET_PASSWORD` | no | *ControlUsername* and *ControlPassword* from **Settings → Security** (NZBGet's own defaults are `nzbget` and `tegbzn6789`). A restricted user works too. Leave the username blank only if NZBGet has no password. |

### More than one Sonarr or Radarr

You can add a second and third Sonarr and Radarr, for example one for anime or one for 4K. Each gets its own card. On the settings page, use **Add another Sonarr** or **Add another Radarr**, and give it a card name such as *Sonarr Anime*. To remove one, use **Remove Sonarr 2** on its settings.

With environment variables, put `_2` or `_3` after the service's name. For example:

```env
SONARR_2_URL=http://192.168.1.10:8990
SONARR_2_API_KEY=your-key
SONARR_2_NAME=Sonarr Anime
```

`_LINK` works the same way, such as `SONARR_2_LINK`. In `DASHBOARD_LAYOUT`, the extra cards are `sonarr-2`, `sonarr-3`, `radarr-2` and `radarr-3`. If your layout doesn't place one, it goes straight after the one before it.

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
