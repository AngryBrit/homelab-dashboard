# Installation

The dashboard is a single container. It needs Node.js 20 or later if you run it without Docker, and nothing else: there are no npm packages to install.

## Try it with sample data first

```bash
node server/index.js --demo      # or: npm run demo
# open http://localhost:3000
```

Demo mode shows every card with made-up numbers, so you can see the layout before you connect anything. In a container, set `DEMO=true` instead.

## Install on unRAID

unRAID can't build images from its web UI, so pick one of these routes.

### Option A: build on the server with Compose

This is the quickest way to get going, and it doesn't need a container registry.

1. Copy the project folder to `/mnt/user/appdata/homelab-dashboard-src/`.
2. Copy `.env.example` to `.env` and fill in the services you use. See [Configuration](configuration.md).
3. In the unRAID terminal:

   ```bash
   cd /mnt/user/appdata/homelab-dashboard-src
   docker compose up -d --build
   ```

   With the **Docker Compose Manager** plugin, you can instead add a stack that points at this folder and select *Compose up*.

To update, pull or copy the new code into the folder and run `docker compose up -d --build` again.

### Option B: use the published image and the unRAID template

1. The GitHub workflow in `.github/workflows/docker.yml` publishes the image to `ghcr.io/<owner>/<repo>`. For this repository that's `ghcr.io/angrybrit/homelab-dashboard`. If the package is private, make it public in GitHub's package settings, or add registry credentials on unRAID.
2. Copy `unraid/homelab-dashboard.xml` to `/boot/config/plugins/dockerMan/templates-user/my-homelab-dashboard.xml`. If you publish from your own fork, change `<Repository>` to your image.
3. Go to **Docker → Add Container**, choose the *homelab-dashboard* template, fill in your services and select **Apply**.

Open `http://<unraid-ip>:3000`.

To update, use unRAID's *Check for updates* on the Docker tab, then *Apply update*. That works for any tag, including pinned ones such as `1.2`.

## Choosing an image tag

| Tag | What you get | Good for |
|---|---|---|
| `latest` | The newest release. | Most people. |
| `1` | The newest 1.x release. It never jumps to 2.0, which may need config changes. | Automatic updates without breaking changes. |
| `1.2` | The newest 1.2.x release (fixes only). | Being cautious. |
| `1.2.3` | Exactly that release. | Rolling back, or keeping every server identical. |
| `edge` | The newest build of `main`, released or not. | Trying changes before they're released. |
| `sha-abc1234` | The build of one commit. | Testing a specific commit. |

The page header shows the running version under the date. Hover over it on an `edge` or `sha-` build to see the commit. [Versioning and releases](releasing.md) explains what each kind of version bump means.

## Volumes

Mount these read-only. None are required, but each one turns on more of the dashboard.

| Host path | Container path | What it's for |
|---|---|---|
| `/var/run/docker.sock` | `/var/run/docker.sock` | The *Running apps* table and the app update count. |
| `/var/lib/docker/unraid-update-status.json` | `/host/unraid-update-status.json` | *Update available* flags, read from unRAID's own update checker. |
| `/mnt/user` | `/host/mnt/user` | Array usage when you don't set `UNRAID_API_KEY`. |
| `/mnt/cache` | `/host/mnt/cache` | Cache pool usage when you don't set `UNRAID_API_KEY`. |

Without an unRAID API key, the dashboard looks for `/host/mnt/user` and `/host/mnt/cache` and shows them as *Array* and *Cache*. For other pools, set `STORAGE_PATHS` (see [Configuration](configuration.md#unraid)).

## Run it without Docker

```bash
cp .env.example .env               # then edit it
node --env-file=.env server/index.js
```

Outside a container, the CPU, memory and uptime fallbacks read the local `/proc`. On anything other than Linux they're blank unless you set `UNRAID_URL` and `UNRAID_API_KEY`.

## Keep it secure

- **The Docker socket is effectively root on the host.** Anything that can read it can control every container. If that worries you, run [docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy) with `CONTAINERS=1` and set `DOCKER_HOST=tcp://<proxy-ip>:2375`. The dashboard only reads the container list and stats.
- **Don't expose it to the internet as it is.** Put it behind Authentik, Cloudflare Access or another sign-in proxy. At the very least set `DASHBOARD_USERNAME` and `DASHBOARD_PASSWORD` to turn on HTTP basic auth.
- **Basic auth covers everything except `/api/health`**, which stays open so Docker's health check works. It returns only `ok` and the version number.
- **Secrets stay on the server.** API keys and passwords are only used by the server. The page gets the finished card data, never your keys.
- **TLS certificates aren't checked** for your own services, because homelab certificates are usually self-signed. Steam is the exception: it's a public API, so its certificate is verified.

## Behind a reverse proxy

The page uses relative paths, so it works at the root of a host name (`https://dash.example.com/`) or under a path (`https://example.com/dash/`). Under a path, the proxy must strip the prefix before passing requests on, and the address needs its trailing slash.
