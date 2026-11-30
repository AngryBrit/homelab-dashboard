// Shared formatting helpers and the card shape every collector returns.

/**
 * A card is what the front end renders. Every field except id/name is optional.
 * {
 *   id, name, subtitle, icon, url,
 *   status: 'online' | 'warning' | 'offline',
 *   statusText: string,           // replaces the default "Online" label
 *   badge: string,                // small label top-right instead of the status pill
 *   stats: [{ value, unit, label }],
 *   note: { text, level: 'ok' | 'warn' | 'error' },
 *   progress: { label, percent },
 *   items: [{ title, subtitle, meta, image, percent }],
 *   itemsTitle: string,
 *   issues: [string],             // feeds the "Needs attention" panel
 * }
 */
export function card(base) {
  return { status: 'online', stats: [], issues: [], ...base };
}

const BIN = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
const DEC = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];

export function fmtBytes(bytes, { binary = true, digits = 1 } = {}) {
  if (bytes == null || Number.isNaN(bytes)) return { value: '—', unit: '' };
  const base = binary ? 1024 : 1000;
  const units = binary ? BIN : DEC;
  let i = 0;
  let n = Number(bytes);
  while (n >= base && i < units.length - 1) { n /= base; i++; }
  return { value: n.toFixed(i === 0 ? 0 : digits), unit: units[i] };
}

export function bytesText(bytes, opts) {
  const { value, unit } = fmtBytes(bytes, opts);
  return unit ? `${value} ${unit}` : value;
}

/** Bytes per second -> { value, unit } in kB/s or MB/s (how torrent clients show it). */
export function fmtRate(bps) {
  if (bps == null) return { value: '—', unit: '' };
  if (bps >= 1e6) return { value: (bps / 1e6).toFixed(1), unit: 'MB/s' };
  return { value: Math.round(bps / 1e3).toString(), unit: 'kB/s' };
}

export function mbps(bytesPerSecond) {
  return (Number(bytesPerSecond || 0) * 8) / 1e6;
}

export function fmtDuration(seconds) {
  if (seconds == null || Number.isNaN(seconds)) return '—';
  const d = seconds / 86400;
  if (d >= 1) return `${d.toFixed(1)} days`;
  const h = seconds / 3600;
  if (h >= 1) return `${h.toFixed(1)} hours`;
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

export function fmtMinutes(min) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

export function num(n) {
  if (n == null || Number.isNaN(Number(n))) return '—';
  return Number(n).toLocaleString('en-GB');
}

export function pct(part, total) {
  if (!total) return 0;
  return Math.max(0, Math.min(100, (part / total) * 100));
}

export function timeAgo(date) {
  const s = (Date.now() - new Date(date).getTime()) / 1000;
  if (Number.isNaN(s)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

/** Worst of several statuses. */
export function worst(...statuses) {
  if (statuses.includes('offline')) return 'offline';
  if (statuses.includes('warning')) return 'warning';
  return 'online';
}

export function plural(n, word, pluralWord = `${word}s`) {
  return `${n} ${n === 1 ? word : pluralWord}`;
}
