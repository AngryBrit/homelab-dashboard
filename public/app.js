// Renders /api/state. No framework: each poll re-renders the sections from the snapshot.
const ICON_BASE = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/';
const POLL_MS = 15_000;

const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

const ui = {
  range: store.get('unifi-range', '24h'),
  mode: store.get('unifi-mode', 'bar'),
  state: null,
  chartPoints: [],
};

// ---------- Formatting ----------

function fmtBytes(bytes) {
  if (bytes == null || Number.isNaN(bytes)) return '—';
  const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i === 0 ? 0 : i >= 3 ? 1 : 0)} ${u[i]}`;
}
function fmtGB(bytes) {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  return `${Math.round(bytes / 1e6)} MB`;
}
const mbps = (bps) => (bps == null ? null : (bps * 8) / 1e6);
const fixed = (v, d = 1) => (v == null || Number.isNaN(v) ? '—' : Number(v).toFixed(d));
function fmtDuration(s) {
  if (s == null) return '—';
  if (s >= 86400) return `${(s / 86400).toFixed(1)} days`;
  if (s >= 3600) return `${(s / 3600).toFixed(1)} hours`;
  return `${Math.max(1, Math.round(s / 60))} min`;
}
const level = (p) => (p >= 90 ? 'bad' : p >= 80 ? 'warn' : 'good');
const time = (d) => new Date(d).toLocaleTimeString('en-GB');

// ---------- Shared pieces ----------

function iconHtml(icon, name, avatar) {
  const letter = esc((name || '?').trim().charAt(0).toUpperCase());
  const src = avatar || (icon ? (/^https?:/.test(icon) ? icon : `${ICON_BASE}${icon}.png`) : '');
  return `<span class="svc-icon">${src ? `<img src="${esc(src)}" alt="" loading="lazy" data-fallback="${letter}">` : `<span class="mono">${letter}</span>`}</span>`;
}

// Replace broken icons with a monogram.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (img.classList.contains('poster')) {
    const span = document.createElement('span');
    span.className = 'poster'; // an empty frame, so the bars stay lined up
    img.replaceWith(span);
  } else if (img.dataset.fallback !== undefined) {
    const span = document.createElement('span');
    span.className = 'mono';
    span.textContent = img.dataset.fallback;
    img.replaceWith(span);
  } else {
    img.style.visibility = 'hidden';
  }
}, true);

const STATUS_LABEL = { online: 'Online', warning: 'Attention', offline: 'Offline', loading: 'Checking…' };
const statusPill = (status) =>
  `<span class="pill"><i class="dot dot-${esc(status)}"></i>${STATUS_LABEL[status] || esc(status)}</span>`;

function cardHead(c, right) {
  const sub = c.presence
    ? `<span class="svc-sub pill" style="margin:0"><i class="dot dot-${c.presence === 'offline' ? 'loading' : 'online'}"></i>${esc(c.statusText)}</span>`
    : `<span class="svc-sub">${esc(c.subtitle)}</span>`;
  const inner = `${iconHtml(c.icon, c.name, c.avatar)}<span style="min-width:0"><span class="svc-name">${esc(c.name)}</span>${sub}</span>`;
  const id = c.url
    ? `<a class="svc-id" href="${esc(c.url)}" target="_blank" rel="noopener">${inner}</a>`
    : `<div class="svc-id">${inner}</div>`;
  if (right === undefined) {
    right = c.badge ? `<span class="badge">${esc(c.badge)}</span>` : c.presence ? '' : statusPill(c.status);
  }
  return `<header class="card-head">${id}${right}</header>`;
}

const noteHtml = (n) => (n ? `<div class="note note-${esc(n.level || 'ok')}">${esc(n.text)}</div>` : '');

function progressHtml(p, cls = '') {
  if (!p) return '';
  const v = Math.max(0, Math.min(100, p.percent || 0));
  return `<div class="progress"><div class="progress-row"><span title="${esc(p.label)}">${esc(p.label)}</span><b>${p.meta ? esc(p.meta) : `${Math.round(v)}%`}</b></div>
    <div class="bar ${cls}"><i style="width:${v}%"></i></div></div>`;
}

function statsHtml(stats) {
  if (!stats?.length) return '';
  const cols = stats.length === 2 || stats.length === 4 ? 2 : 3;
  return `<div class="stats cols-${cols}">${stats
    // <wbr> lets the unit drop below the value on a narrow card instead of spilling out.
    .map((s) => `<div class="stat"><b>${esc(s.value)}</b>${s.unit ? `<wbr><small>${esc(s.unit)}</small>` : ''}<span title="${esc(s.label)}">${esc(s.label)}</span></div>`)
    .join('')}</div>`;
}

const PLAY_ICON = '<svg class="state-icon" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z"/></svg>';
const PAUSE_ICON = '<svg class="state-icon" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.8h2.6v8.4H2.5zM6.9 1.8h2.6v8.4H6.9z"/></svg>';

function itemsHtml(c) {
  if (!c.items?.length) return '';
  const title = c.itemsTitle ? `<p class="items-title">${esc(c.itemsTitle)}</p>` : '';
  if (c.itemsStyle === 'streams') {
    // Plex, Jellyfin and Tautulli: title, then "Movie" or "S02E02 · Name", the bar,
    // then % watched and time left. A poster sits beside each one when there's art.
    const withArt = c.items.some((i) => i.art);
    return `${title}<div class="streams">${c.items
      .map((i) => {
        const v = Math.max(0, Math.min(100, i.percent || 0));
        const poster = !withArt ? '' : i.art ? `<img class="poster" src="${esc(i.art)}" alt="" loading="lazy">` : '<span class="poster"></span>';
        // A play or pause icon before the state; paused streams also get a grey bar.
        const state = `<em class="stream-state">${i.paused ? PAUSE_ICON : PLAY_ICON}${esc(i.meta)}</em>`;
        return `<div class="stream ${withArt ? 'with-poster' : ''} ${i.paused ? 'is-paused' : ''}">${poster}<div class="stream-body">
            <div class="stream-row"><b title="${esc(i.title)}">${esc(i.title)}</b>${state}</div>
            <div class="stream-row stream-sub"><span title="${esc(i.subtitle)}">${esc(i.subtitle)}</span><span>${esc(i.user)}</span></div>
            <div class="bar"><i style="width:${v}%"></i></div>
            <div class="stream-row stream-foot"><span>${Math.round(v)}% watched</span><span>${esc(i.left)}</span></div>
          </div></div>`;
      })
      .join('')}</div>`;
  }
  if (c.itemsStyle === 'bars') {
    // Streams with artwork get a small poster beside the bar.
    const withArt = c.items.some((i) => i.art);
    return `${title}<div class="bars-list">${c.items
      .map((i) => {
        const bar = progressHtml({ label: i.title, percent: i.percent, meta: i.meta });
        if (!withArt) return bar;
        const poster = i.art ? `<img class="poster" src="${esc(i.art)}" alt="" loading="lazy">` : '<span class="poster"></span>';
        return `<div class="with-poster">${poster}${bar}</div>`;
      })
      .join('')}</div>`;
  }
  return `${title}<div class="tracks">${c.items
    .map((i) => `<div class="track">${i.image ? `<img class="art" src="${esc(i.image)}" alt="" loading="lazy">` : '<span class="art"></span>'}
      <div style="min-width:0"><b>${esc(i.title)}</b><span>${esc(i.subtitle)}</span></div><em>${esc(i.meta)}</em></div>`)
    .join('')}</div>`;
}

function serviceCard(c) {
  return `<article class="card">${cardHead(c)}${statsHtml(c.stats)}${itemsHtml(c)}${progressHtml(c.progress)}${noteHtml(c.note)}</article>`;
}

// ---------- unRAID ----------

function sysRow({ title, sub, value, chip, cls = '' }) {
  const right = chip !== undefined
    ? `<span class="chip ${chip ? '' : 'zero'}">${esc(chip)}</span>`
    : `<span class="v">${esc(value)}</span>`;
  return `<div class="sys-row ${cls}"><div style="min-width:0"><b>${esc(title)}</b>${sub ? `<span title="${esc(sub)}">${esc(sub)}</span>` : ''}</div>${right}</div>`;
}

function unraidCard(u, docker) {
  const [hero, ...pools] = u.storage || [];
  const heroHtml = hero
    ? `<div class="hero-num">${Math.round(hero.percent)}<small>%</small></div>
       <div class="storage-line">${esc(hero.label)} · ${fmtBytes(hero.used)} of ${fmtBytes(hero.total)} used</div>
       <div class="bar thick ${level(hero.percent)}"><i style="width:${hero.percent}%"></i></div>`
    : '<p class="muted">No storage data. Add the unRAID API key or mount /mnt/user.</p>';
  const poolsHtml = pools
    .map((p) => `<div class="pool"><div class="pool-row"><span>${esc(p.label)}</span><b>${Math.round(p.percent)}% · ${fmtBytes(p.used)} of ${fmtBytes(p.total)}</b></div>
      <div class="bar ${level(p.percent)}"><i style="width:${p.percent}%"></i></div></div>`)
    .join('');

  const updates = docker?.updates || [];
  let updRow;
  if (!docker || docker.status === 'offline') updRow = { title: 'App updates', sub: 'Docker not connected', chip: '–' };
  else if (!docker.updateStatusKnown) updRow = { title: 'App updates', sub: 'Mount unRAID update status to check', chip: '–' };
  else updRow = { title: 'App updates', sub: updates.length ? updates.join(', ') : 'All apps up to date', chip: updates.length, cls: updates.length ? 'warn' : '' };

  const cpu = u.cpu?.percent;
  const mem = u.memory;
  const rows = [
    sysRow({ title: 'Alerts', sub: u.alerts?.latest || 'No unread alerts', chip: u.alerts?.count ?? 0, cls: u.alerts?.count ? 'warn' : '' }),
    sysRow(updRow),
    sysRow({ title: 'CPU', sub: u.cpu?.model, value: cpu == null ? '—' : `${Math.round(cpu)}%`, cls: cpu >= 90 ? 'bad' : cpu >= 80 ? 'warn' : '' }),
    sysRow({ title: 'Memory', sub: mem ? `${fmtBytes(mem.used)} of ${fmtBytes(mem.total)} used` : '', value: mem ? `${Math.round(mem.percent)}%` : '—', cls: mem?.percent >= 90 ? 'bad' : mem?.percent >= 80 ? 'warn' : '' }),
    sysRow({ title: 'Uptime', sub: 'Since last reboot', value: fmtDuration(u.uptimeSeconds) }),
  ].join('');

  return `<article class="card">${cardHead(u)}${heroHtml}${poolsHtml}
    <h3 class="sys-title">System</h3><div class="sys-rows">${rows}</div>
    ${u.hint ? `<p class="hint">${esc(u.hint)}</p>` : ''}</article>`;
}

// ---------- UniFi ----------

const ICON_LINE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8"/></svg>';
const ICON_BAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 20V10M12 20V4M18 20v-7"/></svg>';

function unifiCard(n) {
  const points = n.history?.[ui.range] || [];
  ui.chartPoints = points;
  ui.chartNote = n.historyNote || '';
  const maxClient = Math.max(1, ...(n.topClients || []).map((c) => c.bytes));
  const tools = `<div class="unifi-tools">
      <div class="seg" role="group" aria-label="Chart type">
        <button type="button" data-mode="line" aria-pressed="${ui.mode === 'line'}" aria-label="Line chart">${ICON_LINE}</button>
        <button type="button" data-mode="bar" aria-pressed="${ui.mode === 'bar'}" aria-label="Bar chart">${ICON_BAR}</button>
      </div>
      <div class="legend"><span><i style="background:var(--series-down)"></i>↓ Download</span><span><i style="background:var(--series-up)"></i>↑ Upload</span></div>
      <div class="seg" role="group" aria-label="Time range">
        <button type="button" data-range="24h" aria-pressed="${ui.range === '24h'}">24 hours</button>
        <button type="button" data-range="7d" aria-pressed="${ui.range === '7d'}">7 days</button>
      </div></div>`;

  const tiles = `<div class="tiles">
      <div class="tile"><span>Now · every 30 s</span><b><span class="down">↓ ${fixed(n.now?.down)}</span> <span class="up">↑ ${fixed(n.now?.up)}</span> <small>Mbps</small></b></div>
      <div class="tile"><span>Peak (5-min avg)</span><b>${fixed(n.peak, 0)} <small>Mbps</small></b></div>
      <div class="tile"><span>WAN</span><b><i class="dot dot-${n.wan?.up ? 'online' : 'offline'}"></i> ${n.wan?.up ? 'Up' : 'Down'}${n.wan?.uptimeSeconds ? ` · ${fmtDuration(Number(n.wan.uptimeSeconds))}` : ''}</b></div>
      <div class="tile"><span>Clients</span><b>${n.clients?.total ?? '—'} <small class="tile-sub">${n.clients?.wired ?? 0} wired · ${n.clients?.wifi ?? 0} Wi-Fi</small></b></div>
    </div>`;

  const rowsTable = points
    .map((p) => `<tr><td>${esc(pointLabel(p.t))}</td><td>${fixed(p.down)}</td><td>${fixed(p.up)}</td></tr>`)
    .join('');

  const clients = (n.topClients || [])
    .map((c) => `<div class="client"><div class="client-row"><span>${esc(c.name)}</span><b>${fmtGB(c.bytes)}</b></div>
      <div class="bar"><i style="width:${(c.bytes / maxClient) * 100}%"></i></div></div>`)
    .join('');

  return `<article class="card">${cardHead(n, tools)}${tiles}
    <div class="unifi-body">
      <div class="chart-wrap">
        <div class="chart-label">Mbps, hourly averages</div>
        <div id="unifi-chart"></div>
        <details class="chart-table"><summary>Show as table</summary><div class="scroll"><table>
          <thead><tr><th>Hour</th><th>↓ Download (Mbps)</th><th>↑ Upload (Mbps)</th></tr></thead><tbody>${rowsTable}</tbody></table></div></details>
      </div>
      <aside class="top-clients"><div class="top-clients-head"><h3>Top clients</h3><span>${esc(n.topWindow || 'Last 24 hours')}</span></div>${clients || '<p>No client data yet</p>'}</aside>
    </div>${noteHtml(n.note)}</article>`;
}

function pointLabel(t) {
  return new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function niceMax(v) {
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * exp;
}

function topRoundedBar(x, y, w, h) {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function drawChart() {
  const el = $('#unifi-chart');
  if (!el) return;
  const points = ui.chartPoints;
  const W = Math.max(280, el.clientWidth);
  const H = 300;
  const m = { l: 36, r: 8, t: 10, b: 24 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  if (!points.length) {
    el.innerHTML = `<div class="chart-empty">${esc(ui.chartNote || 'No history yet')}</div>`;
    return;
  }
  const max = niceMax(Math.max(1, ...points.flatMap((p) => [p.down, p.up])));
  const y = (v) => m.t + ph - (v / max) * ph;
  const step = pw / points.length;
  const parts = [];

  // Grid + y labels
  parts.push('<g class="grid">');
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i;
    const yy = y(v);
    if (i > 0) parts.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}"/>`);
    parts.push(`<text x="${m.l - 6}" y="${yy + 4}" text-anchor="end">${max < 10 ? v.toFixed(1) : Math.round(v)}</text>`);
  }
  parts.push('</g>');

  // X labels: hours for 24 h, days for 7 days, spaced so they never collide
  const MIN_GAP = 48;
  const hourEvery = [3, 6, 12].find((k) => k * step >= MIN_GAP) || 12;
  const dayEvery = 24 * step >= MIN_GAP ? 1 : 2;
  points.forEach((p, i) => {
    const d = new Date(p.t);
    const cx = m.l + i * step + step / 2;
    let label = '';
    if (ui.range === '24h' && d.getHours() % hourEvery === 0) label = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    if (ui.range === '7d' && d.getHours() === 0 && d.getDate() % dayEvery === 0) label = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });
    if (label) parts.push(`<text x="${cx}" y="${H - 6}" text-anchor="middle">${label}</text>`);
  });

  if (ui.mode === 'bar') {
    const inner = Math.max(1, step * 0.72);
    const gap = inner >= 8 ? 2 : inner >= 4 ? 1 : 0;
    const bw = Math.max(0.5, (inner - gap) / 2);
    const down = [];
    const up = [];
    points.forEach((p, i) => {
      const x0 = m.l + i * step + (step - inner) / 2;
      down.push(topRoundedBar(x0, y(p.down), bw, y(0) - y(p.down)));
      up.push(topRoundedBar(x0 + bw + gap, y(p.up), bw, y(0) - y(p.up)));
    });
    parts.push(`<path d="${down.join('')}" fill="var(--series-down)"/><path d="${up.join('')}" fill="var(--series-up)"/>`);
  } else {
    const line = (key) => points.map((p, i) => `${i ? 'L' : 'M'}${(m.l + i * step + step / 2).toFixed(1)},${y(p[key]).toFixed(1)}`).join('');
    const first = m.l + step / 2;
    const last = m.l + (points.length - 1) * step + step / 2;
    parts.push(`<path d="${line('down')}L${last},${y(0)}L${first},${y(0)}Z" fill="var(--series-down)" opacity="0.15"/>`);
    parts.push(`<path d="${line('down')}" fill="none" stroke="var(--series-down)" stroke-width="2" stroke-linejoin="round"/>`);
    parts.push(`<path d="${line('up')}" fill="none" stroke="var(--series-up)" stroke-width="2" stroke-linejoin="round"/>`);
  }

  parts.push(`<line class="baseline" x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}"/>`);
  parts.push(`<line class="crosshair" id="crosshair" x1="0" x2="0" y1="${m.t}" y2="${y(0)}" visibility="hidden"/>`);
  parts.push('<g id="markers" visibility="hidden"><circle r="4" fill="var(--series-down)" stroke="var(--surface)" stroke-width="2"/><circle r="4" fill="var(--series-up)" stroke="var(--surface)" stroke-width="2"/></g>');
  points.forEach((_, i) => parts.push(`<rect class="hit" data-i="${i}" x="${m.l + i * step}" y="${m.t}" width="${step + 0.5}" height="${ph}"/>`));

  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="WAN download and upload, Mbps">${parts.join('')}</svg>`;
  el.dataset.geom = JSON.stringify({ l: m.l, step, t: m.t, ph, max });
}

function chartHover(e) {
  const hit = e.target.closest?.('.hit');
  const tip = $('#tooltip');
  const el = $('#unifi-chart');
  if (!hit || !el) return hideTip();
  const i = Number(hit.dataset.i);
  const p = ui.chartPoints[i];
  if (!p) return hideTip();
  const g = JSON.parse(el.dataset.geom);
  const cx = g.l + i * g.step + g.step / 2;
  const yv = (v) => g.t + g.ph - (v / g.max) * g.ph;
  if (ui.mode === 'line') {
    const ch = $('#crosshair');
    ch.setAttribute('x1', cx); ch.setAttribute('x2', cx); ch.setAttribute('visibility', 'visible');
    const [c1, c2] = $('#markers').children;
    c1.setAttribute('cx', cx); c1.setAttribute('cy', yv(p.down));
    c2.setAttribute('cx', cx); c2.setAttribute('cy', yv(p.up));
    $('#markers').setAttribute('visibility', 'visible');
  }
  tip.innerHTML = `<b>${esc(pointLabel(p.t))}</b>
    <div class="row"><i style="background:var(--series-down)"></i>↓ Download ${fixed(p.down)} Mbps</div>
    <div class="row"><i style="background:var(--series-up)"></i>↑ Upload ${fixed(p.up)} Mbps</div>`;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = e.clientX + 14;
  if (x + r.width > window.innerWidth - 8) x = e.clientX - r.width - 14;
  tip.style.left = `${Math.max(8, x)}px`;
  tip.style.top = `${Math.max(8, e.clientY - r.height - 12)}px`;
}

function hideTip() {
  $('#tooltip').hidden = true;
  $('#crosshair')?.setAttribute('visibility', 'hidden');
  $('#markers')?.setAttribute('visibility', 'hidden');
}

// ---------- Running apps ----------

const APPS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>';

function dockerCard(d, s) {
  if (!d) return '';
  const hostName = s.system?.unraid?.subtitle?.split(' · ')[1] || 'unRAID';
  const head = (summary) => `<div class="apps-head"><div class="svc-id"><span class="svc-icon">${APPS_ICON}</span>
      <span><span class="svc-name">Running apps</span><span class="svc-sub">${esc(hostName)} · refreshes every ${s.refreshSeconds} s</span></span></div>${summary}</div>`;

  if (d.status === 'loading') return `<article class="card">${head('')}<div class="empty-state">Loading…</div></article>`;
  if (d.status === 'offline') {
    return `<article class="card">${head('')}<div class="empty-state">Can't reach Docker: ${esc(d.error)}.<br>
      Mount <code>/var/run/docker.sock</code> into this container (read-only) to see your running apps.</div></article>`;
  }

  const list = d.containers || [];
  const maxCpu = Math.max(0.1, ...list.map((c) => c.cpu || 0));
  const maxMem = Math.max(1, ...list.map((c) => c.mem || 0));
  const summary = `<div class="apps-summary">
      <span><i class="dot dot-online"></i>${d.running} running</span>
      ${d.updateStatusKnown ? `<span><i class="dot dot-${d.updates.length ? 'warning' : 'online'}"></i>${d.updates.length} update${d.updates.length === 1 ? '' : 's'} available</span>` : ''}
      <span>CPU ${fixed(d.totals.cpu)}% · RAM ${fmtBytes(d.totals.mem)}</span></div>`;

  const rows = list
    .map((c) => {
      const running = c.state === 'running';
      const stateText = running ? 'Running' : c.state === 'exited' ? 'Stopped' : c.state.charAt(0).toUpperCase() + c.state.slice(1);
      const version = c.update === true ? '<span class="tag">Update available</span>' : c.update === false ? '<span class="ok-text">Up to date</span>' : '<span class="ok-text">—</span>';
      const net = c.rx == null ? '<span class="net">—</span>' : `<span class="net">↓ <b>${fixed(mbps(c.rx))}</b> ↑ <b>${fixed(mbps(c.tx))}</b> Mbps</span>`;
      return `<tr>
        <td><span class="app-name">${c.icon ? `<img src="${esc(c.icon)}" alt="" loading="lazy">` : ''}${esc(c.name)}</span></td>
        <td><span class="state"><i class="dot dot-${running ? 'online' : 'offline'}"></i>${esc(stateText)}</span></td>
        <td><div class="meter"><div class="bar"><i style="width:${((c.cpu || 0) / maxCpu) * 100}%"></i></div><b>${c.cpu == null ? '—' : `${fixed(c.cpu)}%`}</b></div></td>
        <td><div class="meter"><div class="bar alt"><i style="width:${((c.mem || 0) / maxMem) * 100}%"></i></div><b>${c.mem == null ? '—' : fmtBytes(c.mem)}</b></div></td>
        <td>${net}</td>
        <td>${version}</td></tr>`;
    })
    .join('');

  return `<article class="card">${head(summary)}<div class="table-scroll"><table class="apps">
    <thead><tr><th>App</th><th>Status</th><th>CPU (of host)</th><th>Memory</th><th>Network</th><th>Version</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6">No running containers</td></tr>'}</tbody></table></div></article>`;
}

// ---------- Page ----------

function renderHeader(s) {
  document.title = s.title;
  $('#title').textContent = s.title;
  $('#demo-flag').hidden = !s.demo;
  const ver = $('#version');
  ver.hidden = !s.version;
  ver.title = s.revision ? `Built from commit ${s.revision}` : '';
  // A newer release on GitHub turns into a yellow pill linking to its notes.
  ver.innerHTML = !s.version ? '' : `v${esc(s.version)}${s.update
    ? ` <a class="tag version-update" href="${esc(s.update.url)}" target="_blank" rel="noopener" title="See what’s new in v${esc(s.update.version)}">v${esc(s.update.version)} available</a>`
    : ''}`;
  $('#n-online').textContent = s.summary.online;
  $('#n-warning').textContent = s.summary.warning;
  $('#n-offline').textContent = s.summary.offline;
  const n = s.attention.length;
  $('#attention-count').textContent = n;
  $('#attention-btn').dataset.empty = String(n === 0);
  $('#attention-panel').innerHTML = n
    ? s.attention.map((a) => `<div class="attention-item"><i class="dot dot-${esc(a.status === 'offline' ? 'offline' : 'warning')}"></i><b>${esc(a.name)}</b><p>${esc(a.text)}</p></div>`).join('')
    : '<div class="attention-empty">Everything looks good.</div>';
  $('#live-dot').className = 'dot dot-online';
  $('#updated').textContent = s.updatedAt ? `Updated ${time(s.updatedAt)}` : 'Waiting for first update…';
}

// Cards go wherever the layout puts them. The unRAID and UniFi cards share a
// row when they're next to each other, in either order; the chart and the apps
// table otherwise take a full row.
function sectionCards(cards, s) {
  const out = [];
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    const next = cards[i + 1];
    const pair = [c, next].map((x) => x?.kind).join();
    if ((pair === 'system,unifi' || pair === 'unifi,system') && [c, next].every((x) => x.storage || x.history)) {
      const [unraid, unifi] = c.kind === 'system' ? [c, next] : [next, c];
      out.push(`<div class="span-all system-row ${c.kind === 'unifi' ? 'unifi-first' : ''}">${c.kind === 'unifi' ? unifiCard(unifi) + unraidCard(unraid, s.docker) : unraidCard(unraid, s.docker) + unifiCard(unifi)}</div>`);
      i++;
    } else if (c.kind === 'system') out.push(c.storage ? unraidCard(c, s.docker) : serviceCard(c));
    else if (c.kind === 'unifi') out.push(c.history ? `<div class="span-all">${unifiCard(c)}</div>` : serviceCard(c));
    else if (c.kind === 'docker') out.push(`<div class="span-all">${dockerCard(c, s)}</div>`);
    else out.push(serviceCard(c));
  }
  return out.join('');
}

function render(s) {
  ui.state = s;
  const tableOpen = $('.chart-table')?.open;
  renderHeader(s);

  $('#sections').innerHTML = s.sections.length
    ? s.sections
      .map((sec) => `<section class="dash-section">
        ${sec.title ? `<h2 class="section-title">${esc(sec.title)}</h2>` : ''}
        <div class="grid-cards ${s.cardsPerRow ? `per-row-${s.cardsPerRow}` : ''}">${sectionCards(sec.cards, s)}</div></section>`)
      .join('')
    : '<article class="card empty-state">There’s nothing to show. Show a section or set up a service in <a href="settings#g-layout">Settings</a>.</article>';

  if (tableOpen && $('.chart-table')) $('.chart-table').open = true;
  drawChart();
}

async function poll() {
  try {
    const res = await fetch('api/state', { cache: 'no-store' });
    if (!res.ok) throw new Error(res.statusText);
    render(await res.json());
  } catch {
    $('#live-dot').className = 'dot dot-offline';
    $('#updated').textContent = 'Connection lost · retrying';
  }
}

// ---------- Events ----------

document.addEventListener('click', (e) => {
  const mode = e.target.closest('[data-mode]');
  const range = e.target.closest('[data-range]');
  if (mode || range) {
    if (mode) { ui.mode = mode.dataset.mode; store.set('unifi-mode', ui.mode); }
    if (range) { ui.range = range.dataset.range; store.set('unifi-range', ui.range); }
    if (ui.state) render(ui.state);
    return;
  }
  const btn = e.target.closest('#attention-btn');
  const panel = $('#attention-panel');
  if (btn) {
    panel.hidden = !panel.hidden;
    btn.setAttribute('aria-expanded', String(!panel.hidden));
  } else if (!e.target.closest('#attention-panel')) {
    panel.hidden = true;
    $('#attention-btn').setAttribute('aria-expanded', 'false');
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { $('#attention-panel').hidden = true; hideTip(); }
});

document.addEventListener('mousemove', (e) => {
  if (e.target.closest?.('#unifi-chart')) chartHover(e);
  else if (!$('#tooltip').hidden) hideTip();
});

$('#theme-toggle').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  store.set('theme', next);
});

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(drawChart, 120);
});

function tick() {
  const now = new Date();
  $('#clock').textContent = now.toLocaleTimeString('en-GB');
  $('#date').textContent = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

tick();
setInterval(tick, 1000);
poll();
setInterval(poll, POLL_MS);
