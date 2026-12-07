# Integrations

Each card reads from one service. This page covers what each card shows, when it asks for attention, and which API calls it makes, so you can give each key the least access it needs. [Configuration](configuration.md) lists the variables.

## How cards behave

- **Status.** A card is *online*, *needs attention* (a health warning, an alert, a pending request, an update) or *offline* (the service couldn't be reached, or answered with an error). The header counts the cards in each state. The *Running apps* table isn't counted.
- **Needs attention.** The button in the header lists every issue from every card, including updates from the *Running apps* table.
- **Polling.** Each service is polled on its own timer, every `REFRESH_SECONDS` (30 seconds by default) unless noted below. One slow service never holds up another.
- **Timeouts.** Each request gets 10 seconds, and each card gets 25 seconds in total. After that it's shown as offline until the next poll.
- **Icons** come from the [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) CDN. If one can't load, the card shows the service's first letter.
- **Nothing is stored on disk.** HTTP check uptime and Cloudflare request and error counts are kept in memory, so they start again when the container restarts. UniFi's charts come from UniFi, so they're unaffected.

## System

### unRAID

**Needs** `UNRAID_URL` and `UNRAID_API_KEY` for full detail. The card is always shown, even without them.

**Shows**

- Storage bars for the array and each pool. Pools made of several devices (`cache`, `cache2`) appear once.
- A *System* panel with app updates, unread alerts, CPU, memory and uptime. Bars turn amber at 80% and red at 90%.
- The server name and unRAID version in the subtitle.

**Needs attention when** the array isn't started, any disk, parity or pool device isn't healthy (missing or disabled slots are ignored), or there are unread *warning* or *alert* notifications.

**Calls** `POST /graphql` with the `x-api-key` header, as five separate queries: `array`, `info`, `metrics`, `notifications` and `vars`. They're separate so a difference between unRAID releases only blanks one part of the card. The card goes offline only if `array`, `info` and `notifications` all fail.

**Without an API key**, CPU, memory and uptime come from `/proc` (the host's figures, even inside Docker), and storage comes from the mounted shares (see `STORAGE_PATHS`). There are no disk or alert details, and the card shows a hint asking for the key.

### UniFi

**Needs** `UNIFI_URL`, plus either `UNIFI_API_KEY` or `UNIFI_USERNAME` and `UNIFI_PASSWORD`.

**Shows** live download and upload speed, WAN uptime and latency, wired and Wi-Fi client counts, the peak download speed over 24 hours, a chart of WAN traffic over 24 hours or 7 days (bar or line, with a table view), and the top 10 clients by data used.

**Needs attention when** UniFi reports the WAN or internet status as anything other than `ok`.

**Calls** (all under `/proxy/network/api/s/<site>/` on UniFi OS, or `/api/s/<site>/` with `UNIFI_CONTROLLER=classic`):

| Endpoint | How often | For |
|---|---|---|
| `stat/health` | every poll | Speeds, WAN status, client counts |
| `stat/sta` | every poll | Client names and fallback counts |
| `stat/report/hourly.site` | every 5 minutes | 7 days of hourly WAN traffic (Network 10 and earlier) |
| `stat/report/5minutes.site` | every 5 minutes | 24-hour peak (Network 10 and earlier) |
| `stat/report/hourly.user` | every 5 minutes | Top clients over 24 hours (Network 10 and earlier) |
| `self` | once | The site's ID in Network 11's statistics |
| `rest/user` | when an unknown client appears | Friendly client names |

**Network 11** moved traffic history to a new statistics engine, and the `stat/report` endpoints above now answer with no data. The card asks `/v2/api/stats/source` (under `/proxy/network` on UniFi OS) which engine the controller uses, once an hour. On Network 11 it reads history from `/v2/api/stats/recent/series` instead, every 5 minutes:

| Schema | Period | For |
|---|---|---|
| `wanBySite` | `WEEK` (hourly points) | 7 days of hourly WAN traffic |
| `wanBySite` | `DAY` (5-minute points) | 24-hour peak |
| `activityBySiteByClient` | `DAY` | Top clients over 24 hours |

Network 11 starts its statistics again from the upgrade, so older history isn't available.

If the per-client figures are empty, top clients fall back to data used since each client connected, and the card says so.

If the history fails or is empty, the chart says why instead of drawing, and the container log has the same message. Some UniFi Network versions don't let API keys read history, even though everything else works. Set a username and password as well as the key, and the card uses them for history only. On Network 11 that account needs **Full Admin** access to Network: *View Only* accounts are refused.

With a username and password it signs in at `/api/auth/login` (or `/api/login` for classic), keeps the session cookie and CSRF token, and signs in again if the session expires.

### Running apps (Docker)

**Needs** the Docker socket mounted (or `DOCKER_HOST` pointing at a socket proxy). For update flags, also mount unRAID's update status file.

**Shows** a table of running containers with CPU (as a share of the whole host), memory (excluding file cache), network receive and send rates, and an *Update available* flag. Containers are sorted by memory use. Container icons and Web UI links come from unRAID's `net.unraid.docker.icon` and `net.unraid.docker.webui` labels.

**Needs attention when** a container has an update available, according to unRAID's update checker. This only works when `/var/lib/docker/unraid-update-status.json` is mounted.

**Calls** `GET /containers/json?all=1`, and `GET /containers/<id>/stats?stream=false` for each running container. Network rates compare two polls, so they show 0 straight after a restart.

## Media

### Plex

**Shows** the number of active streams, and counts of movies, TV shows and either albums (if you have a music library) or episodes. Library counts refresh every 10 minutes. Each stream (up to four) shows the movie title or series name, then *Movie* or the season, episode and episode name (such as *S02E02 · The Devil You Woe*), with whether it's a direct play, direct stream or transcode, or paused, and who's watching. Under its progress bar are how much has been watched and how long is left, such as *89% watched* and *7 min left*. A play or pause icon shows whether it's playing; a paused stream also has a grey bar and a dimmed poster. Beside each one is the poster: the show's for an episode, the album's for a song, otherwise the movie's. See [Posters](#posters).

**Never asks for attention**, unless Tautulli's figures are on it (see below). It's either online or offline.

**With Tautulli.** When Tautulli is set up too, its figures go on the Plex card instead of a card of their own, so each stream is listed once. The card then shows streams, transcodes, bandwidth and plays today from Tautulli, then movies and TV shows. It asks for attention when Tautulli has lost its connection to Plex, or when the dashboard can't reach Tautulli. To have two separate cards again, turn off **Show on the Plex card** in Tautulli's settings, or set `TAUTULLI_MERGE=false`.

**Calls** `/status/sessions`, `/library/sections`, and `/library/sections/<key>/all` with a page size of 0 to count items. The token goes in the `X-Plex-Token` header.

### Tautulli

With Plex set up too, these figures appear on the Plex card instead, unless you turn that off. See [Plex](#plex).

**Shows** how many streams are playing and how many of them are transcoding, the total streaming bandwidth, and how many plays Tautulli has recorded today. Each stream (up to four) is shown as on the Plex card, with its poster, how much has been watched and how long is left. Tautulli gets the poster from Plex for the dashboard. The subtitle shows Tautulli's version.

**Needs attention when** Tautulli has lost its connection to your Plex server.

**Calls** `/api/v2` with the API key and these commands: `get_activity`, `server_status`, `get_history` (one row, from today) and `get_tautulli_info`. Only `get_activity` has to work: if the others fail, the card still shows the streams.

*Today* means today where the dashboard runs, so set `TZ` on the container to match your own time zone.

### Jellyfin

**Shows** the number of active streams (sessions active in the last 16 minutes that are playing something), and counts of movies, series and episodes. Each stream (up to four) gets a progress bar and a poster, the same as on the Plex card.

**Calls** `/Sessions?activeWithinSeconds=960` and `/Items/Counts`.


### Posters

The posters on the Plex, Jellyfin and Tautulli cards come through the dashboard, from `api/art`, not straight from your media server. That keeps your Plex token and API keys on the server, and works even when the browser can't reach the media server itself. The dashboard asks for a small copy (120 × 180 pixels) and keeps it for 6 hours, and the browser keeps it for a day. It only fetches artwork in each server's own format from services you've set up, so it can't be used to fetch anything else. If a poster can't be fetched, an empty frame shows in its place, and the dashboard tries again after 5 minutes. To turn posters off, use **Show posters** under **Settings → General**, or set `SHOW_POSTERS=false`.
### Sonarr

**Shows** the number of series, monitored episodes wanted, and queued downloads. When all's well, the note shows the next episode due to air in the coming week.

**Needs attention when** Sonarr's health check reports a warning or error, or a queued download is stuck (warning, error or failed). The note shows the first problem, such as the import error.

**Calls** `/api/v3/series`, `/api/v3/wanted/missing`, `/api/v3/queue`, `/api/v3/health` and `/api/v3/calendar`.

You can add up to three Sonarrs, such as one for anime, each with its own card. See [More than one Sonarr or Radarr](configuration.md#more-than-one-sonarr-or-radarr).

### Radarr

**Shows** the number of movies, monitored movies that are available but missing, and queued downloads.

**Needs attention when** the same as Sonarr.

**Calls** `/api/v3/movie`, `/api/v3/queue` and `/api/v3/health`.

As with Sonarr, you can add up to three Radarrs, such as one for 4K.

### Prowlarr

**Shows** the number of indexers, how many are enabled, and how many are failing (temporarily disabled by Prowlarr after errors).

**Needs attention when** Prowlarr's health check reports a problem, or any indexer is failing. The note names the failing indexers.

**Calls** `/api/v1/indexer`, `/api/v1/indexerstatus` and `/api/v1/health`.

### Seerr, Overseerr and Jellyseerr

**Shows** pending, processing and available request counts.

**Needs attention when** requests are waiting for approval.

**Calls** `/api/v1/request/count`.

### Bazarr

**Shows** episodes and movies missing subtitles, the number of throttled providers, and Bazarr's version in the subtitle.

**Needs attention when** Bazarr's health check reports a problem or any provider is throttled.

**Calls** `/api/badges`, `/api/system/health` and `/api/system/status`, with the key in the `X-API-KEY` header.

**When Bazarr is busy.** Bazarr's API waits while some of its own jobs run, such as a Sonarr or Radarr sync or a disk scan. So Bazarr gets 20 seconds to answer instead of 10. If it's still busy, the card keeps showing the last figures it got, with a note saying how old they are, for up to 15 minutes before it shows as offline.

### Maintainerr

Polled every 2 minutes.

**Shows** active rules, active collections and items queued for removal. The note shows the next scheduled removal and which collection it's in.

**Needs attention when** Maintainerr reports an update available.

**Calls** `/api/rules`, `/api/collections` and `/api/app/status`.

## Downloads

### Deluge

**Shows** download and upload speed, the number of torrents downloading and seeding, and a progress bar for the active download that's furthest along.

**Calls** Deluge's Web UI JSON-RPC endpoint (`/json`): `web.update_ui` every poll, `auth.login` when the session has expired, and `web.connected`, `web.get_hosts` and `web.connect` when the Web UI isn't connected to a daemon. It connects the Web UI to the first daemon in its list if it isn't connected already.

### qBittorrent

**Shows** the same as Deluge.

**Calls** `/api/v2/transfer/info` and `/api/v2/torrents/info`. With an API key (qBittorrent 5.2 or later), the key goes in the `Authorization: Bearer` and `X-API-Key` headers and there's no login. Otherwise it signs in with `/api/v2/auth/login` (unless the username is blank), and signs in again if the session expires.

### SABnzbd

**Shows** the download speed, how much is left to download, the number of items in the queue, the downloads that failed in the last 24 hours, and a progress bar for the item downloading now. The subtitle shows the version, and the status says *Paused* while the queue is paused.

**Needs attention** when a download has failed in the last 24 hours. The note names the most recent one.

**Calls** `/api?mode=queue` and `/api?mode=history` (the 30 most recent items) with the API key. If the history call fails, the card still shows the queue.

### NZBGet

**Shows** and **needs attention** the same as SABnzbd.

**Calls** NZBGet's JSON-RPC endpoint (`/jsonrpc`) with basic auth: `status`, `listgroups`, `history` and `version` every poll.

## Personal

### Spotify (through your_spotify)

Polled every 2 minutes. The dashboard doesn't talk to Spotify itself: it reads a self-hosted [your_spotify](https://github.com/Yooooomi/your_spotify) server, which keeps your listening history.

**Shows** songs played, hours listened and different artists over the last 30 days, plus the last three tracks with album art.

**Calls** `/spotify/gethistory`, `/spotify/songs_per`, `/spotify/time_per` and `/spotify/different_artists_per`, with the public token as a `token` query parameter. Each figure is fetched separately, and the card only goes offline if all four calls fail.

### Steam

Polled every minute.

**Shows** your avatar, name and online status (or the game you're playing), and your top four games over the last two weeks with play time.

**Calls** Steam's public Web API: `ISteamUser/GetPlayerSummaries/v2` and `IPlayerService/GetRecentlyPlayedGames/v1`. It's the only card whose data comes from outside your network, and the only integration that checks TLS certificates.

## Network and security

### Authentik

**Shows** active users (excluding service accounts), outposts, failed logins in the last 24 hours (from the latest 100 failed-login events), and Authentik's version in the subtitle.

**Needs attention when** Authentik reports a newer version available.

**Calls** `/api/v3/core/users/`, `/api/v3/outposts/instances/`, `/api/v3/events/events/?action=login_failed` and `/api/v3/admin/version/`, with a bearer token. If the token can't read events or the version, those parts show a dash and the rest of the card still works.

### Cloudflare Tunnel

**Shows** the number of edge connections, requests per minute (between the last two polls), errors since the dashboard started (up to 24 hours), and cloudflared's version.

**Offline when** the tunnel has no edge connections, even though cloudflared answered.

**Reads** cloudflared's Prometheus metrics: `cloudflared_tunnel_ha_connections`, `cloudflared_tunnel_total_requests`, `cloudflared_tunnel_request_errors` and `build_info`.

### HTTP checks

One card per entry in `HTTP_CHECKS`.

**Shows** response time, HTTP status code and uptime since the container started (up to the last 24 hours).

**Up when** the service answers with a status below 400, or with 401 or 403, since those mean it's running and wants a login. Each check has 8 seconds to answer. Redirects aren't followed, so a 301 or 302 counts as up.
