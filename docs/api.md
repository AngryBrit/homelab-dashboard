# HTTP API

The server answers on port 3000 (or `PORT`). It has two API endpoints and serves the page's static files from `public/`. Responses aren't cached (`Cache-Control: no-store`).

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
    { "id": "media", "title": "Media & apps", "cards": [ /* cards */ ] },
    { "id": "network", "title": "Network & security", "cards": [ /* cards */ ] }
  ],
  "docker": { /* running apps, or null */ }
}
```

Sections with no cards are left out. A card that hasn't been polled yet has `"status": "loading"` and isn't counted in `summary`.

### Cards

Most cards share one shape. Every field except `id` and `name` is optional.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | The service, such as `sonarr`, or `check-0` for the first HTTP check. |
| `name`, `subtitle` | string | Shown at the top of the card. |
| `icon` | string | A [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) name, or a full image URL. |
| `url` | string | Where the card links to. |
| `status` | `online`, `warning`, `offline` or `loading` | |
| `statusText` | string | Replaces the default status label. |
| `badge` | string | A small label shown instead of the status, such as *Last 30 days*. |
| `stats` | `[{ value, unit, label }]` | The row of figures. `value` is already formatted as text. |
| `note` | `{ text, level }` | A line under the figures. `level` is `ok`, `warn`, `error` or `idle`. |
| `progress` | `{ label, percent }` | A progress bar. |
| `items`, `itemsTitle`, `itemsStyle` | list, string, `tracks` or `bars` | A short list, such as recent tracks or games. Each item has `title` and optionally `subtitle`, `meta`, `image` and `percent`. |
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

## Stability

The page in `public/` is the main user of `/api/state`, but you can read it from other tools too. Under the [version policy](releasing.md#version-policy), removing or renaming a field is a breaking change and needs a major version. New fields can appear in any release.

## Other responses

| Status | When |
|---|---|
| 401 | Basic auth is on and the credentials are missing or wrong. |
| 403 | The path tries to leave the `public/` folder. |
| 404 | No such file. |
| 405 | A method other than `GET` or `HEAD` for a static file. |
