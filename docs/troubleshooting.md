# Troubleshooting

When a service can't be reached, its card goes offline and shows the reason. The same reason appears in the *Needs attention* panel and in the container log.

## Read the logs

```bash
docker logs homelab-dashboard
```

At startup, the log shows the version and which services are being polled:

```
Dashboard v1.0.0 listening on http://0.0.0.0:3000
Polling 6 sources: unraid, unifi, docker, plex, sonarr, radarr
```

After that it logs one line each time a service fails, such as `[sonarr] Connection refused (192.168.1.10:8989)`. Set `DEBUG=1` to log the full stack trace instead. Remove the variable to turn it off again, because any value turns it on.

If a service is missing from the *Polling* line, one of its required settings is blank, or its section is hidden. See [Configuration](configuration.md). The line is logged again, with `Settings saved: …`, whenever someone saves the settings page.

## Messages on a card

| Message | What it means | What to try |
|---|---|---|
| Connection refused | The host is up, but nothing is listening on that port. | Check the port in the URL, and that the service is running. |
| Host unreachable | No route to that address. | Check the IP address. Make sure the dashboard's container can reach your LAN (bridge networking can, by default). |
| Host not found | The host name didn't resolve. | Use the IP address. Container names only resolve when both containers share a custom Docker network. |
| Connection timed out, or Timed out after 10000 ms | The host didn't answer within 10 seconds (20 for Bazarr). | Check firewalls and that the URL is right. Some services are slow on their first request after starting. |
| No answer within 25 s | The service took more than 25 seconds in total. | The service is overloaded or hanging. The card tries again on the next poll. |
| HTTP 401 … · check the API key or password | The service refused the credentials. | Copy the key again, without spaces. For UniFi, use a local account without two-factor authentication. |
| HTTP 403 … · check the API key or password | The credentials worked, but don't allow this request. | Give the key more access. For Authentik, the token's user needs to read users, outposts and events. |
| HTTP 404 from … | The address answered, but not with the expected API. | Check the URL points at the service itself, not at a reverse proxy path or a different app on the same port. |
| Socket not found | The Docker socket isn't mounted. | Mount `/var/run/docker.sock` read-only, or set `DOCKER_HOST`. |
| Permission denied | The container can't read the Docker socket. | Run the container as root (the default), or use a socket proxy. |
| Connection reset | The service closed the connection. | Check whether the service wants `https` rather than `http`, or the other way round. |

## Specific services

**unRAID shows *Add the unRAID address and API key in Settings…*.** It's working from `/proc` and mounted shares only. Add an API key for array, pool, disk and alert details.

**unRAID shows no storage.** Without an API key, mount `/mnt/user` to `/host/mnt/user` (and pools under `/host/mnt/`), or set `STORAGE_PATHS`.

**unRAID shows *unRAID API: …*.** The GraphQL API answered with an error. On releases before 7.2, install the *Unraid Connect* plugin. Make sure the key hasn't been deleted.

**App updates say *Mount unRAID update status to check*.** Mount `/var/lib/docker/unraid-update-status.json` to `/host/unraid-update-status.json`. The flags match what unRAID's Docker tab shows after it last checked for updates.

**App updates say *Docker not connected*.** The Docker integration is failing. See *Socket not found* and *Permission denied* above.

**UniFi says *Set UNIFI_API_KEY or UNIFI_USERNAME and UNIFI_PASSWORD*.** The UniFi address is set but there are no credentials. Add an API key or a username and password, or clear the address to hide the card.

**UniFi returns 404.** Check `UNIFI_CONTROLLER`: `unifios` for a UDM, UDR or Cloud Gateway, `classic` for a self-hosted controller. Check `UNIFI_SITE` too.

**UniFi top clients say *Since connected*.** The controller didn't return per-client history, so the list falls back to data used since each client connected.

**Deluge says *Deluge rejected the password*.** Use the Web UI password, not a daemon account.

**Deluge says *Deluge Web UI has no daemon configured*.** Add a daemon in the Web UI's *Connection Manager* first.

**qBittorrent says *qBittorrent rejected the API key*.** Check the key in **Options → Web UI → Authentication**. API keys need qBittorrent 5.2 or later: on older versions, clear the key and use a username and password instead.

**qBittorrent says *qBittorrent rejected the login*.** Check the username and password. qBittorrent also blocks an IP for a while after too many failed logins.

**Tautulli says *Tautulli rejected the API key*.** Copy the key from **Settings → Web Interface → API**, and make sure *Enable API* is ticked and saved.

**Tautulli needs attention with *Tautulli can't reach your Plex server*.** Tautulli itself has lost Plex. Check **Settings → Plex Media Server** in Tautulli. The dashboard's own Plex card is separate and may still work.

**SABnzbd says *SABnzbd rejected the API key*.** Use the API key from **Config → General → Security**, not the NZB key, which can only add downloads.

**NZBGet shows *HTTP 401 … · check the API key or password*.** Use *ControlUsername* and *ControlPassword* from **Settings → Security**, not your news server's login.

**SABnzbd or NZBGet says *didn't answer with its API*.** The address reached something else, often a reverse proxy or a different app on that port. Use the address you open the web interface on, including any URL base you've set, such as `http://192.168.1.10:8080/sabnzbd`.

**SABnzbd or NZBGet needs attention after a failed download.** The card counts downloads that failed in the last 24 hours. It clears by itself after a day, or when you delete the failed item from the client's history.

**Steam says *Steam ID not found*.** Use the 17-digit SteamID64, not your custom URL name. Recently played games only appear if your profile's game details are public.

**Spotify shows dashes.** `YOUR_SPOTIFY_URL` must point at the your_spotify **API server**, not its web client. Make sure the public token is still valid.

**Cloudflare says *Tunnel has no edge connections*.** cloudflared is running, but it isn't connected to Cloudflare. Check its own logs.

**Icons show a letter instead.** The icon couldn't be loaded from the CDN, often because there's no internet access or the icon has a different name. For HTTP checks, set the icon name explicitly.

**Running apps show 0 B/s network.** Rates are worked out between two polls, so they're 0 just after the container starts.

**HTTP check uptime is 100% after an outage.** Uptime is kept in memory and starts again when the container restarts.

## The settings page

**I've forgotten the admin password.** Stop the container, open `settings.json` in your config folder (for example `/mnt/user/appdata/homelab-dashboard/settings.json`), delete the `"admin": { … }` section, and start the container again. The next visit to the settings page asks you to choose a new password, and your other settings are kept. If you set the password with `SETTINGS_PASSWORD`, change the variable instead.

**It says *Too many wrong passwords*.** After 10 wrong passwords from one IP address, sign-in is blocked from there for 15 minutes. Restarting the container clears it.

**A setting is greyed out with a padlock.** An environment variable sets it, and environment variables win. Remove that variable from the unRAID template or `.env` (or clear its value), then restart the container.

**It warns that settings will be lost when the container is updated.** `/config` isn't mapped to a folder on the host, so settings are being saved inside the container. Add a path mapping from a folder such as `/mnt/user/appdata/homelab-dashboard` to `/config`, then save your settings again.

**It says settings can't be saved.** The container can't write to its config folder. Check the folder exists and its permissions allow the container's user (root, by default) to write to it.

**I saved a setting but the card hasn't changed.** The card updates on that service's next check, which is straight away for most services. Check the card's message, then use **Test connection** on the settings page to see what the service answers.

**A service says *Section hidden*.** It's set up, but the section it's in is switched off under **Sections**, so it isn't checked or shown. Show that section, or move the card to one that's shown.

**The layout editor is locked.** `DASHBOARD_LAYOUT` is set as an environment variable. Clear it and restart the container to arrange sections on the page.

**The log says *DASHBOARD_LAYOUT ignored*.** The JSON in that variable isn't valid, so the default layout is used. The log line says what's wrong. See [Configuration](configuration.md#sections) for the format.

**Test connection works, but the card is offline.** Make sure you selected **Save changes**. Tests use what's on the screen, but the dashboard only uses saved settings.

## The page itself

**The header says *Connection lost · retrying*.** The browser can't reach the dashboard's server. The page keeps the last data and retries every 15 seconds.

**The browser keeps asking for a password.** `DASHBOARD_PASSWORD` is set. Use `DASHBOARD_USERNAME` and that password. If the username is blank, leave it blank at the prompt.

**The page shows *Demo data*.** Demo mode is on in Settings, `DEMO` is set to true, or the server was started with `--demo`.

**Which version is running?** It's under the date in the page header. You can also open `/api/health`.

**No pill appears when there's a new release.** The dashboard checks every 6 hours, so it can take that long, or a container restart, to notice. Look in the logs for a line starting `[update check]`. *unable to get local issuer certificate* means something on your network, such as a web filter or proxy, intercepts HTTPS. The check is also off when `UPDATE_CHECK_DISABLED` is true.
