// The dashboard's layout: an ordered list of sections, each with a name, a show
// switch and the cards it holds, in order. Cards are the settings groups
// (unraid, plex, checks, …), so every HTTP check moves as one block.
//
// Saved as JSON in DASHBOARD_LAYOUT:
//   [{ "id": "media", "title": "Media & apps", "show": true, "cards": ["plex", "sonarr"] }, …]
// Cards the layout doesn't mention are added to their usual section, so a
// service added in a later release still shows up.
import { GROUPS } from './settings-schema.js';

const HOME_BY_SECTION = { system: 'system', media: 'media', downloads: 'media', personal: 'media', network: 'network' };

/** Every card the layout can place, with the section it starts in. */
export const CARDS = GROUPS.filter((g) => g.section !== 'dashboard').map((g) => ({
  id: g.id,
  title: g.title,
  icon: g.icon,
  home: g.id === 'docker' ? 'apps' : HOME_BY_SECTION[g.section],
  ...(g.extraOf && { extraOf: g.extraOf }),
}));
const CARD_IDS = new Set(CARDS.map((c) => c.id));

// Matches the layout from before sections could be edited. Blank titles have no heading.
export const DEFAULT_LAYOUT = [
  { id: 'system', title: '', show: true, cards: ['unraid', 'unifi'] },
  {
    id: 'media', title: 'Media & apps', show: true,
    cards: ['plex', 'deluge', 'sonarr', 'spotify', 'steam', 'radarr', 'bazarr', 'prowlarr', 'seerr', 'maintainerr', 'jellyfin', 'qbittorrent', 'sabnzbd', 'nzbget', 'tautulli'],
  },
  { id: 'network', title: 'Network & security', show: true, cards: ['authentik', 'cloudflared', 'checks'] },
  { id: 'apps', title: '', show: true, cards: ['docker'] },
];

export const MAX_SECTIONS = 20;
export const MAX_TITLE = 60;
const SECTION_ID = /^[a-z0-9-]{1,40}$/;

/** Check a parsed layout. Returns a clean copy, or throws with a message a person can act on. */
export function checkLayout(value) {
  if (!Array.isArray(value)) throw new Error('The layout must be a list of sections');
  if (!value.length) throw new Error('Keep at least one section');
  if (value.length > MAX_SECTIONS) throw new Error(`Use ${MAX_SECTIONS} sections at most`);
  const ids = new Set();
  const placed = new Set();
  return value.map((sec, i) => {
    if (!sec || typeof sec !== 'object') throw new Error(`Section ${i + 1} isn’t valid`);
    const id = String(sec.id ?? '');
    if (!SECTION_ID.test(id)) throw new Error(`Section ${i + 1} has an invalid id`);
    if (ids.has(id)) throw new Error(`Two sections have the id “${id}”`);
    ids.add(id);
    const title = typeof sec.title === 'string' ? sec.title.trim() : '';
    if (title.length > MAX_TITLE) throw new Error(`Keep section names to ${MAX_TITLE} characters`);
    if (/[\u0000-\u001f\u007f]/.test(title)) throw new Error('Section names must be a single line');
    if (!Array.isArray(sec.cards)) throw new Error(`Section ${i + 1} has no card list`);
    const cards = sec.cards.map(String);
    for (const card of cards) {
      if (!CARD_IDS.has(card)) throw new Error(`There’s no card called “${card}”`);
      if (placed.has(card)) throw new Error(`“${card}” is in more than one section`);
      placed.add(card);
    }
    return { id, title, show: sec.show !== false, cards };
  });
}

/** Add any cards the layout leaves out to their usual section (or the last one). */
export function resolveLayout(sections) {
  const out = sections.map((s) => ({ ...s, cards: [...s.cards] }));
  const placed = new Set(out.flatMap((s) => s.cards));
  for (const card of CARDS) {
    if (placed.has(card.id)) continue;
    // A second or third Sonarr or Radarr goes straight after the one before it.
    if (card.extraOf) {
      const family = [card.extraOf, ...CARDS.filter((c) => c.extraOf === card.extraOf).map((c) => c.id)];
      const prev = family.slice(0, family.indexOf(card.id)).reverse().find((id) => placed.has(id));
      const sec = prev && out.find((s) => s.cards.includes(prev));
      if (sec) {
        sec.cards.splice(sec.cards.indexOf(prev) + 1, 0, card.id);
        placed.add(card.id);
        continue;
      }
    }
    (out.find((s) => s.id === card.home) || out[out.length - 1]).cards.push(card.id);
    placed.add(card.id);
  }
  return out;
}

/** Turn a DASHBOARD_LAYOUT value into a complete layout. Blank or invalid gives the default. */
export function readLayout(raw) {
  if (!raw) return resolveLayout(DEFAULT_LAYOUT);
  try {
    return resolveLayout(checkLayout(JSON.parse(raw)));
  } catch (err) {
    console.warn(`DASHBOARD_LAYOUT ignored, using the default layout: ${err.message}`);
    return resolveLayout(DEFAULT_LAYOUT);
  }
}

/** The card (settings group) a dashboard card belongs to. HTTP checks share one. */
export const cardOf = (id) => (id.startsWith('check-') || id.startsWith('test-check-') ? 'checks' : id);

/**
 * Cards to poll: those in shown sections. Docker also runs while unRAID is
 * shown, because the unRAID card counts app updates from it.
 */
export function cardsToPoll(layout) {
  const shown = new Set(layout.filter((s) => s.show).flatMap((s) => s.cards));
  if (shown.has('unraid')) shown.add('docker');
  return shown;
}

/**
 * Put dashboard cards into the layout's shown sections, in order, and work out
 * the header totals. `cards` is every card to show; sections left empty are dropped.
 */
export function arrange(layout, cards, docker) {
  const sections = layout
    .filter((s) => s.show)
    .map((s) => ({ id: s.id, title: s.title, cards: s.cards.flatMap((g) => cards.filter((c) => cardOf(c.id) === g)) }))
    .filter((s) => s.cards.length);

  // The Running apps table isn't a service, so it isn't counted as online or
  // offline. When it has updates waiting, it counts once towards Needs attention,
  // so that counter agrees with the Needs attention list.
  const counted = sections.flatMap((s) => s.cards).filter((c) => c.id !== 'docker' && c.status !== 'loading');
  const attention = [];
  for (const x of [...counted, ...(docker ? [docker] : [])]) {
    for (const text of x.issues || []) attention.push({ id: x.id, name: x.name, status: x.status, text });
  }
  const appsFlagged = docker?.issues?.length ? 1 : 0;
  return {
    sections,
    summary: {
      online: counted.filter((x) => x.status === 'online').length,
      warning: counted.filter((x) => x.status === 'warning').length + appsFlagged,
      offline: counted.filter((x) => x.status === 'offline').length,
    },
    attention,
  };
}
