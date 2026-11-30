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
2. Copy `.env.example` to `.env`. You can leave it as it is and set everything up on the settings page later, or fill in services here. See [Configuration](configuration.md).
3. In the unRAID terminal:

   ```bash
   cd /mnt/user/appdata/homelab-dashboard-src
   docker compose up -d --build
   ```

   With the **Docker Compose Manager** plugin, you can instead add a stack that points at this folder and select *Compose up*.

Settings saved on the settings page go in a `config` folder next to `docker-compose.yml`.

To update, pull or copy the new code into the folder and run `docker compose up -d --build` again. Your `config` folder and `.env` are left alone.

### Option B: use the published image and the unRAID template

1. The GitHub workflow in `.github/workflows/docker.yml` publishes the same image to two places: `angrybrit/homelab-dashboard` on Docker Hub and `ghcr.io/angrybrit/homelab-dashboard` on GitHub. Use either. The template uses Docker Hub's. To use GitHub's, change *Repository* to `ghcr.io/angrybrit/homelab-dashboard:latest` when you add the container.
2. Copy `unraid/homelab-dashboard.xml` to `/boot/config/plugins/dockerMan/templates-user/my-homelab-dashboard.xml`. From the unRAID terminal:

   ```bash
   wget -O /boot/config/plugins/dockerMan/templates-user/my-homelab-dashboard.xml \
     https://raw.githubusercontent.com/AngryBrit/homelab-dashboard/main/unraid/homelab-dashboard.xml
   ```

   If you publish from your own fork, change `<Repository>` to your image. A fork publishes to `ghcr.io/<owner>/<repo>` and, once you add a `DOCKERHUB_TOKEN` secret and change the account in the workflow, to Docker Hub.
3. Go to **Docker → Add Container** and choose the *homelab-dashboard* template. Check the *Config folder* path, which is where settings from the settings page are saved, and the *Time zone*. Then select **Apply**. Services are set up on the settings page once it's running. The template has no fields for them, but you can still add any variable from [Configuration](configuration.md) with **Add another Path, Port, Variable, Label or Device**.

Open `http://<unraid-ip>:3000`.

## First run

1. Open the dashboard and select the gear in the header, or go to `/settings`.
2. Choose an admin password. Do this straight away, because until you do, anyone who can reach the dashboard could choose it. To skip this step, set `SETTINGS_PASSWORD` before starting the container.
3. Fill in the services you use. Use **Test connection** to check each one, then select **Save changes**. Cards appear on the dashboard within a few seconds.

Any setting you've also set as an environment variable is locked on the page. See [Configuration](configuration.md#the-settings-page).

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

Map the config folder read-write so your settings survive updates. Mount the others read-only. They aren't required, but each one turns on more of the dashboard.

| Host path | Container path | What it's for |
|---|---|---|
| `/mnt/user/appdata/homelab-dashboard` | `/config` | Settings saved on the settings page. **Read-write.** Without it, settings are lost when the container is updated. |
| `/var/run/docker.sock` | `/var/run/docker.sock` | The *Running apps* table and the app update count. |
| `/var/lib/docker/unraid-update-status.json` | `/host/unraid-update-status.json` | *Update available* flags, read from unRAID's own update checker. |
| `/mnt/user` | `/host/mnt/user` | Array usage when you don't set `UNRAID_API_KEY`. |
| `/mnt/cache` | `/host/mnt/cache` | Cache pool usage when you don't set `UNRAID_API_KEY`. |

Without an unRAID API key, the dashboard looks for `/host/mnt/user` and `/host/mnt/cache` and shows them as *Array* and *Cache*. For other pools, set `STORAGE_PATHS` (see [Configuration](configuration.md#unraid)).

## Run it without Docker

```bash
cp .env.example .env               # optional: you can use the settings page instead
node --env-file=.env server/index.js
```

Settings saved on the settings page go in `config/settings.json` in the project folder. Set `CONFIG_DIR` to keep them somewhere else.

Outside a container, the CPU, memory and uptime fallbacks read the local `/proc`. On anything other than Linux they're blank unless you set `UNRAID_URL` and `UNRAID_API_KEY`.

## Keep it secure

- **The Docker socket is effectively root on the host.** Anything that can read it can control every container. If that worries you, run [docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy) with `CONTAINERS=1` and set `DOCKER_HOST=tcp://<proxy-ip>:2375`. The dashboard only reads the container list and stats.
- **Don't expose it to the internet as it is.** Put it behind Authentik, Cloudflare Access or another sign-in proxy. At the very least set `DASHBOARD_USERNAME` and `DASHBOARD_PASSWORD` to turn on HTTP basic auth.
- **Basic auth covers everything except `/api/health`**, which stays open so Docker's health check works. It returns only `ok` and the version number.
- **Choose the settings password straight after installing**, or set `SETTINGS_PASSWORD`. The settings page can change where the dashboard connects to, so it shouldn't be left unclaimed.
- **The settings page signs you out after 12 hours**, and locks out an IP address for 15 minutes after 10 wrong passwords. Its session cookie is `HttpOnly` and `SameSite=Strict`, and changes made from other sites are refused.
- **Secrets stay on the server.** API keys and passwords are only used by the server. The dashboard gets the finished card data and the settings page only learns whether each secret is set, never its value.
- **Protect the config folder.** `settings.json` holds your API keys in plain text, readable only by the user the container runs as.
- **TLS certificates aren't checked** for your own services, because homelab certificates are usually self-signed. Steam is the exception: it's a public API, so its certificate is verified.

## Behind a reverse proxy

The page uses relative paths, so it works at the root of a host name (`https://dash.example.com/`) or under a path (`https://example.com/dash/`). Under a path, the proxy must strip the prefix before passing requests on, and the address needs its trailing slash.
