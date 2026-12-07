# HTTP API

The server answers on port 3000 (or `PORT`). It serves the dashboard's data, the settings page's API, and the pages' static files from `public/`. Responses aren't cached (`Cache-Control: no-store`).

## `GET /api/health`

Used by the Docker health check. It's always open, even when basic auth is on.

```json
{ "ok": true, "version": "1.0.0", "revision": "abc1234" }
```

`revision` is the commit the image was built from. It only appears in images built by CI.

## `GET /api/state`

Everything the page shows, in one response. It needs basic auth when `DASHBOARD_PASSWORD` is set. The server answers straight away from the latest results it holds, so calling this doesn't make it contact your services.

```jsonc
{
  "title": "HomeLab",              // DASHBOARD_TITLE
  "version": "1.0.0",
  "revision": "abc1234",           // only in images built by CI
  "demo": false,
  "refreshSeconds": 30,
  "update": null,                  // { "version": "1.5.0", "url": "…" } when a newer release is out
  "cardsPerRow": null,             // CARDS_PER_ROW: 2, 3 or 4, or null for as many as fit
  "generatedAt": "2026-11-30T10:15:00.000Z",
  "updatedAt": "2026-11-30T10:14:52.000Z",  // newest result from any service, or null
  "summary": { "online": 12, "warning": 2, "offline": 1 },
  "attention": [
    { "id": "sonarr", "name": "Sonarr", "status": "warning", "text": "Download client is unavailable" }
  ],
  "system": {
    "unraid": { /* system card, see below */ },
    "unifi": { /* UniFi card, see below; absent when UniFi isn't configured */ }
  },
  "sections": [
    { "id": "system", "title": "", "cards": [ /* the unRAID and UniFi cards */ ] },
    { "id": "media", "title": "Media & apps", "cards": [ /* cards */ ] },
    { "id": "network", "title": "Network & security", "cards": [ /* cards */ ] },
    { "id": "apps", "title": "", "cards": [ /* the running apps card */ ] }
  ],
  "docker": { /* running apps, or null */ }
}
```

`sections` follows the layout from the settings page: the shown sections in order, each with its cards in order. Every kind of card can be in any section, so check each card's `kind` (`system` for unRAID, `unifi`, `docker`, or none for a service card). An empty `title` means the section has no heading. Hidden sections, and sections with no cards set up, are left out.

`system` and `docker` hold the same unRAID, UniFi and running apps data by id, wherever those cards are in the layout. `system` only includes cards that are shown. `docker` can be present when the running apps card isn't shown, because the unRAID card uses it to count app updates. Draw the table from `sections`, not from `docker`. A card that hasn't been polled yet has `"status": "loading"` and isn't counted in `summary`.

### Cards

Most cards share one shape. Every field except `id` and `name` is optional.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | The service, such as `sonarr`, `sonarr-2` for a second Sonarr, or `check-0` for the first HTTP check. |
| `name`, `subtitle` | string | Shown at the top of the card. |
| `icon` | string | A [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) name, or a full image URL. |
| `url` | string | Where the card links to. |
| `status` | `online`, `warning`, `offline` or `loading` | |
| `statusText` | string | Replaces the default status label. |
| `badge` | string | A small label shown instead of the status, such as *Last 30 days*. |
| `stats` | `[{ value, unit, label }]` | The row of figures. `value` is already formatted as text. |
| `note` | `{ text, level }` | A line under the figures. `level` is `ok`, `warn`, `error` or `idle`. |
| `progress` | `{ label, percent }` | A progress bar. |
| `items`, `itemsTitle`, `itemsStyle` | list, string, `tracks`, `bars` or `streams` | A short list, such as recent tracks or games. Each item has `title` and optionally `subtitle`, `meta`, `image` and `percent`. `streams` items (Plex, Jellyfin and Tautulli) also have `user`, `paused` (true or false), `left` (such as `7 min left`, or empty when the length isn't known) and `art` (a poster link, such as `api/art?s=plex&k=…`, relative to the page). For a stream, `title` is the movie or series name, `subtitle` is `Movie`, the episode (such as `S02E02 · Name`) or a song's artist, and `meta` is the play state. |
| `avatar`, `presence` | string | Steam's profile picture and `playing`, `online` or `offline`. |
| `issues` | `[string]` | Problems that feed the *Needs attention* panel. |
| `error` | string | Why the service is offline. |

### The unRAID card (`kind: "system"`)

Adds `storage` (`[{ label, used, total, percent }]`, in bytes), `cpu` (`{ percent, model }`), `memory` (`{ total, used, percent }`), `uptimeSeconds`, `alerts` (`{ count, latest }`), `arrayState`, and `hint` when there's no API key.

### The UniFi card (`kind: "unifi"`)

Adds `now` (`{ down, up }` in Mbps), `peak` (Mbps), `wan` (`{ up, uptimeSeconds, latency }`), `clients` (`{ total, wired, wifi }`), `history` (`{ "24h": [...], "7d": [...] }`, each point `{ t, down, up }` with `t` in milliseconds and speeds in Mbps), `topClients` (`[{ name, bytes }]`) and `topWindow`.

### Running apps (`docker`)

```jsonc
{
  "id": "docker",
  "kind": "docker",
  "status": "online",
  "running": 24,
  "updates": ["sonarr"],           // containers with an update available
  "updateStatusKnown": true,       // false when the update status file isn't mounted
  "totals": { "cpu": 7.5, "mem": 6442450944 },
  "containers": [
    {
      "name": "sonarr", "image": "lscr.io/linuxserver/sonarr", "state": "running",
      "statusText": "Up 3 days", "icon": "https://…", "webui": "http://[IP]:[PORT:8989]/",
      "update": true,              // true, false or null when unknown
      "cpu": 0.4,                  // % of the whole host
      "mem": 268435456,            // bytes
      "rx": 1520, "tx": 830        // bytes per second, or null
    }
  ],
  "issues": ["sonarr: update available"]
}
```

## `GET /api/art`

Posters for the streams on the Plex, Jellyfin and Tautulli cards. Use the `art` link from a card item as it is. The answer is the image, or `404` if posters are turned off or the request isn't for artwork from a service that's set up, or `502` if the media server couldn't provide it. It's behind the same basic auth as the rest of the dashboard.

## Stability

The page in `public/` is the main user of `/api/state`, but you can read it from other tools too. Under the [version policy](releasing.md#version-policy), removing or renaming a field is a breaking change and needs a major version. New fields can appear in any release.

## Settings API

These endpoints are used by the settings page. Apart from `status`, `setup` and `login`, they need the session cookie that signing in sets (`hd_settings`), and they answer `401` without it. Requests that change something must send JSON (`Content-Type: application/json`), and are refused with `403` if their `Origin` header names another site. Basic auth, when it's on, applies to these too.

Errors come back as `{ "error": "…" }`, plus `"errors": { "KEY": "…" }` when particular settings are at fault.

| Method and path | Body | What it does |
|---|---|---|
| `GET /api/settings/status` | | `{ passwordSet, passwordFromEnv, signedIn }` |
| `POST /api/settings/setup` | `{ password }` | Choose the admin password (first run only, otherwise `409`). Signs you in. |
| `POST /api/settings/login` | `{ password }` | Sign in. `401` for a wrong password, `429` after 10 wrong tries from one IP address (for 15 minutes). |
| `POST /api/settings/logout` | | Sign out. |
| `POST /api/settings/password` | `{ current, next }` | Change the admin password and sign out every other session. `409` when `SETTINGS_PASSWORD` is set. |
| `GET /api/settings` | | Every setting, grouped as on the page (see below). |
| `PUT /api/settings` | `{ values: { KEY: "value" \| null } }` | Save changes. `null` or `""` removes a saved value. Only the keys you send change. Returns the same as `GET`. The pollers restart straight away with the new settings. |
| `POST /api/settings/test` | `{ group, values }` | Try one group (such as `sonarr`) using saved settings with `values` on top, without saving. Returns `{ results: [{ name, ok, warning, message }] }`. |

`GET /api/settings` returns `{ sections, groups, storage }`. Each group has `id`, `title`, `section` and `fields`. Each field has:

| Field | Meaning |
|---|---|
| `key` | The environment variable name, such as `SONARR_URL`. |
| `type` | `text`, `url`, `secret`, `number`, `bool`, `select`, `list`, `pairs`, `checks`, `dockerhost` or `layout`. |
| `value` | The value in force. Always `""` for secrets. |
| `isSet` | For secrets only: whether one is saved. |
| `locked` | `true` when an environment variable sets it. Saving a locked key returns `400`. |
| `layout`, `defaultLayout`, `cards` | For `DASHBOARD_LAYOUT` only: the complete layout in force, the default layout, and every card that can be placed (`id`, `title`, `icon`, `home`). Save a layout by sending the whole list as a JSON string. |
| `label`, `help`, `placeholder`, `required`, `advanced`, `options`, `min`, `max` | How the page shows it. |

`storage` is `{ dir, persistent, writable }`. `persistent` is `false` when the settings are being saved inside the container rather than in a mapped folder.

## Other responses

| Status | When |
|---|---|
| 401 | Basic auth is on and the credentials are missing or wrong. |
| 400 | The path isn't valid URL encoding. |
| 403 | The path tries to leave the `public/` folder. |
| 404 | No such file. |
| 405 | A method other than `GET` or `HEAD` for a static file. |

`/settings` serves the settings page.
