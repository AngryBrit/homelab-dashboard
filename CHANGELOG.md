# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [semantic versioning](https://semver.org/). [docs/releasing.md](docs/releasing.md) explains what counts as a major, minor or patch change.

Add new entries under **Unreleased** as you go. `npm run release` moves them under a version heading when you cut a release.

## [Unreleased]

## [1.8.1] - 2026-12-07

### Changed

- Paused streams on the Plex, Jellyfin and Tautulli cards are easy to spot: they have a pause icon, a grey progress bar and a dimmed poster, while playing ones have a play icon. Stream items in `/api/state` have a new `paused` field.
- Posters beside streams are a touch bigger and line up with the text, from the top of the title to the *% watched* line. Before, they sat a little high.

## [1.8.0] - 2026-12-07

### Changed

- Streams on the Plex, Jellyfin and Tautulli cards are easier to read. Each one shows the movie title or series name, then *Movie* or the season, episode and episode name, such as *S02E02 · The Devil You Woe*. The play state and who's watching are on the right. Under the progress bar are how much has been watched and how long is left, such as *89% watched* and *7 min left*.
- In `/api/state`, those cards' `itemsStyle` is now `streams`, and their items have separate `title`, `subtitle`, `user` and `left` fields instead of one combined `title`.

## [1.7.0] - 2026-12-07

### Changed

- With Plex and Tautulli both set up, there's now one Plex card instead of two that both listed the same streams. It shows streams, transcodes, bandwidth and plays today from Tautulli, then movies and TV shows, and lists each stream once. If the dashboard can't reach Tautulli, the Plex card still shows, with a note saying why. To have two separate cards again, turn off **Show on the Plex card** in Tautulli's settings, or set `TAUTULLI_MERGE=false`.
- On narrow cards, a figure's unit (such as *Mbps*) now drops below the number instead of spilling out of its box, and a label that's cut short shows in full when you hover over it.

## [1.6.0] - 2026-12-07

### Added

- Posters on the Plex, Jellyfin and Tautulli cards, beside each stream's progress bar: the show's for an episode, the album's for a song, otherwise the movie's. They come through the dashboard, so your tokens and API keys stay on the server, and they're cached so the media server isn't asked again on every refresh. To turn them off, use **Show posters** under **Settings → General**, or set `SHOW_POSTERS=false`.

## [1.5.0] - 2026-12-01

### Added

- The dashboard tells you when there's a new release. Under the date, a yellow pill such as *v1.5.0 available* links to its release notes. It asks GitHub's API for the latest release every 6 hours and sends nothing about your setup. To turn it off, use **Settings → General → More options**, or set `UPDATE_CHECK_DISABLED=true`.

## [1.4.2] - 2026-12-01

### Changed

- Undid the v1.4.1 changes to the *Needs attention* counter and button. They count the same things as in v1.4.0 again: the counter counts services needing attention, and the button counts problems, listing each one separately.

## [1.4.1] - 2026-11-30

### Fixed

- The *Needs attention* counter in the header said 0 when the only thing flagged was an app update, even though the *Needs attention* button showed it. App updates now count towards it.
- The *Needs attention* button counted problems while the counters count services, so a service with two problems added 2 to the button but 1 to the counter. The button now counts services (and the running apps table), matching *Needs attention* plus *Offline*. Its list shows each one once, with all its problems underneath.

## [1.4.0] - 2026-11-30

### Added

- You can add a second and third Sonarr and Radarr, for example one for anime or 4K. Each gets its own card. Use **Add another Sonarr** or **Add another Radarr** on the settings page, or the `SONARR_2_…`, `SONARR_3_…`, `RADARR_2_…` and `RADARR_3_…` variables.
- A card name for Sonarr and Radarr (`SONARR_NAME`, `RADARR_NAME`), so you can tell them apart.
- A *Cards per row* setting under **Settings → General**: 2, 3 or 4, or as many as fit (the default). You can also set it with `CARDS_PER_ROW`.

### Changed

- Cards now widen to fill their row. Before, a last row with fewer cards left a gap at the end.

## [1.3.2] - 2026-11-30

### Fixed

- The UniFi chart, 24-hour peak and top clients were empty on UniFi Network 11, which moved traffic history to a new statistics engine. The card now reads Network 11's statistics, and still uses the older reports on Network 10 and earlier. If the history is refused, the chart explains how to fix it: on Network 11, an account used for history needs Full Admin access to Network.

## [1.3.1] - 2026-11-30

### Changed

- The Plex and Jellyfin cards show each stream (up to four) as a progress bar with the title, who's watching, and whether it's a direct play, direct stream, transcode or paused, the same as the Tautulli card. Before, long titles wrapped over several lines.

### Fixed

- The UniFi chart said *No history yet* even when UniFi had refused to send its history, for example because some UniFi versions don't let API keys read traffic reports. The chart now says what went wrong. If you set a username and password as well as the API key, the card uses them for the history, the 24-hour peak and the top clients.
- On the UniFi card, the client total ran straight into the wired count, so *16 4 wired* was easy to misread. There's now a divider between them.
- On the Tautulli card, long titles pushed *Direct play* or *Transcode* outside the card, and the first stream sat right against the figures above it. Long titles are now shortened to fit, with the full title shown when you hover over it.
- The Bazarr card went offline with *Timed out after 10000 ms* while Bazarr was busy with one of its own jobs. Bazarr now gets 20 seconds to answer, and if it's still busy the card keeps its last figures, with a note saying how old they are, for up to 15 minutes.

## [1.3.0] - 2026-11-30

### Added

- qBittorrent can use an API key (qBittorrent 5.2 or later) instead of a username and password. Add it on the settings page or with `QBIT_API_KEY`.

## [1.2.1] - 2026-11-30

### Changed

- The unRAID template is much shorter. It only has the port, the config folder, the Docker socket, the update status file, the time zone and (under *Show more settings*) the passwords, because every service is set up on the settings page. It now uses the Docker Hub image. Existing containers aren't affected, and you can still add any variable by hand.

## [1.2.0] - 2026-11-30

### Added

- A Tautulli card, showing streams, transcodes, bandwidth and today's plays, with a progress bar for each stream. It asks for attention if Tautulli loses its connection to Plex.

## [1.1.1] - 2026-11-30

### Added

- Images are also published to Docker Hub as [`angrybrit/homelab-dashboard`](https://hub.docker.com/r/angrybrit/homelab-dashboard), with the same tags as on GitHub.

## [1.1.0] - 2026-11-30

### Added

- A settings page at `/settings`, reached from the gear in the dashboard's header. You can set up every service there, including API keys and passwords, and changes apply as soon as you save, with no restart.
- **Test connection** for each service, which tries your changes before you save them.
- An admin password for the settings page. You choose it on first visit, or set it with the new `SETTINGS_PASSWORD` variable.
- A layout editor under **Settings → Sections**. Add, rename, reorder, hide and delete sections, and move any card between them, including unRAID, UniFi and the running apps table. Drag cards, or use the arrows and each card's section list. Services in a hidden section aren't checked, and their settings are kept. The layout can also be set as JSON with `DASHBOARD_LAYOUT`.
- SABnzbd and NZBGet cards, showing download speed, what's left, the queue, the current download and downloads that failed in the last 24 hours.
- A *Config folder* mapping (`/config`) in the unRAID template and Compose file, where saved settings are kept.

### Changed

- Environment variables still work, and win over the settings page: a setting with a variable is locked on the page. Blank variables no longer count, so they fall back to the saved setting or the default.
- `.env.example` and the unRAID template now leave every setting blank, so the settings page can manage them all. **Existing unRAID containers keep their old values**, which lock those settings on the page. To manage *Title*, *Refresh seconds*, *Demo mode*, *unRAID card name*, *Hide containers*, *UniFi site*, *UniFi controller* or *Seerr card name* from the page, clear those fields in the container's template.
- In `/api/state`, `sections` now lists every card in the order of your layout, including the unRAID, UniFi and running apps cards, which have a `kind`. A section's `title` can be empty. `system` and `docker` still carry the same data as before.
- *Hide containers* now defaults to `homelab-dashboard`, so the dashboard hides its own container without needing the setting.

### Fixed

- The *Demo data* label showed on the live dashboard too.
- A request for a malformed address, such as `/%`, could stop the server.

## [1.0.0] - 2026-11-30

The first versioned release.

### Added

- A single-page dashboard with a header summary (services online, needing attention and offline), a *Needs attention* panel, a light and dark theme, and a live clock.
- unRAID card: array and pool usage, disk health, array state, unread alerts, CPU, memory, uptime and app updates. It uses unRAID's GraphQL API, and falls back to `/proc` and mounted shares when there's no API key.
- UniFi card: live WAN throughput, 24-hour and 7-day WAN history as a bar or line chart, peak speed, client counts and top clients. It works with UniFi OS gateways and self-hosted Network applications.
- Running apps table from the Docker socket, with CPU, memory, network rates and *Update available* flags taken from unRAID's update checker.
- Cards for Plex, Jellyfin, Sonarr, Radarr, Prowlarr, Seerr (also Overseerr and Jellyseerr), Bazarr, Maintainerr, Deluge, qBittorrent, Spotify (through your_spotify), Steam, Authentik and Cloudflare Tunnel.
- HTTP up/down checks with latency, status code and uptime.
- Demo mode with sample data (`DEMO=true` or `--demo`).
- Optional HTTP basic auth (`DASHBOARD_USERNAME`, `DASHBOARD_PASSWORD`).
- Docker image, Compose file and unRAID container template.
- The version shows under the date in the page header, and in `/api/health` and `/api/state`. Images built by CI also report the commit they were built from.
- Image tags for each release (`1.0.0`, `1.0`, `1`, `latest`) plus `edge` for the newest build of `main`.
- `npm run release` to bump the version, update this changelog and tag the release.
- Full documentation in [docs/](docs/README.md).

[Unreleased]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.8.1...HEAD
[1.8.1]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.4.2...v1.5.0
[1.4.2]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.4.1...v1.4.2
[1.4.1]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.3.2...v1.4.0
[1.3.2]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.3.1...v1.3.2
[1.3.1]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.2.1...v1.3.0
[1.2.1]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.1.1...v1.2.0
[1.1.1]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/AngryBrit/homelab-dashboard/releases/tag/v1.0.0
