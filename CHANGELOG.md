# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [semantic versioning](https://semver.org/). [docs/releasing.md](docs/releasing.md) explains what counts as a major, minor or patch change.

Add new entries under **Unreleased** as you go. `npm run release` moves them under a version heading when you cut a release.

## [Unreleased]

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

[Unreleased]: https://github.com/AngryBrit/homelab-dashboard/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/AngryBrit/homelab-dashboard/releases/tag/v1.0.0
