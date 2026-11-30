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
server/index.js        HTTP server: /api/health, /api/state and the static files
server/config.js       Reads every environment variable into one config object
server/poller.js       The list of sources, one timer each, and the snapshot
server/collectors/     One file per area, one collect…() function per service
server/http.js         Small HTTP client (self-signed TLS, unix sockets, cookies)
server/util.js         The card shape and formatting helpers
server/version.js      The version from package.json and the build's commit
server/demo.js         Sample data in the same shape as a live snapshot
public/                The page: index.html, styles.css, app.js
unraid/                unRAID container template
scripts/release.js     Cuts a release (see releasing.md)
```

1. At startup, `config.js` reads the environment. A service is enabled when all its required variables have values.
2. `poller.js` builds the list of enabled sources and starts a timer for each. Each run calls the source's collector with a 25-second limit and keeps the result in memory.
3. When a collector throws, the poller replaces its result with an offline card that carries the error message. Collectors don't need to catch their own failures.
4. `GET /api/state` builds a snapshot from the latest results, so it never waits on a service.
5. `public/app.js` fetches `/api/state` every 15 seconds and redraws the page from it.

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

**4. Add sample data** to `server/demo.js`, so the card shows up in demo mode.

**5. Document it.** Add the variables to `.env.example` and `unraid/homelab-dashboard.xml` (mask secrets with `Mask="true"`), then update [configuration.md](configuration.md), [integrations.md](integrations.md), the list in the main README, and the *Unreleased* section of [CHANGELOG.md](../CHANGELOG.md).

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
3. Add a line to the *Unreleased* section of `CHANGELOG.md`.

GitHub Actions builds the image for every pull request, so a broken Dockerfile shows up before merging.
