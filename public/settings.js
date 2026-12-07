// Settings page. Talks to /api/settings/*; see server/settings-api.js.
// Unsaved changes are kept in `edits` ({ KEY: value | null }) and sent as one
// PUT when you save. Saved secrets never come back from the server: the page
// only knows whether each one is set.
const ICON_BASE = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const ui = {
  data: null,          // last payload from GET /api/settings
  edits: {},           // unsaved changes
  errors: {},          // KEY -> message from the server
  tests: {},           // group id -> { busy, results }
  rows: {},            // KEY -> [[…], …] for row editors
  reveal: new Set(),   // secret fields shown as plain text
  open: new Set(),     // groups with "More options" open
  added: new Set(),    // extra Sonarr/Radarr instances added but not saved yet
  saving: false,
};

// ---------- API ----------

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json.error || `${res.status} ${res.statusText}`);
    err.status = res.status;
    err.errors = json.errors || {};
    throw err;
  }
  return json;
}

// ---------- Small pieces ----------

const ICONS = {
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  remove: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true" width="16" height="16" style="fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round"><path d="M12 5v14M5 12h14"/></svg>',
  up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  grip: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></svg>',
};

function iconHtml(icon, name) {
  const letter = esc((name || '?').charAt(0).toUpperCase());
  if (!icon) return `<span class="svc-icon"><span class="mono">${letter}</span></span>`;
  return `<span class="svc-icon"><img src="${ICON_BASE}${esc(icon)}.png" alt="" loading="lazy" data-fallback="${letter}"></span>`;
}

document.addEventListener('error', (e) => {
  const img = e.target;
  if (img instanceof HTMLImageElement && img.dataset.fallback !== undefined) {
    const span = document.createElement('span');
    span.className = 'mono';
    span.textContent = img.dataset.fallback;
    img.replaceWith(span);
  }
}, true);

let toastTimer;
function toast(text, error = false) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.toggle('error', error);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

// ---------- Values ----------

const fields = () => ui.data.groups.flatMap((g) => g.fields);
const field = (key) => fields().find((f) => f.key === key);

/** What the field holds now, counting unsaved edits. */
function current(f) {
  if (f.key in ui.edits) return ui.edits[f.key] ?? '';
  return f.value;
}

/** A switch's state as 'true' or 'false', reading the same words the server accepts. */
function boolText(f, value = current(f)) {
  const v = (value || f.default || 'false').trim().toLowerCase();
  return ['1', 'true', 'yes', 'on'].includes(v) ? 'true' : 'false';
}

function hasValue(f) {
  if (f.type === 'secret') return f.key in ui.edits ? Boolean(ui.edits[f.key]) : f.isSet;
  return current(f).trim() !== '';
}

function setEdit(f, value) {
  const original = f.type === 'bool' ? boolText(f, f.value) : f.type === 'select' ? f.value || f.options[0][0] : f.value;
  if (f.type !== 'secret' && value === original) delete ui.edits[f.key];
  else if (f.type === 'secret' && value === '' && !(ui.edits[f.key] === null)) delete ui.edits[f.key];
  else ui.edits[f.key] = value;
  delete ui.errors[f.key];
  const el = $(`.field[data-key="${f.key}"]`);
  if (el) {
    el.classList.remove('has-error');
    $('.field-error', el).textContent = '';
  }
  updateChrome();
}

function groupOn(g) {
  if (g.section === 'dashboard') return null;
  if (g.always) return true;
  if (g.id === 'docker') return boolText(field('DOCKER_DISABLED')) !== 'true';
  const required = g.fields.filter((f) => f.required);
  return required.length > 0 && required.every(hasValue);
}

/** null for dashboard groups, otherwise 'on', 'hidden' (its section is switched off) or 'unset'. */
function groupState(g) {
  const on = groupOn(g);
  if (on === null) return null;
  if (!on) return 'unset';
  // Tautulli's figures go on the Plex card when both are set up and its switch is on.
  if (g.id === 'tautulli' && boolText(field('TAUTULLI_MERGE')) === 'true') {
    const plex = ui.data.groups.find((x) => x.id === 'plex');
    if (plex && groupOn(plex)) return groupState(plex) === 'hidden' ? 'hidden' : 'merged';
  }
  const section = layoutNow().find((s) => s.cards.includes(g.id));
  return section && !section.show ? 'hidden' : 'on';
}

/** A second or third Sonarr or Radarr only shows once it's added or has settings. */
function groupShown(g) {
  return !g.extraOf || ui.added.has(g.id) || g.fields.some((f) => f.locked || hasValue(f));
}

const STATE_TEXT = { on: 'On the dashboard', merged: 'On the Plex card', hidden: 'Section hidden', unset: 'Not set up' };
const stateDot = (state) => `dot ${state === 'on' || state === 'merged' ? 'dot-online' : ''}`;

// ---------- Row editors (HTTP checks, storage paths) ----------

function parseRows(f, value) {
  if (f.type === 'checks') {
    return value.split(';').map((s) => s.trim()).filter(Boolean).map((e) => {
      const [name = '', url = '', icon = ''] = e.split('|').map((s) => s.trim());
      return [name, url, icon];
    });
  }
  return value.split(',').map((s) => s.trim()).filter(Boolean).map((p) => {
    const [label, path] = p.includes('=') ? p.split('=').map((s) => s.trim()) : ['', p];
    return [label, path];
  });
}

function serialiseRows(f, rows) {
  const filled = rows.filter((r) => r.some((v) => v.trim()));
  if (f.type === 'checks') return filled.map((r) => r.map((v) => v.trim().replace(/[|;]/g, '')).join('|').replace(/\|+$/, '')).join('; ');
  return filled.map(([label, path]) => (label.trim() ? `${label.trim().replace(/[=,]/g, '')}=${path.trim()}` : path.trim())).join(',');
}

function rowsFor(f) {
  if (!ui.rows[f.key]) {
    const rows = parseRows(f, current(f));
    ui.rows[f.key] = rows.length ? rows : [f.type === 'checks' ? ['', '', ''] : ['', '']];
  }
  return ui.rows[f.key];
}

// ---------- Layout editor (sections and cards) ----------
// The layout is one setting, DASHBOARD_LAYOUT, holding JSON. The editor works on
// a copy of the complete layout and saves the whole thing as one edit.

const layoutField = () => field('DASHBOARD_LAYOUT');
const clone = (x) => JSON.parse(JSON.stringify(x));

/** The layout as it stands, counting unsaved edits. */
function layoutNow() {
  const f = layoutField();
  if (!(f.key in ui.edits)) return f.layout;
  return ui.edits[f.key] ? JSON.parse(ui.edits[f.key]) : f.defaultLayout;
}

function setLayout(layout) {
  const f = layoutField();
  const json = JSON.stringify(layout);
  if (json !== JSON.stringify(f.layout)) return setEdit(f, json);
  delete ui.edits[f.key]; // back to what's saved
  delete ui.errors[f.key];
  updateChrome();
}

const sectionName = (s, i) => s.title || `Section ${i + 1} (no heading)`;

/** Apply a change to a copy of the layout, then redraw the editor. */
function changeLayout(fn, focus) {
  const layout = clone(layoutNow());
  const result = fn(layout);
  setLayout(layout);
  rerenderGroup('layout');
  if (focus) (typeof focus === 'function' ? focus() : $(focus))?.focus();
  return result;
}

function findCard(layout, id) {
  const si = layout.findIndex((s) => s.cards.includes(id));
  return { si, ci: si < 0 ? -1 : layout[si].cards.indexOf(id) };
}

function moveCard(layout, id, toSection, index) {
  const { si, ci } = findCard(layout, id);
  if (si >= 0) layout[si].cards.splice(ci, 1);
  const target = layout.find((s) => s.id === toSection);
  target.cards.splice(index ?? target.cards.length, 0, id);
}

/** Up or down one place. At the edge of a section, it moves into the next one. */
function stepCard(layout, id, dir) {
  const { si, ci } = findCard(layout, id);
  const cards = layout[si].cards;
  let to = ci + dir;
  while (to >= 0 && to < cards.length && !cardShown(cards[to])) to += dir; // step over hidden cards
  if (to >= 0 && to < cards.length) {
    cards.splice(ci, 1);
    cards.splice(to, 0, id);
  } else if (layout[si + dir]) moveCard(layout, id, layout[si + dir].id, dir < 0 ? undefined : 0);
}

/** Cards the layout editor lists: all but extra Sonarr/Radarr instances that haven't been added. */
function cardShown(id) {
  const g = ui.data.groups.find((x) => x.id === id);
  return !g || groupShown(g);
}

function newSectionId(layout) {
  let id;
  do id = `s-${Math.random().toString(36).slice(2, 8)}`; while (layout.some((s) => s.id === id));
  return id;
}

function layoutEditor(f) {
  const layout = layoutNow();
  const off = f.locked ? 'disabled' : '';
  const flat = layout.flatMap((s) => s.cards).filter(cardShown);
  const info = (id) => f.cards.find((c) => c.id === id) || { id, title: id, icon: '' };
  const isSetUp = (id) => {
    const g = ui.data.groups.find((x) => x.id === id);
    return g ? groupOn(g) : false;
  };

  const cardRow = (s, id) => {
    const c = info(id);
    const pos = flat.indexOf(id);
    const setUp = isSetUp(id);
    return `<li class="lay-card ${setUp ? '' : 'is-unset'}" data-card="${esc(id)}" draggable="${!f.locked}">
        <span class="lay-grip" aria-hidden="true">${ICONS.grip}</span>
        ${iconHtml(c.icon, c.title)}
        <span class="lay-name">${esc(c.title)}${setUp ? '' : '<small>Not set up</small>'}</span>
        <select class="select lay-move" data-card-move="${esc(id)}" aria-label="Move ${esc(c.title)} to" ${off}>
          ${layout.map((t, j) => `<option value="${esc(t.id)}" ${t.id === s.id ? 'selected' : ''}>${esc(sectionName(t, j))}</option>`).join('')}
        </select>
        <button class="icon-btn lay-btn" type="button" data-card-step="-1" aria-label="Move ${esc(c.title)} up" ${pos === 0 || f.locked ? 'disabled' : ''}>${ICONS.up}</button>
        <button class="icon-btn lay-btn" type="button" data-card-step="1" aria-label="Move ${esc(c.title)} down" ${pos === flat.length - 1 || f.locked ? 'disabled' : ''}>${ICONS.down}</button>
      </li>`;
  };

  return `<div class="lay">
      ${layout.map((s, i) => `<div class="lay-sec ${s.show ? '' : 'is-hidden'}" data-sec="${esc(s.id)}">
          <div class="lay-head">
            <input class="input lay-title" data-sec-title value="${esc(s.title)}" placeholder="No heading" maxlength="60" spellcheck="true" aria-label="Name of section ${i + 1}" ${off}>
            <label class="switch"><input type="checkbox" role="switch" data-sec-show ${s.show ? 'checked' : ''} ${off}><span class="track"></span><span>Show</span></label>
            <div class="lay-tools">
              <button class="icon-btn lay-btn" type="button" data-sec-step="-1" aria-label="Move section ${i + 1} up" ${i === 0 || f.locked ? 'disabled' : ''}>${ICONS.up}</button>
              <button class="icon-btn lay-btn" type="button" data-sec-step="1" aria-label="Move section ${i + 1} down" ${i === layout.length - 1 || f.locked ? 'disabled' : ''}>${ICONS.down}</button>
              <button class="icon-btn lay-btn" type="button" data-sec-delete aria-label="Delete section ${i + 1}" ${layout.length === 1 || f.locked ? 'disabled' : ''}>${ICONS.trash}</button>
            </div>
          </div>
          <ul class="lay-cards" data-drop="${esc(s.id)}">
            ${s.cards.some(cardShown) ? s.cards.filter(cardShown).map((id) => cardRow(s, id)).join('') : '<li class="lay-empty">No cards yet. Drag one here, or choose this section in a card’s list.</li>'}
          </ul>
        </div>`).join('')}
      <div class="lay-foot">
        <button class="btn btn-small" type="button" data-sec-add ${layout.length >= 20 ? 'disabled' : off}>${ICONS.plus}Add a section</button>
        <button class="btn-link" type="button" data-lay-reset ${off}>Reset to the default layout</button>
      </div>
    </div>`;
}

// ---------- Rendering: fields ----------

function lockNote(f) {
  return `<p class="field-lock">${ICONS.lock}Set by the <code>${esc(f.key)}</code> environment variable</p>`;
}

function control(f) {
  const id = `f-${f.key}`;
  const common = `id="${id}" data-key="${esc(f.key)}" aria-describedby="h-${f.key} e-${f.key}" ${f.locked ? 'disabled' : ''}`;
  const value = esc(current(f));
  const ph = esc(f.placeholder);

  switch (f.type) {
    case 'layout':
      return layoutEditor(f);
    case 'bool': {
      const on = boolText(f) === 'true';
      return `<label class="switch"><input type="checkbox" role="switch" ${common} ${on ? 'checked' : ''}><span class="track"></span><span>${esc(f.label)}</span></label>`;
    }
    case 'select': {
      const v = current(f) || f.options[0][0];
      return `<select class="select" ${common}>${f.options.map(([val, label]) => `<option value="${esc(val)}" ${val === v ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
    }
    case 'number':
      return `<div class="with-unit"><input class="input" type="number" inputmode="numeric" min="${f.min ?? ''}" max="${f.max ?? ''}" ${common} value="${value}" placeholder="${ph}"><span>${esc(f.unit)}</span></div>`;
    case 'secret': {
      if (f.locked) return `<input class="input" type="password" ${common} placeholder="Set by environment variable">`;
      const removing = ui.edits[f.key] === null;
      const typed = typeof ui.edits[f.key] === 'string' ? esc(ui.edits[f.key]) : '';
      const shown = ui.reveal.has(f.key);
      const placeholder = removing ? 'Will be removed when you save' : f.isSet ? 'Saved. Type a new one to replace it.' : ph || 'Not set';
      return `<div class="secret">
          <input class="input" type="${shown ? 'text' : 'password'}" autocomplete="new-password" spellcheck="false" ${common} value="${typed}" placeholder="${esc(placeholder)}">
          <button class="btn btn-small" type="button" data-reveal="${esc(f.key)}" aria-pressed="${shown}">${shown ? 'Hide' : 'Show'}</button>
        </div>
        <div class="secret-state">${
          removing
            ? `<span class="removing">Will be removed</span><button class="btn-link" type="button" data-unclear="${esc(f.key)}">Undo</button>`
            : f.isSet
              ? `<span>Saved</span><button class="btn-link" type="button" data-clear="${esc(f.key)}">Remove</button>`
              : ''
        }</div>`;
    }
    case 'checks':
    case 'pairs': {
      const cols = f.type === 'checks' ? 3 : 2;
      const heads = f.type === 'checks' ? ['Name', 'Address', 'Icon (optional)'] : f.pairLabels || ['Label', 'Path'];
      const holders = f.type === 'checks' ? ['Home Assistant', 'http://192.168.1.10:8123', 'home-assistant'] : ['Array', '/host/mnt/user'];
      const rows = rowsFor(f);
      return `<div class="rows cols-${cols}" data-rows="${esc(f.key)}">
          <div class="rows-head">${heads.map((h) => `<span>${esc(h)}</span>`).join('')}<span></span></div>
          ${rows.map((row, r) => `<div class="row">
              ${row.map((v, c) => `<input class="input" data-row="${r}" data-col="${c}" value="${esc(v)}" placeholder="${esc(holders[c])}" aria-label="${esc(heads[c])} ${r + 1}" spellcheck="false" ${f.locked ? 'disabled' : ''}>`).join('')}
              <button class="icon-btn row-remove" type="button" data-remove-row="${r}" aria-label="Remove row ${r + 1}" ${f.locked ? 'disabled' : ''}>${ICONS.remove}</button>
            </div>`).join('')}
          ${f.locked ? '' : `<button class="btn btn-small" type="button" data-add-row>${ICONS.plus}${f.type === 'checks' ? 'Add a check' : 'Add a path'}</button>`}
        </div>`;
    }
    default: {
      const kind = f.type === 'url' || f.type === 'dockerhost' ? 'inputmode="url"' : '';
      return `<input class="input" type="text" ${kind} autocomplete="off" spellcheck="false" ${common} value="${value}" placeholder="${ph}">`;
    }
  }
}

function fieldHtml(f) {
  const wide = ['checks', 'pairs', 'layout'].includes(f.type) ? 'wide' : '';
  const error = ui.errors[f.key] || '';
  const label = f.type === 'bool' || f.type === 'layout'
    ? ''
    : ['checks', 'pairs'].includes(f.type)
      ? `<span class="label">${esc(f.label)}</span>`
      : `<label for="f-${esc(f.key)}">${esc(f.label)}${f.required ? '<span class="req">Required</span>' : ''}</label>`;
  return `<div class="field ${wide} ${error ? 'has-error' : ''}" data-key="${esc(f.key)}">
      ${label}
      ${control(f)}
      ${f.help ? `<p class="field-help" id="h-${esc(f.key)}">${esc(f.help)}</p>` : ''}
      ${f.locked ? lockNote(f) : ''}
      <p class="field-error" id="e-${esc(f.key)}" role="alert">${esc(error)}</p>
    </div>`;
}

// ---------- Rendering: groups and page ----------

function statusPill(g) {
  const state = groupState(g);
  if (state === null) return '';
  return `<span class="pill" data-pill="${g.id}"><i class="${stateDot(state)}"></i>${STATE_TEXT[state]}</span>`;
}

function testHtml(g) {
  const t = ui.tests[g.id];
  if (!t) return '<ul class="test-results"></ul>';
  if (t.busy) return '<ul class="test-results"><li class="test-result"><i class="dot dot-loading"></i>Testing…</li></ul>';
  return `<ul class="test-results">${t.results.map((r) => `<li class="test-result">
      <i class="dot ${r.ok ? (r.warning ? 'dot-warning' : 'dot-online') : 'dot-offline'}"></i>
      <span>${r.name && g.id === 'checks' ? `<b>${esc(r.name)}:</b> ` : ''}${esc(r.message)}</span></li>`).join('')}</ul>`;
}

/** "Add another Sonarr" on the first instance, "Remove Sonarr 2" on the others. */
function instanceHtml(g) {
  const extras = ui.data.groups.filter((x) => x.extraOf === g.id);
  const next = extras.find((x) => !groupShown(x));
  if (next) return `<div class="set-extra"><button class="btn btn-small" type="button" data-add-instance="${next.id}">${ICONS.plus}Add another ${esc(g.title)}</button></div>`;
  if (g.extraOf && !g.fields.some((f) => f.locked)) return `<div class="set-extra"><button class="btn-link" type="button" data-remove-instance="${g.id}">Remove ${esc(g.title)}</button></div>`;
  return '';
}

function groupHtml(g) {
  const main = g.fields.filter((f) => !f.advanced);
  const more = g.fields.filter((f) => f.advanced);
  const busy = ui.tests[g.id]?.busy;
  return `<section class="card set-group" id="g-${g.id}" data-group="${g.id}" aria-labelledby="t-${g.id}">
      <div class="set-head">
        ${g.section === 'dashboard' ? '' : iconHtml(g.icon, g.title)}
        <div><h3 id="t-${g.id}">${esc(g.title)}</h3>${statusPill(g)}</div>
      </div>
      ${g.help ? `<p class="set-help">${esc(g.help)}</p>` : ''}
      <div class="set-fields">${main.map(fieldHtml).join('')}</div>
      ${more.length ? `<details class="set-advanced" data-advanced="${g.id}" ${ui.open.has(g.id) ? 'open' : ''}>
          <summary>More options</summary>
          <div class="set-fields">${more.map(fieldHtml).join('')}</div>
        </details>` : ''}
      ${g.test ? `<div class="set-foot">
          <button class="btn" type="button" data-test="${g.id}" ${busy ? 'disabled' : ''}>Test connection</button>
          ${testHtml(g)}
        </div>` : ''}
      ${instanceHtml(g)}
    </section>`;
}

function passwordHtml(status) {
  const body = status.passwordFromEnv
    ? `<p class="set-help">The password is set by the <code>SETTINGS_PASSWORD</code> environment variable. Change it there.</p>`
    : `<form id="password-form" class="set-fields" novalidate>
        <div class="field wide"><label for="pw-current">Current password</label><input class="input" id="pw-current" type="password" autocomplete="current-password" required><p class="field-error" id="pw-current-error"></p></div>
        <div class="field"><label for="pw-next">New password</label><input class="input" id="pw-next" type="password" autocomplete="new-password" minlength="8" required><p class="field-help">At least 8 characters.</p></div>
        <div class="field"><label for="pw-confirm">New password again</label><input class="input" id="pw-confirm" type="password" autocomplete="new-password" required><p class="field-error" id="pw-next-error"></p></div>
        <div class="field wide"><button class="btn" type="submit">Change password</button></div>
      </form>`;
  return `<section class="set-section" id="s-security"><h2>Security</h2><div class="set-cards">
      <section class="card set-group" id="g-password" aria-labelledby="t-password">
        <div class="set-head"><div><h3 id="t-password">Admin password</h3></div></div>
        <p class="set-help">Needed to open this page. Changing it signs out everywhere else.</p>
        ${body}
      </section></div></section>`;
}

function storageNotice(storage) {
  if (!storage.writable) {
    return `<div class="notice error"><b>Settings can’t be saved.</b> The container can’t write to <code>${esc(storage.dir)}</code>. Check the folder’s permissions.</div>`;
  }
  if (!storage.persistent) {
    return `<div class="notice"><b>Your settings will be lost when the container is updated.</b> They’re being saved inside the container. Map a folder such as <code>/mnt/user/appdata/homelab-dashboard</code> to <code>${esc(storage.dir)}</code> to keep them.</div>`;
  }
  return '';
}

function renderEditor(status) {
  const { sections, groups, storage } = ui.data;
  const bySection = sections.map((s) => ({ ...s, groups: groups.filter((g) => g.section === s.id && groupShown(g)) })).filter((s) => s.groups.length);

  const nav = `<nav class="set-nav" aria-label="Settings sections">${bySection.map((s) => `
      <h3>${esc(s.title)}</h3>
      ${s.groups.map((g) => `<a href="#g-${g.id}" data-nav="${g.id}">${groupState(g) === null ? '' : `<i class="${stateDot(groupState(g))}" data-navdot="${g.id}"></i>`}${esc(g.title)}</a>`).join('')}`).join('')}
      <h3>Security</h3><a href="#g-password" data-nav="password">Admin password</a>
    </nav>`;

  const content = bySection.map((s) => `<section class="set-section" id="s-${s.id}">
      <h2>${esc(s.title)}</h2>
      <div class="set-cards">${s.groups.map(groupHtml).join('')}</div>
    </section>`).join('');

  $('#app').innerHTML = `${storageNotice(storage)}
    <p class="muted" style="margin:-8px 0 20px">Changes apply as soon as you save them. A service’s card appears once its required settings are filled in.</p>
    <div class="set-layout">${nav}<div class="set-content">${content}${passwordHtml(status)}</div></div>`;
  $('#sign-out').hidden = false;
  updateChrome();
  observeNav();
}

function rerenderGroup(id) {
  const g = ui.data.groups.find((x) => x.id === id);
  const el = $(`#g-${id}`);
  if (g && el) el.outerHTML = groupHtml(g);
}

/** Save bar, status pills and nav dots, without re-rendering any fields. */
function updateChrome() {
  const n = Object.keys(ui.edits).length;
  $('#savebar').hidden = n === 0;
  $('#savebar-text').textContent = n === 1 ? '1 unsaved change' : `${n} unsaved changes`;
  $('#save').disabled = ui.saving;
  $('#discard').disabled = ui.saving;
  $('#save').textContent = ui.saving ? 'Saving…' : 'Save changes';
  for (const g of ui.data?.groups || []) {
    const state = groupState(g);
    if (state === null) continue;
    const pill = $(`[data-pill="${g.id}"]`);
    if (pill) pill.innerHTML = `<i class="${stateDot(state)}"></i>${STATE_TEXT[state]}`;
    const dot = $(`[data-navdot="${g.id}"]`);
    if (dot) dot.className = stateDot(state);
  }
}

// Highlight the nav link for the card in view.
let navObserver;
function observeNav() {
  navObserver?.disconnect();
  navObserver = new IntersectionObserver((entries) => {
    const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (!visible) return;
    const id = visible.target.id.replace(/^g-/, '');
    for (const a of $$('.set-nav a')) a.setAttribute('aria-current', String(a.dataset.nav === id));
  }, { rootMargin: '-10% 0px -70% 0px' });
  $$('.set-group').forEach((el) => navObserver.observe(el));
}

// ---------- Sign-in and first run ----------

function renderSetup() {
  $('#sign-out').hidden = true;
  $('#app').innerHTML = `<section class="card auth-card">
      <h2>Choose an admin password</h2>
      <p>You’ll need it to open this page. Until you choose one, anyone who can reach the dashboard could choose it instead, so do it now.</p>
      <form id="setup-form" novalidate>
        <div class="field"><label for="setup-pw">Password</label><input class="input" id="setup-pw" type="password" autocomplete="new-password" minlength="8" required autofocus><p class="field-help">At least 8 characters.</p></div>
        <div class="field"><label for="setup-confirm">Password again</label><input class="input" id="setup-confirm" type="password" autocomplete="new-password" required><p class="field-error" id="setup-error" role="alert"></p></div>
        <button class="btn btn-primary" type="submit">Save password</button>
      </form>
      <p class="small">To set it before anyone opens this page, use the <code>SETTINGS_PASSWORD</code> environment variable instead.</p>
    </section>`;
}

function renderLogin(status) {
  $('#sign-out').hidden = true;
  $('#app').innerHTML = `<section class="card auth-card">
      <h2>Sign in to change settings</h2>
      <p>${status.passwordFromEnv ? 'Use the password from the <code>SETTINGS_PASSWORD</code> environment variable.' : 'Use the admin password you chose.'}</p>
      <form id="login-form" novalidate>
        <div class="field"><label for="login-pw">Admin password</label><input class="input" id="login-pw" type="password" autocomplete="current-password" required autofocus><p class="field-error" id="login-error" role="alert"></p></div>
        <button class="btn btn-primary" type="submit">Sign in</button>
      </form>
      ${status.passwordFromEnv ? '' : '<p class="small">Forgotten it? Remove the <code>admin</code> section from <code>settings.json</code> in your config folder, then restart the container.</p>'}
    </section>`;
}

let lastStatus = null;

async function boot() {
  try {
    lastStatus = await api('GET', 'api/settings/status');
    if (!lastStatus.passwordSet) return renderSetup();
    if (!lastStatus.signedIn) return renderLogin(lastStatus);
    ui.data = await api('GET', 'api/settings');
    renderEditor(lastStatus);
    // Links such as settings#g-layout: the cards didn't exist when the browser looked for the anchor.
    if (location.hash.startsWith('#g-')) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  } catch (err) {
    if (err.status === 401) return renderLogin(lastStatus || {});
    $('#app').innerHTML = `<div class="notice error"><b>Couldn’t load the settings.</b> ${esc(err.message)}</div>`;
  }
}

// ---------- Actions ----------

async function save() {
  if (ui.saving || !Object.keys(ui.edits).length) return;
  ui.saving = true;
  updateChrome();
  try {
    ui.data = await api('PUT', 'api/settings', { values: ui.edits });
    ui.edits = {};
    ui.errors = {};
    ui.rows = {};
    ui.tests = {};
    ui.added.clear();
    renderEditor(lastStatus);
    toast('Saved. The dashboard is using your changes.');
  } catch (err) {
    if (err.status === 401) return boot();
    ui.errors = err.errors || {};
    for (const key of Object.keys(ui.errors)) {
      const el = $(`.field[data-key="${key}"]`);
      if (!el) continue;
      el.classList.add('has-error');
      $('.field-error', el).textContent = ui.errors[key];
      el.closest('details')?.setAttribute('open', '');
    }
    const first = $('.field.has-error');
    first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('input, select', first || document.body)?.focus({ preventScroll: true });
    toast(Object.keys(ui.errors).length ? 'Some settings need fixing' : err.message, true);
  } finally {
    ui.saving = false;
    updateChrome();
  }
}

function discard() {
  ui.edits = {};
  ui.added.clear();
  ui.errors = {};
  ui.rows = {};
  renderEditor(lastStatus);
}

async function test(groupId) {
  const g = ui.data.groups.find((x) => x.id === groupId);
  const values = Object.fromEntries(g.fields.filter((f) => f.key in ui.edits).map((f) => [f.key, ui.edits[f.key]]));
  ui.tests[groupId] = { busy: true };
  rerenderGroup(groupId);
  try {
    const { results } = await api('POST', 'api/settings/test', { group: groupId, values });
    ui.tests[groupId] = { results };
  } catch (err) {
    if (err.status === 401) return boot();
    const fieldErrors = Object.values(err.errors || {});
    ui.tests[groupId] = { results: [{ ok: false, message: fieldErrors[0] || err.message }] };
  }
  rerenderGroup(groupId);
}

// ---------- Events ----------

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.matches('[data-sec-title]')) {
    // Update the name without redrawing, so typing isn't interrupted.
    const id = t.closest('[data-sec]').dataset.sec;
    const layout = clone(layoutNow());
    const i = layout.findIndex((s) => s.id === id);
    layout[i].title = t.value;
    setLayout(layout);
    $$(`[data-card-move] option[value="${id}"]`).forEach((o) => { o.textContent = sectionName(layout[i], i); });
    return;
  }
  const rowsEl = t.closest('[data-rows]');
  if (rowsEl && t.dataset.row !== undefined) {
    const f = field(rowsEl.dataset.rows);
    rowsFor(f)[Number(t.dataset.row)][Number(t.dataset.col)] = t.value;
    return setEdit(f, serialiseRows(f, rowsFor(f)));
  }
  const key = t.dataset.key;
  if (!key || !ui.data) return;
  const f = field(key);
  if (f.type === 'bool') return;
  setEdit(f, t.value);
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.matches('[data-sec-show]')) {
    const id = t.closest('[data-sec]').dataset.sec;
    return changeLayout((l) => { l.find((s) => s.id === id).show = t.checked; }, `[data-sec="${id}"] [data-sec-show]`);
  }
  if (t.matches('[data-card-move]')) {
    const id = t.dataset.cardMove;
    return changeLayout((l) => moveCard(l, id, t.value), `[data-card="${id}"] [data-card-move]`);
  }
  if (t.type === 'checkbox' && t.dataset.key) setEdit(field(t.dataset.key), t.checked ? 'true' : 'false');
});

document.addEventListener('toggle', (e) => {
  const id = e.target.dataset?.advanced;
  if (!id) return;
  if (e.target.open) ui.open.add(id);
  else ui.open.delete(id);
}, true);

document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  const groupEl = t.closest('[data-group]');

  if (t.dataset.test) return test(t.dataset.test);

  if (t.dataset.addInstance) {
    const id = t.dataset.addInstance;
    ui.added.add(id);
    renderEditor(lastStatus);
    const el = $(`#g-${id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('input', el)?.focus({ preventScroll: true });
    return;
  }
  if (t.dataset.removeInstance) {
    // Clear every setting it has. It goes when you save; Discard brings it back.
    const g = ui.data.groups.find((x) => x.id === t.dataset.removeInstance);
    const saved = g.fields.some((f) => f.isSet || f.value);
    for (const f of g.fields) {
      if (f.type === 'secret') {
        if (f.isSet) ui.edits[f.key] = null;
        else delete ui.edits[f.key];
      } else if (f.value) ui.edits[f.key] = '';
      else delete ui.edits[f.key];
      delete ui.errors[f.key];
    }
    ui.added.delete(g.id);
    delete ui.tests[g.id];
    renderEditor(lastStatus);
    $(`[data-add-instance="${g.id}"]`)?.focus({ preventScroll: true });
    toast(saved ? `${g.title} will be removed when you save.` : `${g.title} removed.`);
    return;
  }

  // Layout editor. After a redraw, focus goes back to the same control, or the
  // card's list when that button is now disabled (top or bottom of the layout).
  const secId = t.closest('[data-sec]')?.dataset.sec;
  const usable = (sel, fallback) => () => { const b = $(sel); return b && !b.disabled ? b : $(fallback); };
  if (t.dataset.cardStep) {
    const id = t.closest('[data-card]').dataset.card;
    const dir = Number(t.dataset.cardStep);
    return changeLayout((l) => stepCard(l, id, dir), usable(`[data-card="${id}"] [data-card-step="${dir}"]`, `[data-card="${id}"] [data-card-move]`));
  }
  if (t.dataset.secStep) {
    const dir = Number(t.dataset.secStep);
    return changeLayout((l) => {
      const i = l.findIndex((s) => s.id === secId);
      [l[i], l[i + dir]] = [l[i + dir], l[i]];
    }, usable(`[data-sec="${secId}"] [data-sec-step="${dir}"]`, `[data-sec="${secId}"] [data-sec-title]`));
  }
  if (t.dataset.secDelete !== undefined) {
    const moved = changeLayout((l) => {
      const i = l.findIndex((s) => s.id === secId);
      const [gone] = l.splice(i, 1);
      const target = l[i - 1] || l[i];
      target.cards.push(...gone.cards);
      return { n: gone.cards.length, name: sectionName(target, l.indexOf(target)) };
    }, '[data-sec-add]');
    if (moved.n) toast(`Section deleted. Its ${moved.n === 1 ? 'card' : `${moved.n} cards`} moved to ${moved.name}.`);
    return;
  }
  if (t.dataset.secAdd !== undefined) {
    return changeLayout((l) => { l.push({ id: newSectionId(l), title: 'New section', show: true, cards: [] }); }, () => {
      const input = $$('[data-sec-title]').pop();
      input?.select();
      return input;
    });
  }
  if (t.dataset.layReset !== undefined) {
    const f = layoutField();
    if (f.value) setEdit(f, ''); // removes the saved layout when you save
    else setLayout(clone(f.defaultLayout));
    return rerenderGroup('layout');
  }

  if (t.dataset.reveal) {
    const key = t.dataset.reveal;
    if (ui.reveal.has(key)) ui.reveal.delete(key);
    else ui.reveal.add(key);
    const input = $(`#f-${key}`);
    input.type = ui.reveal.has(key) ? 'text' : 'password';
    t.textContent = ui.reveal.has(key) ? 'Hide' : 'Show';
    t.setAttribute('aria-pressed', String(ui.reveal.has(key)));
    return;
  }
  if (t.dataset.clear) {
    ui.edits[t.dataset.clear] = null;
    updateChrome();
    return rerenderGroup(groupEl.dataset.group);
  }
  if (t.dataset.unclear) {
    delete ui.edits[t.dataset.unclear];
    updateChrome();
    return rerenderGroup(groupEl.dataset.group);
  }

  const rowsEl = t.closest('[data-rows]');
  if (rowsEl && (t.dataset.addRow !== undefined || t.dataset.removeRow !== undefined)) {
    const f = field(rowsEl.dataset.rows);
    const rows = rowsFor(f);
    if (t.dataset.addRow !== undefined) rows.push(f.type === 'checks' ? ['', '', ''] : ['', '']);
    else rows.splice(Number(t.dataset.removeRow), 1);
    if (!rows.length) rows.push(f.type === 'checks' ? ['', '', ''] : ['', '']);
    setEdit(f, serialiseRows(f, rows));
    rerenderGroup(groupEl.dataset.group);
    if (t.dataset.addRow !== undefined) $$(`[data-rows="${f.key}"] .row`).pop()?.querySelector('input')?.focus();
    return;
  }
});

// Drag a card by its handle, icon or name to another place or section. The
// arrows and "Move to" list do the same for keyboards and touch screens.
let dragging = null;

document.addEventListener('pointerdown', (e) => {
  const li = e.target.closest?.('.lay-card');
  if (!li) return;
  li.draggable = !layoutField()?.locked && Boolean(e.target.closest('.lay-grip, .lay-name, .svc-icon'));
});

function dropSpot(e) {
  const sec = dragging && e.target.closest?.('[data-sec]');
  if (!sec) return null;
  const list = $('[data-drop]', sec);
  const rows = $$('.lay-card', list).filter((li) => li.dataset.card !== dragging);
  let index = rows.findIndex((li) => {
    const r = li.getBoundingClientRect();
    return e.clientY < r.top + r.height / 2;
  });
  if (index < 0) index = rows.length;
  return { section: sec.dataset.sec, list, marker: rows[index], index };
}

function clearDropMarks() {
  $$('.drop-before, .drop-end').forEach((x) => x.classList.remove('drop-before', 'drop-end'));
}

document.addEventListener('dragstart', (e) => {
  const li = e.target.closest?.('.lay-card');
  if (!li?.draggable) return;
  dragging = li.dataset.card;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragging);
  li.classList.add('dragging');
});

document.addEventListener('dragover', (e) => {
  const spot = dropSpot(e);
  if (!spot) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  clearDropMarks();
  if (spot.marker) spot.marker.classList.add('drop-before');
  else spot.list.classList.add('drop-end');
});

document.addEventListener('drop', (e) => {
  const spot = dropSpot(e);
  if (!spot) return;
  e.preventDefault();
  const id = dragging;
  const before = spot.marker?.dataset.card;
  dragging = null;
  // Place it by the card it was dropped before, as the list can leave some cards out.
  changeLayout((l) => {
    moveCard(l, id, spot.section);
    if (!before) return;
    const cards = l.find((s) => s.id === spot.section).cards;
    cards.splice(cards.indexOf(id), 1);
    cards.splice(cards.indexOf(before), 0, id);
  });
});

document.addEventListener('dragend', () => {
  dragging = null;
  clearDropMarks();
  $$('.lay-card.dragging').forEach((li) => li.classList.remove('dragging'));
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;

  if (form.id === 'setup-form') {
    const pw = $('#setup-pw').value;
    const err = $('#setup-error');
    if (pw.length < 8) return void (err.textContent = 'Use at least 8 characters');
    if (pw !== $('#setup-confirm').value) return void (err.textContent = 'The passwords don’t match');
    try {
      await api('POST', 'api/settings/setup', { password: pw });
      boot();
    } catch (ex) {
      err.textContent = ex.message;
    }
  }

  if (form.id === 'login-form') {
    try {
      await api('POST', 'api/settings/login', { password: $('#login-pw').value });
      boot();
    } catch (ex) {
      $('#login-error').textContent = ex.message;
      $('#login-pw').select();
    }
  }

  if (form.id === 'password-form') {
    const next = $('#pw-next').value;
    $('#pw-current-error').textContent = '';
    $('#pw-next-error').textContent = '';
    if (next.length < 8) return void ($('#pw-next-error').textContent = 'Use at least 8 characters');
    if (next !== $('#pw-confirm').value) return void ($('#pw-next-error').textContent = 'The new passwords don’t match');
    try {
      await api('POST', 'api/settings/password', { current: $('#pw-current').value, next });
      form.reset();
      toast('Password changed. Other devices have been signed out.');
    } catch (ex) {
      if (ex.errors?.current) $('#pw-current-error').textContent = ex.errors.current;
      else $('#pw-next-error').textContent = ex.message;
    }
  }
});

$('#save').addEventListener('click', save);
$('#discard').addEventListener('click', discard);
$('#sign-out').addEventListener('click', async () => {
  if (Object.keys(ui.edits).length && !confirm('You have unsaved changes. Sign out anyway?')) return;
  await api('POST', 'api/settings/logout').catch(() => {});
  ui.edits = {};
  boot();
});
$('#theme-toggle').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('theme', next); } catch { /* private mode */ }
});

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    save();
  }
});

window.addEventListener('beforeunload', (e) => {
  if (Object.keys(ui.edits).length) e.preventDefault();
});

boot();
