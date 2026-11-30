# Development

The dashboard is plain Node.js (20 or later) with ES modules, and the page is plain HTML, CSS and JavaScript. There are no npm dependencies and no build step. Keep it that way: it's what makes the image small and the code easy to follow.

## Run it locally

```bash
npm run demo                          # sample data, loads .env if there is one
node --env-file=.env server/index.js  # live data from the services in .env
```

Open `http://localhost:3000`. Restart the server after changing server code. Changes to `public/` only need a page reload.

To build and run the image:

```bash
docker build -t homelab-dashboard .
docker run --rm -p 3000:3000 -e DEMO=true homelab-dashboard
```

## How it fits together

```
server/index.js        HTTP server: /api/health, /api/state, /settings and the static files
server/config.js       Builds one config object from environment variables and saved settings
server/store.js        Reads and writes <CONFIG_DIR>/settings.json
server/settings-schema.js  Every setting the settings page shows, grouped as on the page
server/settings-api.js /api/settings/*: admin password, sessions, saving and testing
server/layout.js       Sections and the cards in them: the default, checking and arranging
server/poller.js       The list of sources, one timer each, and the snapshot
server/collectors/     One file per area, one collect…() function per service
server/http.js         Small HTTP client (self-signed TLS, unix sockets, cookies)
server/util.js         The card shape and formatting helpers
server/version.js      The version from package.json and the build's commit
server/demo.js         Sample data in the same shape as a live snapshot
public/                The dashboard (index.html, app.js) and settings page (settings.html,
                       settings.js, settings.css), sharing styles.css
unraid/                unRAID container template
scripts/release.js     Cuts a release (see releasing.md)
```

1. At startup, `config.js` builds the config. For each setting it uses the environment variable if it has a value, otherwise the value saved in `settings.json`, otherwise the default. A service is enabled when all its required settings have values.
2. `poller.js` builds the list of enabled sources, leaves out any in a hidden section (see `layout.js`), and starts a timer for each. Each run calls the source's collector with a 25-second limit and keeps the result in memory.
3. When a collector throws, the poller replaces its result with an offline card that carries the error message. Collectors don't need to catch their own failures.
4. `GET /api/state` builds a snapshot from the latest results, so it never waits on a service.
5. `public/app.js` fetches `/api/state` every 15 seconds and redraws the page from it.
6. When the settings page saves, `settings-api.js` validates the changes against `settings-schema.js`, writes `settings.json`, rebuilds the config in place (`reloadConfig()`), clears any cached sessions for the services that changed (`resetState()`), and calls `start()` again. Timers from before the restart see that a newer generation has started and stop.

## Add an integration

As an example, here's a card for a made-up service called *Foo* with a URL and an API key.

**1. Read its settings** in `server/config.js`:

```js
foo: svc('FOO', ['URL', 'API_KEY']),
```

`svc()` reads `FOO_URL` and `FOO_API_KEY`, enables the service when both have values, trims trailing slashes from the URL and supports `FOO_LINK`. Values are available as `cfg.url`, `cfg.api_key` and `cfg.link`.

**2. Write a collector** in a file under `server/collectors/` (add to an existing file if it fits one):

```js
import { getJson, join } from '../http.js';
import { card, num } from '../util.js';

export async function collectFoo(cfg) {
  const get = (path) => getJson(join(cfg.url, path), { headers: { 'X-Api-Key': cfg.api_key } });
  const [items, health] = await Promise.all([
    get('/api/items'),
    get('/api/health').catch(() => null), // optional: don't fail the card over it
  ]);
  const problems = health?.problems || [];
  return card({
    id: 'foo',
    name: 'Foo',
    subtitle: 'Does things',
    icon: 'foo',
    url: cfg.link,
    status: problems.length ? 'warning' : 'online',
    stats: [{ value: num(items.length), label: 'Items' }],
    note: problems.length ? { text: problems[0], level: 'warn' } : { text: 'No issues', level: 'ok' },
    issues: problems.map((p) => `Foo: ${p}`),
  });
}
```

Good habits, which the existing collectors follow:

- Throw (or let `getJson` throw) when the service can't be reached. The poller turns that into an offline card.
- Use `.catch(() => null)` for anything optional, so one failing call doesn't blank the whole card.
- Read responses defensively (`?.` and defaults). APIs change between releases.
- Put problems in `issues` so they reach the *Needs attention* panel, and set `status: 'warning'`.
- Format numbers on the server with the helpers in `util.js`. The page shows `value` as it is.

**3. Register it** in `server/poller.js`:

```js
import { collectFoo } from './collectors/foo.js';
// …in the sources list, in the position you want the card:
source('foo', 'media', c.foo.enabled, () => collectFoo(c.foo), { name: 'Foo', subtitle: 'Does things', icon: 'foo', url: c.foo.link }),
```

The section is `media` or `network`. The last object is used for the card while it's loading or offline. Pass a number of seconds as a final argument to poll on a different interval from `REFRESH_SECONDS`.

**4. Add it to the settings page** in `server/settings-schema.js`. The group's `id` must match the source id from step 3, so **Test connection** finds it:

```js
{
  id: 'foo', section: 'media', title: 'Foo', icon: 'foo', test: true,
  fields: [
    url('FOO_URL', 'Address', '', { placeholder: 'http://192.168.1.10:1234', required: true }),
    secret('FOO_API_KEY', 'API key', 'Settings → API.', { required: true }),
    link('FOO_LINK'),
  ],
},
```

Mark the fields that turn the card on as `required`, use `secret` for anything sensitive so it's never sent back to the browser, and set `advanced: true` on rarely needed fields to tuck them under *More options*. If the collector keeps a session or cache between polls, export a reset function and add it to `RESETS` in `poller.js`, so changing the settings starts afresh.

The group also becomes a card in the layout editor. It starts in the section matching its settings section (`media`, `downloads` and `personal` all go to *Media & apps*), at the end, including for people who've already saved a layout. To put it somewhere specific in the default layout, add its id to `DEFAULT_LAYOUT` in `server/layout.js`.

**5. Add sample data** to `server/demo.js`, so the card shows up in demo mode.

**6. Document it.** Add the variables to `.env.example` (blank) and `unraid/homelab-dashboard.xml` (blank, with `Mask="true"` on secrets), then update [configuration.md](configuration.md), [integrations.md](integrations.md), the list in the main README, and the *Unreleased* section of [CHANGELOG.md](../CHANGELOG.md).

The generic card layout in `public/app.js` (`serviceCard`) handles any card with the fields above. Only cards that need a different layout, like unRAID, UniFi and Docker, have their own render functions.

## Style

- UK English in anything a person reads: *colour*, *organise*, dates as *30 November 2026*. Numbers are formatted with `en-GB`.
- Sentence case for headings and labels.
- Plain wording in messages, saying what to do next where possible (*check the API key or password*).
- Two-space indentation, single quotes and semicolons, as in the existing code.

## Before you open a pull request

There's no automated test suite yet. Check your change by hand:

1. `npm run demo` and look over the whole page, in both themes and at phone width.
2. Run it against the real service, and again with the service stopped, to see the offline card and its message.
3. Set the service up on the settings page, use **Test connection**, save, and check the card appears without a restart.
4. Add a line to the *Unreleased* section of `CHANGELOG.md`.

GitHub Actions builds the image for every pull request, so a broken Dockerfile shows up before merging.
