// Every setting the settings page can change. Keys are the environment variable
// names, so a value saved in the UI and a value from the environment mean the
// same thing. Settings that need a restart (PORT, TZ) or that protect the
// dashboard itself (DASHBOARD_USERNAME/PASSWORD) stay environment-only.
//
// Field types: text, url, secret, number, bool, select, list (comma-separated),
// pairs (Label=/path, comma-separated) and checks (Name|URL|icon; …).

const url = (key, label, help, extra = {}) => ({ key, label, type: 'url', help, placeholder: 'http://192.168.1.10:1234', ...extra });
const secret = (key, label, help, extra = {}) => ({ key, label, type: 'secret', help, ...extra });
const link = (key) => ({ key, label: 'Card link', type: 'url', help: 'Where the card links to, if not the address above.', advanced: true });

export const SECTIONS = [
  { id: 'dashboard', title: 'Dashboard' },
  { id: 'system', title: 'System' },
  { id: 'media', title: 'Media' },
  { id: 'downloads', title: 'Downloads' },
  { id: 'personal', title: 'Personal' },
  { id: 'network', title: 'Network and security' },
];

export const GROUPS = [
  {
    id: 'general', section: 'dashboard', title: 'General', icon: '',
    fields: [
      { key: 'DASHBOARD_TITLE', label: 'Title', type: 'text', placeholder: 'HomeLab', help: 'The heading and browser tab title.' },
      { key: 'REFRESH_SECONDS', label: 'Check services every', type: 'number', unit: 'seconds', min: 10, max: 3600, placeholder: '30', help: 'Spotify, Steam and Maintainerr use their own intervals.' },
      { key: 'CARDS_PER_ROW', label: 'Cards per row', type: 'select', options: [['auto', 'As many as fit'], ['2', '2'], ['3', '3'], ['4', '4']], help: 'Cards widen to fill the row, including a last row with fewer cards. Narrow screens show fewer per row.' },
      { key: 'SHOW_POSTERS', label: 'Show posters', type: 'bool', default: 'true', help: 'A poster beside each stream on the Plex, Jellyfin and Tautulli cards.' },
      { key: 'DEMO', label: 'Demo mode', type: 'bool', help: 'Show sample data instead of your services.' },
      { key: 'UPDATE_CHECK_DISABLED', label: 'Don’t check for dashboard updates', type: 'bool', help: 'The dashboard asks GitHub for its latest release every 6 hours and shows a yellow pill under the date when there’s a newer one. Nothing about your setup is sent.', advanced: true },
    ],
  },
  {
    id: 'layout', section: 'dashboard', title: 'Sections', icon: '',
    help: 'Arrange the dashboard into sections. Drag cards between sections, or use the arrows and each card’s section list. Services in a hidden section aren’t checked and don’t count towards the totals in the header, but their settings are kept.',
    fields: [{ key: 'DASHBOARD_LAYOUT', label: 'Sections', type: 'layout' }],
  },

  {
    id: 'unraid', section: 'system', title: 'unRAID', icon: 'unraid', test: true, always: true,
    help: 'Works without an address or API key: it then shows CPU, memory, uptime and any mounted shares.',
    fields: [
      url('UNRAID_URL', 'Address', 'The unRAID web UI.', { placeholder: 'http://192.168.1.10' }),
      secret('UNRAID_API_KEY', 'API key', 'Settings → Management Access → API Keys (unRAID 7.2+). A read-only key is enough.'),
      { key: 'UNRAID_NAME', label: 'Card name', type: 'text', placeholder: 'unRAID' },
      { key: 'STORAGE_PATHS', label: 'Storage without an API key', type: 'pairs', pairLabels: ['Label', 'Path in the container'], help: 'Shares mounted into the container. Leave empty to use /host/mnt/user and /host/mnt/cache if they’re mounted.', advanced: true },
      link('UNRAID_LINK'),
    ],
  },
  {
    id: 'docker', section: 'system', title: 'Running apps', icon: 'docker', test: true,
    help: 'Reads the Docker socket mounted into the container.',
    fields: [
      { key: 'DOCKER_HIDE', label: 'Hide containers', type: 'list', placeholder: 'homelab-dashboard', help: 'Container names, separated by commas. When blank, the dashboard hides its own container.' },
      { key: 'DOCKER_SHOW_STOPPED', label: 'Show stopped containers', type: 'bool' },
      { key: 'DOCKER_HOST', label: 'Docker address', type: 'dockerhost', placeholder: 'unix:///var/run/docker.sock', help: 'Use tcp://<host>:2375 for a docker-socket-proxy.', advanced: true },
      { key: 'DOCKER_DISABLED', label: 'Turn off the running apps table', type: 'bool', advanced: true },
    ],
  },
  {
    id: 'unifi', section: 'system', title: 'UniFi', icon: 'unifi', test: true,
    help: 'Use an API key, or a local admin account without two-factor authentication.',
    fields: [
      url('UNIFI_URL', 'Address', 'Your gateway or controller.', { placeholder: 'https://192.168.1.1', required: true }),
      secret('UNIFI_API_KEY', 'API key', 'Network → Settings → Control Plane → Integrations.'),
      { key: 'UNIFI_USERNAME', label: 'Username', type: 'text', help: 'Instead of an API key, or as well as one if the traffic chart says UniFi didn’t let the key read it.' },
      secret('UNIFI_PASSWORD', 'Password'),
      { key: 'UNIFI_CONTROLLER', label: 'Controller type', type: 'select', options: [['unifios', 'UniFi OS (UDM, UDR, Cloud Gateway)'], ['classic', 'Self-hosted Network application']] },
      { key: 'UNIFI_SITE', label: 'Site', type: 'text', placeholder: 'default', help: 'The site’s short name from the controller’s URLs.', advanced: true },
      { key: 'UNIFI_NAME', label: 'Card subtitle', type: 'text', help: 'Defaults to the gateway’s name.', advanced: true },
      link('UNIFI_LINK'),
    ],
  },

  {
    id: 'plex', section: 'media', title: 'Plex', icon: 'plex', test: true,
    fields: [
      url('PLEX_URL', 'Address', '', { placeholder: 'http://192.168.1.10:32400', required: true }),
      secret('PLEX_TOKEN', 'Token', 'See support.plex.tv/articles/204059436.', { required: true }),
      link('PLEX_LINK'),
    ],
  },
  {
    id: 'tautulli', section: 'media', title: 'Tautulli', icon: 'tautulli', test: true,
    fields: [
      url('TAUTULLI_URL', 'Address', '', { placeholder: 'http://192.168.1.10:8181', required: true }),
      secret('TAUTULLI_API_KEY', 'API key', 'Settings → Web Interface → API. Tick Enable API first.', { required: true }),
      { key: 'TAUTULLI_MERGE', label: 'Show on the Plex card', type: 'bool', default: 'true', help: 'Adds Tautulli’s figures to the Plex card and lists streams once, instead of a separate Tautulli card. Needs Plex set up too.' },
      link('TAUTULLI_LINK'),
    ],
  },
  {
    id: 'jellyfin', section: 'media', title: 'Jellyfin', icon: 'jellyfin', test: true,
    fields: [
      url('JELLYFIN_URL', 'Address', '', { placeholder: 'http://192.168.1.10:8096', required: true }),
      secret('JELLYFIN_API_KEY', 'API key', 'Dashboard → API keys.', { required: true }),
      link('JELLYFIN_LINK'),
    ],
  },
  // Sonarr and Radarr can have up to three instances each, such as one for
  // anime or 4K. The extra ones (sonarr-2, SONARR_2_URL, …) only appear on the
  // settings page once you add them.
  ...[
    ['sonarr', 'Sonarr', 'SONARR', 8989, 'Sonarr Anime'],
    ['radarr', 'Radarr', 'RADARR', 7878, 'Radarr 4K'],
    ['prowlarr', 'Prowlarr', 'PROWLARR', 9696],
  ].flatMap(([id, title, prefix, port, example]) =>
    (example ? [1, 2, 3] : [1]).map((n) => {
      const gid = n === 1 ? id : `${id}-${n}`;
      const p = n === 1 ? prefix : `${prefix}_${n}`;
      return {
        id: gid, section: 'media', title: n === 1 ? title : `${title} ${n}`, icon: id, test: true,
        ...(n > 1 && { extraOf: id }),
        fields: [
          url(`${p}_URL`, 'Address', '', { placeholder: `http://192.168.1.10:${port}`, required: true }),
          secret(`${p}_API_KEY`, 'API key', 'Settings → General.', { required: true }),
          ...(example ? [{ key: `${p}_NAME`, label: 'Card name', type: 'text', placeholder: n === 1 ? title : example, help: n === 1 ? '' : `Tells this ${title} apart from the others.` }] : []),
          link(`${p}_LINK`),
        ],
      };
    })),
  {
    id: 'seerr', section: 'media', title: 'Seerr', icon: 'jellyseerr', test: true,
    help: 'Also works with Overseerr and Jellyseerr.',
    fields: [
      url('SEERR_URL', 'Address', '', { placeholder: 'http://192.168.1.10:5055', required: true }),
      secret('SEERR_API_KEY', 'API key', 'Settings → General.', { required: true }),
      { key: 'SEERR_NAME', label: 'Card name', type: 'text', placeholder: 'Seerr', help: 'Include “Overseerr” to use its icon.' },
      link('SEERR_LINK'),
    ],
  },
  {
    id: 'bazarr', section: 'media', title: 'Bazarr', icon: 'bazarr', test: true,
    fields: [
      url('BAZARR_URL', 'Address', '', { placeholder: 'http://192.168.1.10:6767', required: true }),
      secret('BAZARR_API_KEY', 'API key', 'Settings → General → Security.', { required: true }),
      link('BAZARR_LINK'),
    ],
  },
  {
    id: 'maintainerr', section: 'media', title: 'Maintainerr', icon: 'maintainerr', test: true,
    fields: [
      url('MAINTAINERR_URL', 'Address', '', { placeholder: 'http://192.168.1.10:6246', required: true }),
      secret('MAINTAINERR_API_KEY', 'API key', 'Only if your instance needs one.'),
      link('MAINTAINERR_LINK'),
    ],
  },

  {
    id: 'deluge', section: 'downloads', title: 'Deluge', icon: 'deluge', test: true,
    fields: [
      url('DELUGE_URL', 'Web UI address', '', { placeholder: 'http://192.168.1.10:8112', required: true }),
      secret('DELUGE_PASSWORD', 'Web UI password', '', { required: true }),
      link('DELUGE_LINK'),
    ],
  },
  {
    id: 'qbittorrent', section: 'downloads', title: 'qBittorrent', icon: 'qbittorrent', test: true,
    fields: [
      url('QBIT_URL', 'Web UI address', '', { placeholder: 'http://192.168.1.10:8080', required: true }),
      secret('QBIT_API_KEY', 'API key', 'qBittorrent 5.2 or later: Options → Web UI → Authentication. Use this, or a username and password.'),
      { key: 'QBIT_USERNAME', label: 'Username', type: 'text', help: 'Instead of an API key. Leave both blank if this dashboard’s IP is on qBittorrent’s bypass list.' },
      secret('QBIT_PASSWORD', 'Password'),
      link('QBIT_LINK'),
    ],
  },
  {
    id: 'sabnzbd', section: 'downloads', title: 'SABnzbd', icon: 'sabnzbd', test: true,
    fields: [
      url('SABNZBD_URL', 'Address', '', { placeholder: 'http://192.168.1.10:8080', required: true }),
      secret('SABNZBD_API_KEY', 'API key', 'Config → General → Security. The full API key, not the NZB key.', { required: true }),
      link('SABNZBD_LINK'),
    ],
  },
  {
    id: 'nzbget', section: 'downloads', title: 'NZBGet', icon: 'nzbget', test: true,
    fields: [
      url('NZBGET_URL', 'Address', '', { placeholder: 'http://192.168.1.10:6789', required: true }),
      { key: 'NZBGET_USERNAME', label: 'Username', type: 'text', placeholder: 'nzbget', help: 'Settings → Security → ControlUsername. A restricted user works too.' },
      secret('NZBGET_PASSWORD', 'Password', 'Settings → Security → ControlPassword.'),
      link('NZBGET_LINK'),
    ],
  },

  {
    id: 'spotify', section: 'personal', title: 'Spotify', icon: 'spotify', test: true,
    help: 'Needs a self-hosted your_spotify server.',
    fields: [
      url('YOUR_SPOTIFY_URL', 'your_spotify API address', 'The API server, not the web client.', { required: true }),
      secret('YOUR_SPOTIFY_TOKEN', 'Public token', 'your_spotify → Settings → Public token.', { required: true }),
      { key: 'YOUR_SPOTIFY_LINK', label: 'Card link', type: 'url', help: 'Your your_spotify web client, if you want the card to link to it.' },
    ],
  },
  {
    id: 'steam', section: 'personal', title: 'Steam', icon: 'steam', test: true,
    help: 'Your profile’s game details must be public.',
    fields: [
      secret('STEAM_API_KEY', 'API key', 'steamcommunity.com/dev/apikey', { required: true }),
      { key: 'STEAM_ID', label: 'SteamID64', type: 'text', required: true, pattern: '^\\d{17}$', patternMessage: 'A SteamID64 is 17 digits.', placeholder: '7656119…' },
      { key: 'STEAM_LINK', label: 'Card link', type: 'url', help: 'Defaults to your Steam profile.', advanced: true },
    ],
  },

  {
    id: 'authentik', section: 'network', title: 'Authentik', icon: 'authentik', test: true,
    fields: [
      url('AUTHENTIK_URL', 'Address', '', { placeholder: 'https://auth.example.com', required: true }),
      secret('AUTHENTIK_TOKEN', 'API token', 'Admin interface → Directory → Tokens.', { required: true }),
      link('AUTHENTIK_LINK'),
    ],
  },
  {
    id: 'cloudflared', section: 'network', title: 'Cloudflare Tunnel', icon: 'cloudflare', test: true,
    help: 'Run cloudflared with TUNNEL_METRICS=0.0.0.0:2000 and publish port 2000 on your LAN.',
    fields: [
      url('CLOUDFLARED_METRICS_URL', 'Metrics address', '', { placeholder: 'http://192.168.1.10:2000/metrics', required: true }),
      { key: 'CLOUDFLARED_LINK', label: 'Card link', type: 'url', placeholder: 'https://one.dash.cloudflare.com/', advanced: true },
    ],
  },
  {
    id: 'checks', section: 'network', title: 'HTTP checks', icon: '', test: true,
    help: 'Simple up/down checks. Icon names come from dashboardicons.com.',
    fields: [{ key: 'HTTP_CHECKS', label: 'Checks', type: 'checks', required: true }],
  },
];

export const FIELDS = new Map(GROUPS.flatMap((g) => g.fields.map((f) => [f.key, { ...f, group: g.id }])));
