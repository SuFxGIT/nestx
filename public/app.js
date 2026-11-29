'use strict';

// Every mutating /api call carries X-NestX: 1, the server's CSRF guard.
{
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const method = String(init.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      const headers = new Headers(init.headers || {});
      headers.set('X-NestX', '1');
      init = { ...init, headers };
    }
    return nativeFetch(input, init);
  };
}

const SERVICES = [
  { id: 'seerr', name: 'Seerr', sub: 'Overseerr / Jellyseerr', port: 5055, color: '#6f6cf1', keyLabel: 'API key' },
  { id: 'prowlarr', name: 'Prowlarr', sub: 'Indexer manager', port: 9696, color: '#e66000', keyLabel: 'API key' },
  { id: 'radarr', name: 'Radarr', sub: 'Movies', port: 7878, color: '#ffc230', keyLabel: 'API key' },
  { id: 'sabnzbd', name: 'SABnzbd', sub: 'Usenet downloads', port: 8080, color: '#fbb03b', keyLabel: 'API key' },
  { id: 'sonarr', name: 'Sonarr', sub: 'Series', port: 8989, color: '#35c5f0', keyLabel: 'API key' },
  { id: 'speedtest', name: 'Speedtest Tracker', sub: 'Speed history', port: 2216, color: '#38bdf8', keyLabel: 'API token (optional)' },
  { id: 'tautulli', name: 'Tautulli', sub: 'Plex activity', port: 8181, color: '#e5a00d', keyLabel: 'API key' },
  { id: 'tmdb', name: 'TMDB', sub: 'The Movie Database', color: '#01b4e4', keyLabel: 'API key or v4 token', fixedUrl: 'https://api.themoviedb.org/3' },
];

const TASK_DEFS = [
  { id: 'activeStreams', label: 'Active streams', sourceName: 'Tautulli', desc: 'Feeds the Active streams card', defaultInterval: 60 },
  { id: 'recentlyAdded', label: 'Recently added', sourceName: 'Tautulli', desc: 'Feeds the Recently added card', defaultInterval: 300 },
  { id: 'watchHistory', label: 'Watch history', sourceName: 'Tautulli', desc: 'Feeds the Watch history card', defaultInterval: 300 },
  { id: 'jellyRequests', label: 'Jelly requests', sourceName: 'Seerr', desc: 'Feeds the Jelly requests card', defaultInterval: 300 },
  { id: 'downloads', label: 'Downloads', sourceName: 'SABnzbd', desc: 'Feeds the Downloads card', defaultInterval: 30 },
  { id: 'speedtests', label: 'Speed tests', sourceName: 'Speedtest Tracker', desc: 'Feeds the Speed tests card', defaultInterval: 1800 },
  { id: 'calendar', label: 'Calendar', sourceName: 'Radarr + Sonarr', desc: 'Feeds the Calendar card', defaultInterval: 3600 },
  { id: 'indexers', label: 'Indexers', sourceName: 'Prowlarr', desc: 'Feeds the Indexers card', defaultInterval: 900 },
  { id: 'weather', label: 'Weather', sourceName: 'Open-Meteo', desc: 'Feeds the weather widget in the top bar', defaultInterval: 900 },
];

const MEDIA_TYPE_LABELS = { movie: 'Movie', episode: 'Episode', season: 'Season', show: 'Series', album: 'Album', track: 'Track' };

const WIDGET_DEFAULTS = {
  search: { enabled: false, url: 'https://www.google.com/search?q=', placeholder: 'Search the web…' },
  weather: { enabled: false, location: '', units: 'celsius' },
  datetime: { enabled: false },
  greeting: { enabled: false, text: 'Welcome home' },
};

const WMO_LABELS = {
  0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Rime fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm', 99: 'Thunderstorm',
};

function weatherEmoji(code, isDay) {
  if (code === 0) return isDay ? '☀️' : '🌙';
  if (code === 1 || code === 2) return isDay ? '🌤️' : '☁️';
  if (code === 3) return '☁️';
  if (code === 45 || code === 48) return '🌫️';
  if (code >= 51 && code <= 57) return '🌦️';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return '🌧️';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '🌨️';
  if (code >= 95) return '⛈️';
  return '🌡️';
}

const INTERVAL_PRESETS = [
  { value: 15, label: 'Every 15 seconds' },
  { value: 30, label: 'Every 30 seconds' },
  { value: 60, label: 'Every minute' },
  { value: 300, label: 'Every 5 minutes' },
  { value: 900, label: 'Every 15 minutes' },
  { value: 1800, label: 'Every 30 minutes' },
  { value: 3600, label: 'Every hour' },
  { value: 21600, label: 'Every 6 hours' },
  { value: 43200, label: 'Every 12 hours' },
  { value: 86400, label: 'Every 24 hours' },
];

// 1px rows (LAYOUT_SCALE 76 on the server) — heights are continuous, so
// fit-to-content cards match their cell exactly and card gaps stay uniform
const GRID_CELL = 1;
const GRID_MARGIN = 5;
const GRID_MIN_ROWS = 95;
const GRID_COLUMNS = 14;
const SNAP_STEP = 20; // px — heights round to this on release so cards line up

// size used when a card is (re-)added to a tab; the server seeds fresh installs
const DEFAULT_CARD_SIZE = { w: 7, h: 304 };
const BOOKMARK_SIZE = { w: 2, h: 95 };

const ICONS = {
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.52.86l10.5-6.5a1 1 0 0 0 0-1.72L9.52 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4.4" height="14" rx="1.2"/><rect x="13.6" y="5" width="4.4" height="14" rx="1.2"/></svg>',
  buffering: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.2-8.56"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  film: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="18" rx="2"/><path d="M7 3v18M17 3v18M2 8h5M2 16h5M17 8h5M17 16h5"/></svg>',
  audio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9.5 9.5 0 0 1 0 13"/></svg>',
  cc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M11 10.2a2.6 2.6 0 1 0 0 3.6M17.5 10.2a2.6 2.6 0 1 0 0 3.6"/></svg>',
  video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="m10 9 5 3-5 3z" fill="currentColor" stroke="none"/></svg>',
  pWindows: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 3h8.5v8.5H3zM12.5 3H21v8.5h-8.5zM3 12.5h8.5V21H3zM12.5 12.5H21V21h-8.5z"/></svg>',
  pApple: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M15.8 13.2c0-2.4 2-3.6 2.1-3.7-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.2-.8-1.6 0-3.1 1-4 2.4-1.7 3-.4 7.3 1.2 9.7.8 1.2 1.8 2.5 3.1 2.4 1.2-.1 1.7-.8 3.2-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.4.9-1.4 1.3-2.7 1.3-2.8-.1 0-2.6-1-2.7-3.8z"/><path d="M13.7 5.8c.7-.8 1.1-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4z"/></svg>',
  pAndroid: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.5 10h11v6a2.5 2.5 0 0 1-2.5 2.5H9A2.5 2.5 0 0 1 6.5 16z"/><path d="M7 9a5 5 0 0 1 10 0z"/><path d="m7.5 4 1.2 2M16.5 4l-1.2 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none"/></svg>',
  pWeb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.5 2.4 3.8 5.6 3.8 9s-1.3 6.6-3.8 9c-2.5-2.4-3.8-5.6-3.8-9S9.5 5.4 12 3z"/></svg>',
  pTv: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="13" rx="2"/><path d="m8 2 4 4 4-4"/></svg>',
  pGamepad: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2" y="7" width="20" height="11" rx="5.5"/><path d="M7 10.5v4M5 12.5h4"/><circle cx="16" cy="11.5" r="1" fill="currentColor" stroke="none"/><circle cx="18.3" cy="13.8" r="1" fill="currentColor" stroke="none"/></svg>',
  pMonitor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
};

function platformIcon(s) {
  const p = `${s.platform || ''} ${s.player || ''}`.toLowerCase();
  if (p.includes('windows')) return ICONS.pWindows;
  if (/(macos|mac os|osx|ios|iphone|ipad|tvos|apple)/.test(p)) return ICONS.pApple;
  if (/(xbox|playstation|nintendo)/.test(p)) return ICONS.pGamepad;
  if (/(roku|tizen|webos|samsung|lg tv|android tv|shield|chromecast|kodi|smart tv)/.test(p)) return ICONS.pTv;
  if (p.includes('android')) return ICONS.pAndroid;
  if (/(chrome|firefox|safari|edge|opera|web)/.test(p)) return ICONS.pWeb;
  return ICONS.pMonitor;
}

function formatResolution(res) {
  const r = String(res).toLowerCase();
  if (/^\d+$/.test(r)) return `${r}p`;
  if (r === '4k') return '4K';
  if (r === 'sd' || r === 'hd') return r.toUpperCase();
  return res;
}

const THEMES = [
  { id: 'canopy', name: 'Night Canopy', desc: 'Deep pine and egg amber — the default.', sw: { bg: '#0e1411', surface: '#151d19', text: '#e9ede7', muted: '#90a295', accent: '#e8a33d', ok: '#3ddc64', err: '#ff5c47' } },
  { id: 'dawn', name: 'First Light', desc: 'Warm paper and straw for daylight rooms.', sw: { bg: '#f4f1e8', surface: '#fbf9f3', text: '#262d24', muted: '#6d745f', accent: '#b0730f', ok: '#13a544', err: '#dd2f1f' } },
  { id: 'slate', name: 'Midnight Slate', desc: 'Cool graphite with a glacier-blue accent.', sw: { bg: '#0e1116', surface: '#151a21', text: '#e6e9ee', muted: '#8d99a8', accent: '#6ea8f7', ok: '#2ee08a', err: '#ff5d52' } },
  { id: 'ember', name: 'Ember', desc: 'Warm charcoal and banked-fire orange.', sw: { bg: '#151010', surface: '#1d1614', text: '#ede7e3', muted: '#a39288', accent: '#e0763a', ok: '#4fdd66', err: '#ff4f43' } },
  { id: 'moss', name: 'Mossbed', desc: 'Green on green, only the lichen glows.', sw: { bg: '#0c110c', surface: '#131a12', text: '#e7ece5', muted: '#8fa189', accent: '#97c46a', ok: '#3ee06a', err: '#ff6248' } },
  { id: 'plum', name: 'Plum Dusk', desc: 'Violet dusk with a heather accent.', sw: { bg: '#120f16', surface: '#191521', text: '#eae6ef', muted: '#9a91a8', accent: '#b88ae0', ok: '#3ce072', err: '#ff5a4d' } },
];

const NEST_SVG = `
<svg viewBox="0 0 200 120" role="img" aria-label="A nest with two eggs and a play button">
  <ellipse cx="86" cy="52" rx="13" ry="17" fill="var(--accent)" transform="rotate(-8 86 52)"/>
  <ellipse cx="113" cy="55" rx="11.5" ry="15.5" fill="var(--muted)" transform="rotate(7 113 55)"/>
  <path d="M18 58 C 40 108, 160 108, 182 58" fill="none" stroke="var(--twig1)" stroke-width="9" stroke-linecap="round"/>
  <path d="M34 64 C 55 100, 145 100, 166 64" fill="none" stroke="var(--twig2)" stroke-width="7" stroke-linecap="round"/>
  <path d="M52 70 C 70 94, 130 94, 148 70" fill="none" stroke="var(--twig3)" stroke-width="5" stroke-linecap="round"/>
  <path d="M18 58 l -12 -7 M30 70 l -13 -3 M182 58 l 12 -7 M170 70 l 13 -3" fill="none" stroke="var(--twig1)" stroke-width="3" stroke-linecap="round"/>
  <circle cx="118" cy="74" r="13.5" fill="var(--accent)" stroke="var(--bg)" stroke-width="3.5"/>
  <path d="M114.5 68.3 L114.5 79.7 L124.2 74 Z" fill="var(--bg)" stroke="var(--bg)" stroke-width="2.2" stroke-linejoin="round"/>
</svg>`;

const view = document.getElementById('view');
const savebar = document.getElementById('savebar');
const toastEl = document.getElementById('toast');
const editBtn = document.getElementById('edit-btn');

let editMode = false;

let savedConfig = { integrations: {}, tasks: {}, dashboards: [], bookmarks: [], cards: {}, widgets: {}, general: {}, appearance: {} };
let draft = null; // unsaved settings edits; survives tab and page switches
let settingsTab = 'integrations';
let results = {}; // last connection-test result per service
let toastTimer = null;

let grid = null;
let pollTimer = null;
let layoutSaveTimer = null;
let lastData = null;

// ---------- utilities ----------

function toast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 3200);
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const child of children) {
    if (child == null) continue;
    node.append(child.nodeType ? child : document.createTextNode(child));
  }
  return node;
}

function getService(id) {
  return SERVICES.find((s) => s.id === id);
}

function getInput(serviceId, field) {
  return view.querySelector(`[data-service="${serviceId}"] input[data-field="${field}"]`);
}

function formatClock(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

function formatAgo(ts) {
  if (!ts) return '';
  const secs = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  return `${Math.floor(secs / 86400)}d ago`;
}

// Progress-driven color: red-orange at the start, through amber, to vibrant green at the end.
function progressHue(p) {
  return Math.round(8 + (Math.min(100, Math.max(0, p)) / 100) * 134);
}

function progressColor(p) {
  return `hsl(${progressHue(p)} 85% 55%)`;
}

function progressGlow(p) {
  return `0 0 14px hsl(${progressHue(p)} 85% 55% / 0.35)`;
}

function intervalLabel(secs) {
  const preset = INTERVAL_PRESETS.find((p) => p.value === secs);
  if (preset) return preset.label.replace('Every ', 'every ');
  return `every ${secs}s`;
}

// ---------- dashboard edit mode ----------

function updateEditButton() {
  editBtn.textContent = editMode ? 'Done editing' : 'Edit dashboard';
  editBtn.classList.toggle('active', editMode);
  editBtn.setAttribute('aria-pressed', String(editMode));
}

function toggleEditMode() {
  if (location.hash.startsWith('#/settings')) {
    editMode = true;
    location.hash = '#/'; // render() picks up the edit state
  } else {
    editMode = !editMode;
    view.classList.toggle('editing', editMode);
    if (grid) grid.setStatic(!editMode);
    if (!editMode) flushLayoutSave(); // Done editing commits any pending layout
    updateEditButton();
  }
  updateGreetingWidget();
  if (editMode) toast('Drag cards by their header; resize from the corner');
}

// ---------- theme ----------

function currentTheme() {
  return savedConfig.appearance.theme || 'canopy';
}

function applyTheme(id) {
  document.documentElement.dataset.theme = id;
  try { localStorage.setItem('nestx-theme', id); } catch {}
}

async function saveAppearance(patch) {
  const appearance = { ...savedConfig.appearance, ...patch };
  try {
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appearance }),
    });
    if (!res.ok) throw new Error();
    savedConfig = await res.json();
    return true;
  } catch {
    toast('Could not save appearance');
    return false;
  }
}

async function selectTheme(theme) {
  applyTheme(theme.id);
  if (await saveAppearance({ theme: theme.id })) toast(`Theme: ${theme.name}`);
  if (location.hash.startsWith('#/settings')) render();
}

// ---------- dashboard background ----------

const DEFAULT_BACKGROUND = { type: 'color', color: '#0f1013', from: '#0f1013', to: '#1a1f2b', angle: '180deg', url: '', opacity: 100, blur: 0 };

function currentBackground() {
  return { ...DEFAULT_BACKGROUND, ...(savedConfig.appearance.background || {}) };
}

function escapeCssUrl(url) {
  return url.replace(/["\\\n]/g, encodeURIComponent);
}

function resolveBackground(bg) {
  if (!bg || bg.type === 'theme') return '';
  if (bg.type === 'color') return bg.color;
  if (bg.type === 'gradient') return `linear-gradient(${bg.angle}, ${bg.from}, ${bg.to})`;
  if (bg.type === 'image' && bg.url) {
    return `url("${escapeCssUrl(bg.url)}") center / cover no-repeat, ${DEFAULT_BACKGROUND.color}`;
  }
  return '';
}

// The custom background is shared: it sits behind the dashboard and settings alike.
// Images render on a fixed layer so opacity and blur apply without touching content.
function applyBackground() {
  const bg = currentBackground();
  const layer = document.getElementById('bg-layer');
  if (bg.type === 'image' && bg.url) {
    document.body.style.background = '';
    layer.style.display = 'block';
    layer.style.backgroundImage = `url("${escapeCssUrl(bg.url)}")`;
    layer.style.opacity = String((bg.opacity ?? 100) / 100);
    layer.style.filter = bg.blur ? `blur(${bg.blur}px)` : '';
  } else {
    layer.style.display = 'none';
    document.body.style.background = resolveBackground(bg);
  }
}

// ---------- top bar: customization + widgets ----------

const DEFAULT_TOPBAR = { style: 'theme', color: '#101014', blur: true };

function currentTopbar() {
  return { ...DEFAULT_TOPBAR, ...(savedConfig.appearance.topbar || {}) };
}

function applyTopbar() {
  const tb = currentTopbar();
  const header = document.querySelector('.topbar');
  header.style.background = tb.style === 'color' ? tb.color : tb.style === 'transparent' ? 'transparent' : '';
  header.style.backdropFilter = tb.blur ? '' : 'none';
  header.style.webkitBackdropFilter = tb.blur ? '' : 'none';
}

// ---------- general settings ----------

function currentGeneral() {
  return { showScrollbars: false, ...(savedConfig.general || {}) };
}

function applyGeneral() {
  document.documentElement.classList.toggle('hide-scrollbars', !currentGeneral().showScrollbars);
}

async function saveGeneral(patch) {
  const general = { ...currentGeneral(), ...patch };
  try {
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ general }),
    });
    if (!res.ok) throw new Error();
    savedConfig = await res.json();
    applyGeneral();
    return true;
  } catch {
    toast('Could not save');
    return false;
  }
}

const DEFAULT_GRID_PREFS = { compaction: 'none', resize: 'one' };

function currentGridPrefs() {
  return { ...DEFAULT_GRID_PREFS, ...(savedConfig.appearance.grid || {}) };
}

async function saveGridPrefs(patch) {
  const gridPrefs = { ...currentGridPrefs(), ...patch };
  if (!(await saveAppearance({ grid: gridPrefs }))) return false;
  render();
  return true;
}

// ---------- dashboards & bookmarks ----------

function currentDashboards() {
  return savedConfig.dashboards.length ? savedConfig.dashboards : [{ id: 'home', name: 'Home', layout: [] }];
}

function activeDashboard() {
  const dashboards = currentDashboards();
  let id = null;
  try { id = localStorage.getItem('nestx-dash'); } catch {}
  return dashboards.find((d) => d.id === id) || dashboards[0];
}

function setActiveDashboard(id) {
  try { localStorage.setItem('nestx-dash', id); } catch {}
}

function getBookmark(id) {
  return savedConfig.bookmarks.find((b) => b.id === id) || null;
}

// First-fit placement: the topmost, then leftmost free rectangle that holds
// w×h — new items slot into existing gaps without moving anything already placed.
function findSlot(layout, w, h) {
  const candidates = [...new Set([0, ...layout.map((n) => n.y + n.h)])].sort((a, b) => a - b);
  for (const y of candidates) {
    for (let x = 0; x <= GRID_COLUMNS - w; x++) {
      const overlaps = layout.some((n) =>
        n.x < x + w && x < n.x + n.w && n.y < y + h && y < n.y + n.h);
      if (!overlaps) return { x, y };
    }
  }
  return { x: 0, y: candidates[candidates.length - 1] || 0 };
}

function placeInLayout(layout, id, size) {
  return [...layout, { id, ...findSlot(layout, size.w, size.h), ...size }];
}

// crypto.randomUUID only exists in secure contexts — NestX usually runs on plain
// http over the LAN, so fall back to a timestamp+random id there.
function uid() {
  if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function saveDashboards(dashboards, bookmarks) {
  const body = { dashboards };
  if (bookmarks) body.bookmarks = bookmarks;
  try {
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error();
    savedConfig = await res.json();
    return true;
  } catch {
    toast('Could not save');
    return false;
  }
}

function currentWidgets() {
  const widgets = {};
  for (const [id, defaults] of Object.entries(WIDGET_DEFAULTS)) {
    widgets[id] = { ...defaults, ...(savedConfig.widgets[id] || {}) };
  }
  return widgets;
}

function searchTarget(template, query) {
  const encoded = encodeURIComponent(query);
  return template.includes('{query}') ? template.replace('{query}', encoded) : template + encoded;
}

function updateClockWidget() {
  const clock = document.querySelector('[data-widget="clock"]');
  if (!clock) return;
  const now = new Date();
  clock.querySelector('.tw-time').textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  clock.querySelector('.tw-date').textContent = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

function updateWeatherWidget() {
  const chip = document.querySelector('[data-widget="weather"]');
  if (!chip) return;
  const entry = lastData && lastData.weather;
  if (!entry || (!entry.ok && entry.error === 'pending')) {
    chip.textContent = '…';
    chip.title = 'Fetching the weather';
    return;
  }
  if (!entry.ok) {
    chip.textContent = '⚠︎';
    chip.title = entry.error === 'notConfigured'
      ? 'Set a location in Settings → Widgets'
      : entry.error;
    return;
  }
  const { temp, unit, code, isDay, place } = entry.data;
  chip.textContent = `${weatherEmoji(code, isDay)} ${temp}${unit}`;
  chip.title = `${WMO_LABELS[code] || 'Weather'} · ${place}`;
}

function updateGreetingWidget() {
  const greetEl = document.getElementById('tw-greeting');
  const g = currentWidgets().greeting;
  const editable = editMode && g.enabled;
  if (document.activeElement !== greetEl) greetEl.textContent = g.text;
  greetEl.hidden = !g.enabled || (!g.text && !editable);
  greetEl.contentEditable = editable ? 'plaintext-only' : 'false';
  greetEl.classList.toggle('editing', editable);
  if (editable && !g.text) greetEl.setAttribute('data-placeholder', 'Type a greeting…');
}

async function saveGreetingText(text) {
  const widgets = currentWidgets();
  if (text === widgets.greeting.text) return;
  widgets.greeting = { ...widgets.greeting, text };
  try {
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ widgets }),
    });
    if (!res.ok) throw new Error();
    savedConfig = await res.json();
    toast('Greeting saved');
  } catch {
    toast('Could not save the greeting');
  }
  updateGreetingWidget();
}

function renderTopWidgets() {
  const center = document.getElementById('tw-center');
  const info = document.getElementById('tw-info');
  const widgets = currentWidgets();
  center.textContent = '';
  info.textContent = '';
  updateGreetingWidget();

  if (widgets.search.enabled) {
    const input = el('input', {
      type: 'search',
      class: 'topsearch-input',
      placeholder: widgets.search.placeholder,
      'aria-label': 'Search',
      spellcheck: 'false',
    });
    const form = el('form', { class: 'topsearch' }, input);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      window.open(searchTarget(widgets.search.url, q), '_blank', 'noopener');
      input.value = '';
    });
    center.append(form);
  }

  if (widgets.weather.enabled) {
    info.append(el('span', { class: 'tw-chip', 'data-widget': 'weather' }, '…'));
    updateWeatherWidget();
  }

  if (widgets.datetime.enabled) {
    info.append(el('span', { class: 'tw-chip', 'data-widget': 'clock' },
      el('span', { class: 'tw-time' }),
      el('span', { class: 'tw-date' }),
    ));
    updateClockWidget();
  }
}

// ---------- modal ----------

let modalEl = null;

function onModalKeydown(e) {
  if (e.key === 'Escape') closeModal();
}

function closeModal() {
  if (!modalEl) return;
  modalEl.remove();
  modalEl = null;
  document.removeEventListener('keydown', onModalKeydown);
}

function openModal(title, ...content) {
  closeModal();
  modalEl = el('div', {
    class: 'modal-overlay',
    onclick: (e) => { if (e.target === modalEl) closeModal(); },
  },
    el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      el('div', { class: 'modal-head' },
        el('span', { class: 'modal-title' }, title),
        el('button', { type: 'button', class: 'input-btn modal-close', 'aria-label': 'Close', html: ICONS.close, onclick: closeModal }),
      ),
      el('div', { class: 'modal-body' }, ...content),
    ),
  );
  document.body.append(modalEl);
  document.addEventListener('keydown', onModalKeydown);
}

function segmented(current, options, onPick) {
  const wrap = el('div', { class: 'seg', role: 'radiogroup' });
  for (const opt of options) {
    const btn = el('button', {
      type: 'button',
      class: 'seg-btn' + (current === opt.value ? ' active' : ''),
      role: 'radio',
      'aria-checked': String(current === opt.value),
    }, opt.label);
    btn.addEventListener('click', () => {
      wrap.querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-checked', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-checked', 'true');
      onPick(opt.value);
    });
    wrap.append(btn);
  }
  return wrap;
}

// ---------- per-card settings ----------

function cardSetting(cardId, key, fallback) {
  const entry = savedConfig.cards[cardId];
  return entry && entry[key] !== undefined ? entry[key] : fallback;
}

// When a card's "fit to content" is on, measure the body's natural height and
// resize the grid item to match — gridstack animates the change.
function fitCardToContent(cardId) {
  if (!grid) return;
  const itemEl = view.querySelector(`.grid-stack-item[gs-id="${cardId}"]`);
  if (!itemEl) return;
  const fitOn = cardSetting(cardId, 'fitContent', false) === true;
  // in fit mode the card surface hugs its content; sub-row slack falls outside the card
  itemEl.classList.toggle('fit-content', fitOn);
  if (!fitOn) return;
  if (itemEl.classList.contains('ui-draggable-dragging') || itemEl.classList.contains('ui-resizable-resizing')) return;
  const head = itemEl.querySelector('.widget-head');
  const body = itemEl.querySelector('.widget-body');
  if (!head || !body) return;
  // collapse the body for a beat so scrollHeight reports intrinsic content height
  const prevHeight = body.style.height;
  const prevFlex = body.style.flex;
  body.style.height = '0px';
  body.style.flex = '0 0 auto';
  const intrinsic = body.scrollHeight;
  body.style.height = prevHeight;
  body.style.flex = prevFlex;
  const needed = head.offsetHeight + intrinsic + 2; // + card borders
  const rows = Math.max(GRID_MIN_ROWS, Math.ceil((needed + GRID_MARGIN * 2) / GRID_CELL));
  const node = itemEl.gridstackNode;
  if (node && node.h !== rows) grid.update(itemEl, { h: rows });
}

// Round the interacted card's HEIGHT to the snap step so card edges line up
// (matching heights also let gridstack swap cards). Positions are deliberately
// never snapped: rounding y creates overlaps that the engine resolves by
// pushing cards away — that's what used to fling cards to the bottom.
function snapCard(itemEl) {
  if (!grid || !itemEl) return;
  const node = itemEl.gridstackNode;
  if (!node) return;
  const h = Math.max(GRID_MIN_ROWS, Math.round(node.h / SNAP_STEP) * SNAP_STEP);
  if (h !== node.h) grid.update(itemEl, { h });
}

async function saveCardSettings(cardId, patch) {
  const cards = {
    ...savedConfig.cards,
    [cardId]: { ...(savedConfig.cards[cardId] || {}), ...patch },
  };
  try {
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cards }),
    });
    if (!res.ok) throw new Error();
    savedConfig = await res.json();
    return true;
  } catch {
    toast('Could not save card settings');
    return false;
  }
}

function fitContentField(cardId, rerenderBody) {
  return el('div', { class: 'field' },
    el('div', { class: 'field-switch' },
      el('label', {}, 'Fit height to content'),
      switchEl(cardSetting(cardId, 'fitContent', false) === true, 'Fit height to content', async (on) => {
        if (await saveCardSettings(cardId, { fitContent: on })) {
          rerenderBody();
          fitCardToContent(cardId);
        }
      }),
    ),
    el('p', { class: 'field-hint' }, 'The card grows and shrinks with what’s inside — a new stream stretches it live.'),
  );
}

function openActiveStreamsSettings() {
  const seg = segmented(
    cardSetting('activeStreams', 'viewMode', 'list'),
    [{ value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }],
    async (value) => {
      if (await saveCardSettings('activeStreams', { viewMode: value })) {
        renderActiveStreamsBody();
      }
    },
  );
  openModal('Active streams',
    el('div', { class: 'field' },
      el('label', {}, 'View mode'),
      seg,
      el('p', { class: 'field-hint' }, 'List is two lines with the progress bar inline. Compact fits each stream on one slim line.'),
    ),
    fitContentField('activeStreams', renderActiveStreamsBody),
  );
}

function openRecentlyAddedSettings() {
  const seg = segmented(
    cardSetting('recentlyAdded', 'viewMode', 'posters'),
    [{ value: 'posters', label: 'Posters' }, { value: 'list', label: 'List' }],
    async (value) => {
      if (await saveCardSettings('recentlyAdded', { viewMode: value })) {
        renderRecentlyAddedBody();
      }
    },
  );
  openModal('Recently added',
    el('div', { class: 'field' },
      el('label', {}, 'View mode'),
      seg,
      el('p', { class: 'field-hint' }, 'Posters is a strip you can drag sideways with the mouse. List is one compact line per item.'),
    ),
    fitContentField('recentlyAdded', renderRecentlyAddedBody),
  );
}

function openWatchHistorySettings() {
  const seg = segmented(
    cardSetting('watchHistory', 'viewMode', 'list'),
    [{ value: 'list', label: 'List' }, { value: 'posters', label: 'Posters' }],
    async (value) => {
      if (await saveCardSettings('watchHistory', { viewMode: value })) {
        renderWatchHistoryBody();
      }
    },
  );
  openModal('Watch history',
    el('div', { class: 'field' },
      el('label', {}, 'View mode'),
      seg,
      el('p', { class: 'field-hint' }, 'List shows poster, title, play decision, and progress. Posters is the same drag strip as Recently added.'),
    ),
    fitContentField('watchHistory', renderWatchHistoryBody),
  );
}

function openJellyRequestsSettings() {
  openModal('Jelly requests',
    fitContentField('jellyRequests', renderJellyRequestsBody),
  );
}

function listCompactSettings(cardId, title, rerender) {
  const seg = segmented(
    cardSetting(cardId, 'viewMode', 'list'),
    [{ value: 'list', label: 'List' }, { value: 'compact', label: 'Compact' }],
    async (value) => {
      if (await saveCardSettings(cardId, { viewMode: value })) rerender();
    },
  );
  openModal(title,
    el('div', { class: 'field' },
      el('label', {}, 'View mode'),
      seg,
      el('p', { class: 'field-hint' }, 'List is two lines per item; Compact fits each item on one.'),
    ),
    fitContentField(cardId, rerender),
  );
}

function openDownloadsSettings() {
  listCompactSettings('downloads', 'Downloads', renderDownloadsBody);
}

function openSpeedtestsSettings() {
  listCompactSettings('speedtests', 'Speed tests', renderSpeedtestsBody);
}

function openCalendarSettings() {
  const seg = segmented(
    cardSetting('calendar', 'lookAhead', 14),
    [
      { value: 3, label: '3 days' },
      { value: 7, label: '1 week' },
      { value: 14, label: '2 weeks' },
      { value: 30, label: '1 month' },
    ],
    async (value) => {
      if (await saveCardSettings('calendar', { lookAhead: value })) {
        try { await fetch('/api/tasks/calendar/run', { method: 'POST' }); } catch {}
        refreshData();
      }
    },
  );
  openModal('Calendar',
    el('div', { class: 'field' },
      el('label', {}, 'How far to look ahead'),
      seg,
    ),
    fitContentField('calendar', renderCalendarBody),
  );
}

function openIndexersSettings() {
  openModal('Indexers',
    fitContentField('indexers', renderIndexersBody),
  );
}

function openShowcaseSettings() {
  const rotateSeg = segmented(
    cardSetting('showcase', 'rotate', 10),
    [
      { value: 5, label: '5s' },
      { value: 10, label: '10s' },
      { value: 20, label: '20s' },
      { value: 30, label: '30s' },
      { value: 60, label: '60s' },
    ],
    async (value) => {
      if (await saveCardSettings('showcase', { rotate: value })) renderShowcaseBody();
    },
  );
  const transitionSeg = segmented(
    cardSetting('showcase', 'transition', 'fade'),
    [
      { value: 'fade', label: 'Fade' },
      { value: 'slide', label: 'Slide' },
      { value: 'zoom', label: 'Zoom' },
    ],
    async (value) => {
      if (await saveCardSettings('showcase', { transition: value })) renderShowcaseBody();
    },
  );
  openModal('Poster showcase',
    el('div', { class: 'field' },
      el('label', {}, 'Animate every'),
      rotateSeg,
    ),
    el('div', { class: 'field' },
      el('label', {}, 'Transition'),
      transitionSeg,
    ),
    el('div', { class: 'field' },
      el('div', { class: 'field-switch' },
        el('label', {}, 'Pin active streams'),
        switchEl(cardSetting('showcase', 'pinStreams', true) === true, 'Pin active streams', async (on) => {
          if (await saveCardSettings('showcase', { pinStreams: on })) renderShowcaseBody();
        }),
      ),
      el('p', { class: 'field-hint' }, 'While something is playing, the showcase features it — with several streams it rotates between them. Otherwise it shows upcoming releases.'),
    ),
  );
}

// ---------- settings draft ----------

function settingsFromSaved() {
  const integrations = {};
  for (const s of SERVICES) {
    const saved = savedConfig.integrations[s.id] || {};
    integrations[s.id] = {
      url: saved.url || s.fixedUrl || '',
      // the server never sends a stored key; '' here means "keep it"
      apiKey: '',
    };
  }
  const tasks = {};
  for (const t of TASK_DEFS) {
    const saved = savedConfig.tasks[t.id] || {};
    tasks[t.id] = { interval: Number(saved.interval) || t.defaultInterval };
  }
  const widgets = {};
  for (const [id, defaults] of Object.entries(WIDGET_DEFAULTS)) {
    widgets[id] = { ...defaults, ...(savedConfig.widgets[id] || {}) };
  }
  return { integrations, tasks, widgets };
}

function ensureDraft() {
  if (!draft) draft = settingsFromSaved();
  return draft;
}

function updateSaveBar() {
  const dirty = draft && JSON.stringify(draft) !== JSON.stringify(settingsFromSaved());
  savebar.hidden = !(dirty && location.hash.startsWith('#/settings'));
}

// An empty key field keeps the stored key, so apiKey is only sent when typed.
// Integrations this fallback page does not list ride along unchanged.
function integrationsToPost() {
  const out = {};
  for (const [id, i] of Object.entries(savedConfig.integrations || {})) {
    if (!i || typeof i !== 'object') continue;
    const { keySet, apiKey, ...rest } = i;
    out[id] = rest;
  }
  for (const [id, i] of Object.entries(draft.integrations)) {
    out[id] = { ...(out[id] || {}), url: i.url };
    if (i.apiKey) out[id].apiKey = i.apiKey;
  }
  return out;
}

async function saveDraft() {
  if (!draft) return;
  const btn = document.getElementById('save-btn');
  btn.disabled = true;
  try {
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ integrations: integrationsToPost(), tasks: draft.tasks, widgets: draft.widgets }),
    });
    if (!res.ok) throw new Error();
    savedConfig = await res.json();
    draft = null;
    updateSaveBar();
    renderTopWidgets();
    toast('Settings saved');
  } catch {
    toast('Could not save — is the NestX server running?');
  } finally {
    btn.disabled = false;
  }
}

function discardDraft() {
  draft = null;
  updateSaveBar();
  if (location.hash.startsWith('#/settings')) render();
}

// ---------- smart URL handling ----------

function normalizeUrlValue(service, raw) {
  let value = (raw || '').trim();
  if (!value) return '';
  if (!/^https?:\/\//i.test(value)) value = 'http://' + value;
  try {
    const url = new URL(value);
    if (!url.port && service.port && url.protocol === 'http:') {
      url.port = service.port;
    }
    return url.href.replace(/\/+$/, '');
  } catch {
    return raw.trim(); // the server reports invalid URLs on test
  }
}

function propagateHost(fromService) {
  const d = ensureDraft();
  const source = getInput(fromService.id, 'url');
  let value = source.value.trim();
  if (!value) {
    toast('Type a host or IP here first');
    source.focus();
    return;
  }
  if (!/^https?:\/\//i.test(value)) value = 'http://' + value;
  let host, protocol;
  try {
    const url = new URL(value);
    host = url.hostname;
    protocol = url.protocol;
  } catch {
    toast('Could not read a host from that URL');
    return;
  }
  source.value = d.integrations[fromService.id].url = normalizeUrlValue(fromService, source.value);
  let changed = 0;
  for (const s of SERVICES) {
    if (s.id === fromService.id || s.fixedUrl) continue;
    const next = `${protocol}//${host}:${s.port}`;
    if (d.integrations[s.id].url !== next) {
      d.integrations[s.id].url = next;
      const input = getInput(s.id, 'url');
      if (input) input.value = next;
      changed++;
    }
  }
  updateSaveBar();
  toast(changed
    ? `${host} applied to ${changed} other service${changed === 1 ? '' : 's'}`
    : `Every service already points at ${host}`);
}

// ---------- connection testing ----------

function setStatus(serviceId, kind, message, version) {
  results[serviceId] = { kind, message, version };
  const status = view.querySelector(`[data-service="${serviceId}"] .status`);
  if (!status) return;
  status.className = 'status' + (kind ? ' ' + kind : '');
  const msg = status.querySelector('.msg');
  msg.textContent = '';
  msg.append(message);
  if (version) {
    msg.append(' — ');
    msg.append(el('span', { class: 'version' }, 'v' + String(version).replace(/^v/i, '')));
  }
}

async function testConnection(service, button) {
  const d = ensureDraft();
  const { url, apiKey } = d.integrations[service.id];
  button.disabled = true;
  setStatus(service.id, 'testing', 'Testing…');
  let result;
  try {
    const res = await fetch('/api/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // no key typed: the server tests with the stored one if the URL is unchanged
      body: JSON.stringify(apiKey ? { service: service.id, url, apiKey } : { service: service.id, url }),
    });
    result = await res.json();
  } catch {
    result = { ok: false, error: 'The NestX server is unreachable' };
  }
  button.disabled = false;
  if (result.ok) {
    if (result.version) setStatus(service.id, 'ok', 'Connected', result.version);
    else setStatus(service.id, 'ok', result.detail ? `Connected — ${result.detail}` : 'Connected');
  } else {
    setStatus(service.id, 'err', result.error || 'Connection failed');
  }
}

// ---------- settings views ----------

function renderIntegrationCard(service) {
  const d = ensureDraft();
  const urlField = el('input', {
    type: 'url',
    'data-field': 'url',
    value: d.integrations[service.id].url,
    placeholder: service.fixedUrl || `http://192.168.1.100:${service.port}`,
    spellcheck: 'false',
    autocomplete: 'off',
    oninput: () => { d.integrations[service.id].url = urlField.value.trim(); updateSaveBar(); },
  });
  urlField.addEventListener('blur', () => {
    if (service.fixedUrl) return;
    urlField.value = d.integrations[service.id].url = normalizeUrlValue(service, urlField.value);
    updateSaveBar();
  });

  const urlWrap = el('div', { class: 'input-wrap' }, urlField);
  if (!service.fixedUrl) {
    urlWrap.append(el('button', {
      type: 'button',
      class: 'input-btn',
      title: 'Use this host for every service',
      'aria-label': 'Use this host for every service',
      html: ICONS.copy,
      onclick: () => propagateHost(service),
    }));
  }

  const keyField = el('input', {
    type: 'password',
    'data-field': 'apiKey',
    value: d.integrations[service.id].apiKey,
    placeholder: (savedConfig.integrations[service.id] || {}).keySet ? 'Saved, type to replace' : '••••••••••••••••',
    spellcheck: 'false',
    autocomplete: 'off',
    oninput: () => { d.integrations[service.id].apiKey = keyField.value.trim(); updateSaveBar(); },
  });
  const revealBtn = el('button', {
    type: 'button',
    class: 'input-btn',
    title: 'Show key',
    'aria-label': 'Show key',
    html: ICONS.eye,
    onclick: () => {
      const hidden = keyField.type === 'password';
      keyField.type = hidden ? 'text' : 'password';
      revealBtn.innerHTML = hidden ? ICONS.eyeOff : ICONS.eye;
      revealBtn.title = revealBtn.ariaLabel = hidden ? 'Hide key' : 'Show key';
    },
  });

  const testBtn = el('button', { type: 'button', class: 'btn' }, 'Test connection');
  testBtn.addEventListener('click', () => testConnection(service, testBtn));

  const card = el('article', { class: 'card', 'data-service': service.id },
    el('div', { class: 'card-head' },
      el('div', {
        class: 'badge-mono',
        style: `background:color-mix(in srgb, ${service.color} 16%, transparent); color:${service.color}`,
      }, service.name[0]),
      el('div', {},
        el('div', { class: 'card-title' }, service.name),
        el('div', { class: 'card-sub' }, service.sub),
      ),
      el('span', { class: 'port-chip' }, service.fixedUrl ? 'cloud' : ':' + service.port),
    ),
    el('div', { class: 'field' }, el('label', {}, 'URL'), urlWrap),
    el('div', { class: 'field' },
      el('label', {}, service.keyLabel),
      el('div', { class: 'input-wrap' }, keyField, revealBtn),
    ),
    el('div', { class: 'card-foot' },
      testBtn,
      el('div', { class: 'status' }, el('span', { class: 'egg' }), el('span', { class: 'msg' }, 'Not tested')),
    ),
  );

  const last = results[service.id];
  if (last && last.kind !== 'testing') {
    queueMicrotask(() => setStatus(service.id, last.kind, last.message, last.version));
  }
  return card;
}

function renderIntegrationsTab(container) {
  container.append(
    el('p', { class: 'integrations-note' },
      'Point NestX at your services. Type one host, then use the ',
      el('span', { html: ICONS.copy, style: 'display:inline-block;width:13px;height:13px;vertical-align:-2px;color:var(--accent)' }),
      ' button to fill it into every other URL — default ports are added for you.'),
    el('div', { class: 'cards' }, ...SERVICES.map(renderIntegrationCard)),
  );
}

function runTaskNow(t) {
  return async () => {
    let entry;
    try {
      entry = await fetch(`/api/tasks/${t.id}/run`, { method: 'POST' }).then((r) => r.json());
    } catch {
      toast('The NestX server is unreachable');
      return;
    }
    await refreshData();
    if (entry.ok) toast(`${t.label} refreshed`);
    else if (entry.error === 'notConfigured') toast(`${t.label}: not configured yet`);
    else toast(entry.error || `${t.label} failed`);
    if (location.hash.startsWith('#/settings') && settingsTab === 'tasks') render();
  };
}

function renderTasksTab(container) {
  const d = ensureDraft();

  let runs = 0;
  let failures = 0;
  let msSum = 0;
  let msCount = 0;
  for (const t of TASK_DEFS) {
    const s = lastData && lastData[t.id] && lastData[t.id].stats;
    if (!s) continue;
    runs += s.runs;
    failures += s.failures;
    if (s.lastMs) { msSum += s.lastMs; msCount++; }
  }
  const statsBar = el('div', { class: 'task-statsbar' },
    el('span', { class: 'chip' }, `${TASK_DEFS.length} tasks`),
    runs ? el('span', { class: 'chip ' + (failures ? 'warn' : 'good') }, `${Math.round(((runs - failures) / runs) * 100)}% success`) : null,
    runs ? el('span', { class: 'chip' }, `${runs} runs since start`) : null,
    failures ? el('span', { class: 'chip bad' }, `${failures} failed`) : null,
    msCount ? el('span', { class: 'chip' }, `avg ${Math.round(msSum / msCount)} ms`) : null,
  );

  const rows = TASK_DEFS.map((t) => {
    const select = el('select', { class: 'select', 'aria-label': `Fetch interval for ${t.label}` },
      ...INTERVAL_PRESETS.map((p) =>
        el('option', { value: p.value, ...(d.tasks[t.id].interval === p.value ? { selected: '' } : {}) }, p.label)),
    );
    select.addEventListener('change', () => {
      d.tasks[t.id].interval = Number(select.value);
      updateSaveBar();
    });
    const entry = lastData && lastData[t.id];
    const stats = entry && entry.stats;
    const detail = [];
    if (entry && entry.fetchedAt) detail.push(`Last fetched ${formatAgo(entry.fetchedAt)}`);
    if (stats && stats.lastMs) detail.push(`${stats.lastMs} ms`);
    if (stats && stats.runs) detail.push(`${stats.runs} runs`);
    if (stats && stats.failures) detail.push(`${stats.failures} failed`);
    return el('div', { class: 'task-row' },
      el('div', { class: 'task-info' },
        el('div', { class: 'card-title' }, t.label),
        el('div', { class: 'card-sub' }, t.desc),
        detail.length ? el('div', { class: 'card-sub' }, detail.join(' · ')) : null,
      ),
      el('span', { class: 'port-chip' }, t.sourceName),
      headerActionButton('Run now', 'Running…', runTaskNow(t)),
      select,
    );
  });
  container.append(
    el('p', { class: 'integrations-note' },
      'How often NestX fetches fresh data from each service. Shorter intervals mean fresher cards and a little more chatter on your network.'),
    statsBar,
    el('div', { class: 'task-list' }, ...rows),
  );
}

function renderBackgroundSection(container) {
  const bg = currentBackground();
  const preview = el('div', { class: 'bg-preview' });
  const controls = el('div', { class: 'bg-controls' });

  const setPreview = () => {
    preview.style.background = resolveBackground(bg) || 'var(--bg)';
    const isImage = bg.type === 'image' && bg.url;
    preview.style.opacity = isImage ? String((bg.opacity ?? 100) / 100) : '';
    preview.style.filter = isImage && bg.blur ? `blur(${Math.min(8, bg.blur / 3)}px)` : '';
  };
  const rangeField = (label, key, min, max, unit) => {
    const value = el('span', { class: 'range-value' }, `${bg[key]}${unit}`);
    const slider = el('input', {
      type: 'range', class: 'range', min: String(min), max: String(max), step: '1',
      value: bg[key], 'aria-label': label,
    });
    slider.addEventListener('input', () => {
      bg[key] = Number(slider.value);
      value.textContent = `${slider.value}${unit}`;
      setPreview();
      applyBackgroundPreviewLive();
    });
    slider.addEventListener('change', commit);
    return el('div', { class: 'field' }, el('label', {}, label), el('div', { class: 'range-wrap' }, slider, value));
  };
  // live-preview opacity/blur on the real page layer while sliding
  const applyBackgroundPreviewLive = () => {
    if (bg.type !== 'image' || !bg.url) return;
    const layer = document.getElementById('bg-layer');
    layer.style.opacity = String((bg.opacity ?? 100) / 100);
    layer.style.filter = bg.blur ? `blur(${bg.blur}px)` : '';
  };
  const commit = async () => {
    if (await saveAppearance({ background: { ...bg } })) toast('Background saved');
    applyBackground();
  };
  const colorField = (label, key) => {
    const input = el('input', { type: 'color', class: 'color-input', value: bg[key], 'aria-label': label });
    input.addEventListener('input', () => { bg[key] = input.value; setPreview(); });
    input.addEventListener('change', () => { bg[key] = input.value; commit(); });
    return el('div', { class: 'field' }, el('label', {}, label), input);
  };

  const renderControls = () => {
    controls.textContent = '';
    if (bg.type === 'theme') {
      controls.append(el('p', { class: 'field-hint' }, 'Uses the theme’s own background color.'));
    } else if (bg.type === 'color') {
      controls.append(colorField('Color', 'color'));
    } else if (bg.type === 'gradient') {
      const angle = el('select', { class: 'select', 'aria-label': 'Gradient direction' },
        ...[['180deg', 'Top → bottom'], ['90deg', 'Left → right'], ['135deg', 'Diagonal ↘'], ['45deg', 'Diagonal ↗']]
          .map(([v, label]) => el('option', { value: v, ...(bg.angle === v ? { selected: '' } : {}) }, label)));
      angle.addEventListener('change', () => { bg.angle = angle.value; setPreview(); commit(); });
      controls.append(
        colorField('From', 'from'),
        colorField('To', 'to'),
        el('div', { class: 'field' }, el('label', {}, 'Direction'), angle),
      );
    } else if (bg.type === 'image') {
      const url = el('input', {
        type: 'url',
        class: 'text-input',
        value: bg.url,
        placeholder: 'https://example.com/wallpaper.jpg',
        spellcheck: 'false',
      });
      url.addEventListener('change', () => { bg.url = url.value.trim(); setPreview(); commit(); });
      controls.append(
        el('div', { class: 'field grow' }, el('label', {}, 'Image URL'), url),
        rangeField('Opacity', 'opacity', 10, 100, '%'),
        rangeField('Blur', 'blur', 0, 40, 'px'),
        el('p', { class: 'field-hint' }, 'The image loads in your browser, so any URL your devices can reach works.'),
      );
    }
    setPreview();
  };

  const seg = segmented(bg.type, [
    { value: 'theme', label: 'Theme' },
    { value: 'color', label: 'Color' },
    { value: 'gradient', label: 'Gradient' },
    { value: 'image', label: 'Image' },
  ], (value) => { bg.type = value; renderControls(); commit(); });

  renderControls();
  container.append(
    el('div', { class: 'appearance-block' },
      el('h2', { class: 'appearance-h' }, 'Background'),
      el('p', { class: 'integrations-note' }, 'A color, gradient, or image behind every page — dashboard and settings share it.'),
      el('div', { class: 'bg-editor' }, seg, controls, preview),
    ),
  );
}

function renderTopbarSection(container) {
  const tb = currentTopbar();
  const controls = el('div', { class: 'bg-controls' });
  const commit = async () => {
    if (await saveAppearance({ topbar: { ...tb } })) toast('Top bar saved');
    applyTopbar();
  };
  const renderControls = () => {
    controls.textContent = '';
    if (tb.style === 'color') {
      const input = el('input', { type: 'color', class: 'color-input', value: tb.color, 'aria-label': 'Top bar color' });
      input.addEventListener('input', () => { tb.color = input.value; applyTopbarPreview(); });
      input.addEventListener('change', () => { tb.color = input.value; commit(); });
      controls.append(el('div', { class: 'field' }, el('label', {}, 'Color'), input));
    } else if (tb.style === 'transparent') {
      controls.append(el('p', { class: 'field-hint' }, 'The top bar disappears into the background; only its contents remain.'));
    } else {
      controls.append(el('p', { class: 'field-hint' }, 'A translucent strip of the theme’s ground color.'));
    }
    controls.append(
      el('div', { class: 'field' },
        el('label', {}, 'Blur'),
        switchEl(tb.blur, 'Blur what scrolls behind the top bar', (on) => { tb.blur = on; commit(); }),
      ),
    );
  };
  // live preview straight on the real top bar — it's visible right above
  const applyTopbarPreview = () => {
    const header = document.querySelector('.topbar');
    header.style.background = tb.style === 'color' ? tb.color : tb.style === 'transparent' ? 'transparent' : '';
  };
  const seg = segmented(tb.style, [
    { value: 'theme', label: 'Theme' },
    { value: 'color', label: 'Color' },
    { value: 'transparent', label: 'Transparent' },
  ], (value) => { tb.style = value; renderControls(); applyTopbarPreview(); commit(); });

  renderControls();
  container.append(
    el('div', { class: 'appearance-block' },
      el('h2', { class: 'appearance-h' }, 'Top bar'),
      el('p', { class: 'integrations-note' }, 'One top bar spans dashboard and settings; this styles it everywhere.'),
      el('div', { class: 'bg-editor' }, seg, controls),
    ),
  );
}

function switchEl(checked, ariaLabel, onChange) {
  const input = el('input', { type: 'checkbox', ...(checked ? { checked: '' } : {}), 'aria-label': ariaLabel });
  input.addEventListener('change', () => onChange(input.checked));
  return el('label', { class: 'switch' }, input, el('span', { class: 'knob' }));
}

function widgetField(label, input) {
  return el('div', { class: 'field grow' }, el('label', {}, label), input);
}

function renderWidgetsTab(container) {
  const d = ensureDraft();
  const rerender = () => { container.textContent = ''; buildRows(); };

  const buildRows = () => {
    container.append(
      el('p', { class: 'integrations-note' },
        'Widgets live in the top bar on every page. Flip one on, tune it, then save.'),
    );

    const rows = el('div', { class: 'task-list' });

    // search
    const searchRow = el('div', { class: 'widget-row' },
      el('div', { class: 'widget-row-head' },
        el('div', { class: 'task-info' },
          el('div', { class: 'card-title' }, 'Search bar'),
          el('div', { class: 'card-sub' }, 'Type, press Enter, and the search opens in a new tab'),
        ),
        switchEl(d.widgets.search.enabled, 'Enable search bar', (on) => {
          d.widgets.search.enabled = on;
          updateSaveBar();
          rerender();
        }),
      ),
    );
    if (d.widgets.search.enabled) {
      const url = el('input', { type: 'url', class: 'text-input', value: d.widgets.search.url, spellcheck: 'false', placeholder: 'https://www.google.com/search?q=' });
      url.addEventListener('input', () => { d.widgets.search.url = url.value.trim(); updateSaveBar(); });
      const ph = el('input', { type: 'text', class: 'text-input', value: d.widgets.search.placeholder, placeholder: 'Search the web…' });
      ph.addEventListener('input', () => { d.widgets.search.placeholder = ph.value; updateSaveBar(); });
      searchRow.append(
        el('div', { class: 'widget-row-body' },
          widgetField('Redirect URL', url),
          widgetField('Placeholder text', ph),
          el('p', { class: 'field-hint' }, 'Search terms are appended to the URL, or replace {query} if it appears.'),
        ),
      );
    }
    rows.append(searchRow);

    // weather
    const weatherRow = el('div', { class: 'widget-row' },
      el('div', { class: 'widget-row-head' },
        el('div', { class: 'task-info' },
          el('div', { class: 'card-title' }, 'Weather'),
          el('div', { class: 'card-sub' }, 'Current conditions from Open-Meteo — no API key needed'),
        ),
        switchEl(d.widgets.weather.enabled, 'Enable weather', (on) => {
          d.widgets.weather.enabled = on;
          updateSaveBar();
          rerender();
        }),
      ),
    );
    if (d.widgets.weather.enabled) {
      const loc = el('input', { type: 'text', class: 'text-input', value: d.widgets.weather.location, placeholder: 'e.g. Amsterdam', spellcheck: 'false' });
      loc.addEventListener('input', () => { d.widgets.weather.location = loc.value; updateSaveBar(); });
      const units = segmented(d.widgets.weather.units, [
        { value: 'celsius', label: '°C' },
        { value: 'fahrenheit', label: '°F' },
      ], (v) => { d.widgets.weather.units = v; updateSaveBar(); });
      weatherRow.append(
        el('div', { class: 'widget-row-body' },
          widgetField('Location', loc),
          el('div', { class: 'field' }, el('label', {}, 'Units'), units),
        ),
      );
    }
    rows.append(weatherRow);

    // date & time
    rows.append(el('div', { class: 'widget-row' },
      el('div', { class: 'widget-row-head' },
        el('div', { class: 'task-info' },
          el('div', { class: 'card-title' }, 'Date & time'),
          el('div', { class: 'card-sub' }, 'A clock in the top bar, in your device’s format'),
        ),
        switchEl(d.widgets.datetime.enabled, 'Enable date & time', (on) => {
          d.widgets.datetime.enabled = on;
          updateSaveBar();
        }),
      ),
    ));

    // greeting
    const greetingRow = el('div', { class: 'widget-row' },
      el('div', { class: 'widget-row-head' },
        el('div', { class: 'task-info' },
          el('div', { class: 'card-title' }, 'Greeting'),
          el('div', { class: 'card-sub' }, 'A line of your own next to the wordmark — also editable right in the top bar while editing the dashboard'),
        ),
        switchEl(d.widgets.greeting.enabled, 'Enable greeting', (on) => {
          d.widgets.greeting.enabled = on;
          updateSaveBar();
          rerender();
        }),
      ),
    );
    if (d.widgets.greeting.enabled) {
      const text = el('input', { type: 'text', class: 'text-input', value: d.widgets.greeting.text, placeholder: 'Welcome home' });
      text.addEventListener('input', () => { d.widgets.greeting.text = text.value; updateSaveBar(); });
      greetingRow.append(
        el('div', { class: 'widget-row-body' },
          widgetField('Greeting text', text),
        ),
      );
    }
    rows.append(greetingRow);

    container.append(rows);
  };

  buildRows();
}

function renderGeneralTab(container) {
  const prefs = currentGridPrefs();
  const gridPref = async (patch) => { if (await saveGridPrefs(patch)) toast('Saved'); };
  container.append(
    el('div', { class: 'task-list' },
      el('div', { class: 'widget-row' },
        el('div', { class: 'widget-row-head' },
          el('div', { class: 'task-info' },
            el('div', { class: 'card-title' }, 'Show scroll bars'),
            el('div', { class: 'card-sub' }, 'Scroll bars are hidden everywhere by default — scrolling itself always works'),
          ),
          switchEl(currentGeneral().showScrollbars, 'Show scroll bars', async (on) => {
            if (await saveGeneral({ showScrollbars: on })) {
              toast(on ? 'Scroll bars shown' : 'Scroll bars hidden');
            }
          }),
        ),
      ),
      el('div', { class: 'widget-row' },
        el('div', { class: 'widget-row-head' },
          el('div', { class: 'task-info' },
            el('div', { class: 'card-title' }, 'Grid compaction'),
            el('div', { class: 'card-sub' }, 'Vertical packs cards upward while you arrange them; None leaves them exactly where you drop them'),
          ),
          segmented(prefs.compaction, [
            { value: 'none', label: 'None' },
            { value: 'vertical', label: 'Vertical' },
          ], (v) => gridPref({ compaction: v })),
        ),
      ),
      el('div', { class: 'widget-row' },
        el('div', { class: 'widget-row-head' },
          el('div', { class: 'task-info' },
            el('div', { class: 'card-title' }, 'Card resizing'),
            el('div', { class: 'card-sub' }, 'Resize cards in edit mode from one corner or all four'),
          ),
          segmented(prefs.resize, [
            { value: 'one', label: 'One corner' },
            { value: 'all', label: 'All corners' },
          ], (v) => gridPref({ resize: v })),
        ),
      ),
    ),
  );
}

function renderDashboardTab(container) {
  const dashboards = currentDashboards();

  const tabRows = dashboards.map((d, index) => {
    const nameInput = el('input', { type: 'text', class: 'text-input', value: d.name, 'aria-label': 'Tab name' });
    nameInput.addEventListener('change', async () => {
      const name = nameInput.value.trim().slice(0, 40) || d.name;
      const next = currentDashboards().map((x) => (x.id === d.id ? { ...x, name } : x));
      if (await saveDashboards(next)) toast('Tab renamed');
    });
    let deleteBtn = null;
    if (index !== 0) {
      deleteBtn = el('button', { type: 'button', class: 'btn head-btn' }, 'Delete');
      deleteBtn.addEventListener('click', async () => {
        const all = currentDashboards();
        const victim = all.find((x) => x.id === d.id);
        if (!victim) return;
        const target = all[0];
        let targetLayout = target.layout;
        for (const n of victim.layout) {
          if (targetLayout.some((t) => t.id === n.id)) continue;
          targetLayout = placeInLayout(targetLayout, n.id, { w: n.w, h: n.h });
        }
        const next = all.filter((x) => x.id !== d.id)
          .map((x, i) => (i === 0 ? { ...x, layout: targetLayout } : x));
        if (await saveDashboards(next)) {
          try { if (localStorage.getItem('nestx-dash') === d.id) localStorage.removeItem('nestx-dash'); } catch {}
          toast(`Tab deleted — its cards moved to ${target.name}`);
          render();
        }
      });
    }
    return el('div', { class: 'task-row' },
      el('div', { class: 'field grow' },
        el('label', {}, index === 0 ? 'Default tab (cannot be deleted)' : 'Tab name'),
        nameInput,
      ),
      deleteBtn,
    );
  });

  const newName = el('input', { type: 'text', class: 'text-input', placeholder: 'e.g. Media' });
  const addTabBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Add tab');
  const addTab = async () => {
    const name = newName.value.trim().slice(0, 40);
    if (!name) { toast('Give the tab a name first'); newName.focus(); return; }
    if (currentDashboards().length >= 12) { toast('That’s the limit — 12 tabs'); return; }
    const next = [...currentDashboards(), { id: uid(), name, layout: [] }];
    if (await saveDashboards(next)) { toast(`Tab “${name}” added`); render(); }
  };
  addTabBtn.addEventListener('click', addTab);
  newName.addEventListener('keydown', (e) => { if (e.key === 'Enter') addTab(); });

  container.append(
    el('h2', { class: 'appearance-h' }, 'Tabs'),
    el('p', { class: 'integrations-note' },
      'Dashboard tabs appear as a strip above the grid. Renaming saves as you leave the field.'),
    el('div', { class: 'task-list' },
      ...tabRows,
      el('div', { class: 'task-row' },
        el('div', { class: 'field grow' }, el('label', {}, 'Add a tab'), newName),
        addTabBtn,
      ),
    ),
  );

  renderBookmarksSection(container);
}

function renderBookmarksSection(container) {
  const dashboards = currentDashboards();

  let iconData = '';
  const nameIn = el('input', { type: 'text', class: 'text-input', placeholder: 'e.g. Unraid' });
  const urlIn = el('input', { type: 'url', class: 'text-input', placeholder: 'https://192.168.1.10', spellcheck: 'false' });
  const preview = el('div', { class: 'bm-preview' }, '?');
  const fileIn = el('input', { type: 'file', accept: 'image/*', class: 'bm-file', 'aria-label': 'Bookmark icon' });
  fileIn.addEventListener('change', () => {
    const file = fileIn.files && fileIn.files[0];
    if (!file) return;
    if (file.size > 150 * 1024) {
      toast('Pick an image under 150 KB — favicons and small PNGs work best');
      fileIn.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      iconData = String(reader.result || '');
      preview.textContent = '';
      preview.append(el('img', { src: iconData, alt: '' }));
    };
    reader.readAsDataURL(file);
  });
  const createBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Add bookmark');
  createBtn.addEventListener('click', async () => {
    const url = urlIn.value.trim();
    if (!/^https?:\/\//i.test(url)) {
      toast('Enter a full URL, starting with http:// or https://');
      urlIn.focus();
      return;
    }
    const bookmarks = [...savedConfig.bookmarks, {
      id: uid(),
      name: nameIn.value.trim().slice(0, 40),
      url,
      icon: iconData,
    }];
    if (await saveDashboards(currentDashboards(), bookmarks)) {
      toast('Bookmark added');
      render();
    }
  });

  const rows = savedConfig.bookmarks.map((bm) => {
    const dashSelect = el('select', { class: 'select', 'aria-label': 'Which tab to add it to' },
      ...dashboards.map((d) => el('option', { value: d.id }, d.name)));
    const addBtn = el('button', { type: 'button', class: 'btn head-btn' }, 'Add');
    addBtn.addEventListener('click', async () => {
      const dashId = dashSelect.value;
      const dash = currentDashboards().find((d) => d.id === dashId);
      if (dash && dash.layout.some((n) => n.id === `bm-${bm.id}`)) {
        toast('Already on that tab');
        return;
      }
      const next = currentDashboards().map((d) => {
        if (d.id !== dashId) return d;
        return { ...d, layout: placeInLayout(d.layout, `bm-${bm.id}`, BOOKMARK_SIZE) };
      });
      if (await saveDashboards(next)) {
        toast(`Added to ${(dashboards.find((d) => d.id === dashId) || {}).name || 'tab'}`);
      }
    });
    const delBtn = el('button', {
      type: 'button', class: 'req-btn decline', title: 'Delete bookmark',
      'aria-label': `Delete ${bm.name || 'bookmark'}`, html: ICONS.close,
    });
    delBtn.addEventListener('click', async () => {
      const bookmarks = savedConfig.bookmarks.filter((b) => b.id !== bm.id);
      if (await saveDashboards(currentDashboards(), bookmarks)) {
        toast('Bookmark deleted');
        render();
      }
    });
    return el('div', { class: 'task-row' },
      bm.icon
        ? el('img', { class: 'bm-thumb', src: bm.icon, alt: '' })
        : el('div', { class: 'bm-thumb bm-noicon' }, (bm.name || '?')[0]),
      el('div', { class: 'task-info' },
        el('div', { class: 'card-title' }, bm.name || bm.url),
        el('div', { class: 'card-sub' }, bm.url),
      ),
      dashSelect,
      addBtn,
      delBtn,
    );
  });

  container.append(
    el('div', { class: 'appearance-block' },
      el('h2', { class: 'appearance-h' }, 'Bookmarks'),
      el('p', { class: 'integrations-note' },
        'A bookmark is an icon-and-link tile you can place on any tab. It opens in a new browser tab.'),
      el('div', { class: 'task-list' },
        el('div', { class: 'widget-row' },
          el('div', { class: 'widget-row-head' },
            el('div', { class: 'field grow' }, el('label', {}, 'Name'), nameIn),
            el('div', { class: 'field grow' }, el('label', {}, 'URL'), urlIn),
          ),
          el('div', { class: 'widget-row-body' },
            preview,
            el('div', { class: 'field grow' }, el('label', {}, 'Icon (optional, under 150 KB)'), fileIn),
            createBtn,
          ),
        ),
        ...rows,
      ),
    ),
  );
}

function renderCardsTab(container) {
  const dashboards = currentDashboards();
  container.append(el('p', { class: 'integrations-note' },
    'Choose which tabs each card appears on — a card can live on several at once. Removing a card from every tab hides it.'));
  const rows = Object.entries(CARDS).map(([id, card]) => {
    const toggles = el('div', { class: 'tab-toggles' }, ...dashboards.map((d) => {
      const on = d.layout.some((n) => n.id === id);
      const btn = el('button', {
        type: 'button',
        class: 'seg-btn tab-toggle' + (on ? ' active' : ''),
        'aria-pressed': String(on),
      }, d.name);
      btn.addEventListener('click', async () => {
        const next = currentDashboards().map((dash) => {
          if (dash.id !== d.id) return dash;
          if (on) return { ...dash, layout: dash.layout.filter((n) => n.id !== id) };
          return { ...dash, layout: placeInLayout(dash.layout, id, DEFAULT_CARD_SIZE) };
        });
        if (await saveDashboards(next)) {
          toast(on ? `${card.title} removed from ${d.name}` : `${card.title} added to ${d.name}`);
          render();
        }
      });
      return btn;
    }));
    return el('div', { class: 'task-row' },
      el('div', { class: 'task-info' }, el('div', { class: 'card-title' }, card.title)),
      toggles,
    );
  });
  container.append(el('div', { class: 'task-list' }, ...rows));
}

function renderAppearanceTab(container) {
  const active = currentTheme();
  container.append(
    el('h2', { class: 'appearance-h' }, 'Theme'),
    el('p', { class: 'integrations-note' },
      'Themes restyle everything — dashboard, cards, and these settings pages. Picking one applies and saves it instantly.'),
    el('div', { class: 'themes' }, ...THEMES.map((t) => {
      const btn = el('button', {
        type: 'button',
        class: 'theme-card' + (t.id === active ? ' active' : ''),
        'aria-pressed': String(t.id === active),
      },
        el('div', { class: 'theme-preview', style: `background:${t.sw.bg}` },
          el('div', { class: 'tp-top', style: `background:${t.sw.surface}` },
            el('span', { class: 'tp-mark', style: `color:${t.sw.accent}` }, 'N')),
          el('div', { class: 'tp-card', style: `background:${t.sw.surface}` },
            el('span', { class: 'tp-line', style: `background:${t.sw.text}` }),
            el('span', { class: 'tp-line short', style: `background:${t.sw.muted}` }),
            el('span', { class: 'tp-prog', style: `background:${t.sw.accent}` }),
          ),
        ),
        el('div', { class: 'theme-name' }, t.name, t.id === 'canopy' ? el('span', { class: 'theme-default' }, 'default') : null),
        el('div', { class: 'theme-desc' }, t.desc),
        el('div', { class: 'theme-swatches' },
          ...Object.values(t.sw).map((c) => el('span', { class: 'swatch', style: `background:${c}` }))),
      );
      btn.addEventListener('click', () => selectTheme(t));
      return btn;
    })),
  );
  renderBackgroundSection(container);
  renderTopbarSection(container);
}

function renderSettings() {
  ensureDraft();
  const content = el('div', {});
  const tabButton = (id, label) => {
    const btn = el('button', {
      class: 'tab' + (settingsTab === id ? ' active' : ''),
      role: 'tab',
      'aria-selected': String(settingsTab === id),
    }, label);
    btn.addEventListener('click', () => {
      if (settingsTab === id) return;
      settingsTab = id;
      render();
    });
    return btn;
  };
  view.append(
    el('header', { class: 'settings-head' }, el('h1', {}, 'Settings')),
    el('div', { class: 'tabs', role: 'tablist' },
      tabButton('general', 'General'),
      tabButton('dashboard', 'Dashboard'),
      tabButton('cards', 'Cards'),
      tabButton('integrations', 'Integrations'),
      tabButton('widgets', 'Widgets'),
      tabButton('tasks', 'Tasks'),
      tabButton('appearance', 'Appearance'),
    ),
    content,
  );
  if (settingsTab === 'general') renderGeneralTab(content);
  else if (settingsTab === 'dashboard') renderDashboardTab(content);
  else if (settingsTab === 'cards') renderCardsTab(content);
  else if (settingsTab === 'tasks') renderTasksTab(content);
  else if (settingsTab === 'widgets') renderWidgetsTab(content);
  else if (settingsTab === 'appearance') renderAppearanceTab(content);
  else renderIntegrationsTab(content);
  updateSaveBar();
}

// ---------- dashboard ----------

// Kept lean on purpose: play decision, quality, audio language, subtitles. Nothing else.
function streamBadges(s) {
  const badges = [];
  const add = (cls, text, title, icon) => badges.push(
    chip(text, cls, { title, icon }),
  );

  if (s.transcodeDecision === 'transcode') add('bad', 'Transcode');
  else if (s.transcodeDecision === 'copy') add('warn', 'Direct Stream');
  else if (s.transcodeDecision) add('good', 'Direct Play');

  const res = s.streamResolution || s.resolution;
  if (res) add('', formatResolution(res), 'Video quality', ICONS.video);

  const audioLang = s.audioLanguageCode || s.audioLanguage;
  if (audioLang) {
    add('', audioLang.slice(0, 3).toUpperCase(), `Audio · ${s.audioLanguage || audioLang}`, ICONS.audio);
  }

  if (s.subtitleLanguage || s.subtitleCode) {
    const code = (s.subtitleCode || s.subtitleLanguage.slice(0, 3)).toUpperCase();
    add('', code, `Subtitles · ${s.subtitleLanguage || code}`, ICONS.cc);
  }
  return badges;
}

// List view: a state icon spanning both lines on the left, then two lines —
// title + chips up top; user · player, inline progress bar, and the clock below.
function progressBar(progress, { slim = false, glow = false, pct = false, extraClass = '', title = '' } = {}) {
  const p = Math.min(100, Math.max(0, progress));
  return el('div', {
    class: 'progressbar' + (slim ? ' slim' : '') + (extraClass ? ' ' + extraClass : ''),
    role: 'progressbar', 'aria-valuenow': p, 'aria-valuemin': '0', 'aria-valuemax': '100',
    ...(title ? { title } : {}),
  },
    el('div', { class: 'fill', style: `width:${p}%; background:${progressColor(p)}${glow ? `; box-shadow:${progressGlow(p)}` : ''}` }),
    pct ? el('span', { class: 'pct' }, `${Math.round(p)}%`) : null,
  );
}

function renderStream(s) {
  const stateCls = s.state === 'playing' ? 'good' : s.state === 'paused' ? '' : 'warn';
  const stateLabel = s.state ? s.state[0].toUpperCase() + s.state.slice(1) : 'Unknown';
  const stateIcon = s.state === 'paused' ? ICONS.pause : s.state === 'buffering' ? ICONS.buffering : ICONS.play;
  const title = s.mediaType === 'movie' && s.year ? `${s.title} (${s.year})` : s.title;
  return listRow({
    className: s.state === 'paused' ? 'paused' : '',
    lead: el('div', { class: 'stream-state ' + stateCls, html: stateIcon, role: 'img', title: stateLabel, 'aria-label': stateLabel }),
    title,
    titleRight: el('div', { class: 'chips' }, ...streamBadges(s)),
    subLeft: [
      s.user,
      el('span', { class: 'platform-ic', html: platformIcon(s), title: s.player || '' }),
    ],
    subCenter: progressBar(s.progress, { glow: true, pct: true }),
    subRight: el('span', { class: 'stream-time' }, `${formatClock(s.viewOffsetMs)} / ${formatClock(s.durationMs)}`),
  });
}

function renderStreamCompact(s) {
  const stateCls = s.state === 'playing' ? 'good' : s.state === 'paused' ? '' : 'warn';
  const tc = s.transcodeDecision === 'transcode' ? ['bad', 'TC', 'Transcode']
    : s.transcodeDecision === 'copy' ? ['warn', 'DS', 'Direct Stream']
    : s.transcodeDecision ? ['good', 'DP', 'Direct Play'] : null;
  return el('div', { class: 'stream compact' + (s.state === 'paused' ? ' paused' : '') },
    compactRow({
      lead: [
        el('span', { class: 'sdot ' + stateCls, title: s.state || '' }),
        el('span', { class: 'c-user' }, s.user),
      ],
      primary: s.title,
      primaryTitle: s.title,
      badges: [
        tc ? chip(tc[1], tc[0], { title: tc[2] }) : null,
        el('span', { class: 'c-pct' }, `${Math.round(s.progress)}%`),
      ],
    }),
    progressBar(s.progress, { slim: true }),
  );
}

function renderActiveStreamsBody() {
  const body = view.querySelector('[data-widget-body="activeStreams"]');
  if (!body) return;
  const compact = cardSetting('activeStreams', 'viewMode', 'list') === 'compact';
  body.classList.toggle('compact', compact);
  queueMicrotask(() => fitCardToContent('activeStreams'));
  const entry = lastData && lastData.activeStreams;
  body.textContent = '';

  if (!entry) {
    body.append(el('div', { class: 'widget-empty err' }, 'The NestX server is unreachable'));
    return;
  }
  if (!entry.ok && entry.error === 'notConfigured') {
    body.append(el('div', { class: 'widget-empty' },
      el('p', {}, 'Connect Tautulli to see who is watching.'),
      el('a', { class: 'btn', href: '#/settings' }, 'Open integrations'),
    ));
    return;
  }
  if (!entry.ok && entry.error === 'pending') {
    body.append(el('div', { class: 'widget-empty' }, 'Fetching…'));
    return;
  }
  if (!entry.ok) {
    body.append(el('div', { class: 'widget-empty err' }, entry.error));
    return;
  }
  const { sessions, streamCount, wanBandwidthKbps, lanBandwidthKbps } = entry.data;
  const count = view.querySelector('[data-widget-count="activeStreams"]');
  if (count) {
    count.textContent = '';
    if (streamCount) {
      count.append(
        el('span', { class: 'count-num' }, `${streamCount} stream${streamCount === 1 ? '' : 's'}`),
        el('span', { class: 'chip warn' }, `WAN ${((wanBandwidthKbps || 0) / 1000).toFixed(1)} Mbps`),
        el('span', { class: 'chip good' }, `LAN ${((lanBandwidthKbps || 0) / 1000).toFixed(1)} Mbps`),
      );
    }
  }
  if (!sessions.length) {
    body.append(el('div', { class: 'widget-empty' },
      el('div', { class: 'mini-nest', html: NEST_SVG }),
      'No active streams',
    ));
    return;
  }
  for (const s of sessions) body.append(compact ? renderStreamCompact(s) : renderStream(s));
}

const CARDS = {
  activeStreams: { title: 'Active streams', openSettings: openActiveStreamsSettings },
  recentlyAdded: { title: 'Recently added', openSettings: openRecentlyAddedSettings },
  watchHistory: { title: 'Watch history', openSettings: openWatchHistorySettings },
  jellyRequests: { title: 'Jelly requests', openSettings: openJellyRequestsSettings },
  downloads: { title: 'Downloads', openSettings: openDownloadsSettings },
  speedtests: { title: 'Speed tests', openSettings: openSpeedtestsSettings, headerAction: speedtestRunButton },
  calendar: { title: 'Calendar', openSettings: openCalendarSettings },
  indexers: { title: 'Indexers', openSettings: openIndexersSettings, headerAction: indexersTestButton },
  showcase: { title: 'Poster showcase', openSettings: openShowcaseSettings, refreshTask: 'calendar' },
};

// Header action buttons trigger real work in the source app, then pull the
// fresh result straight into the card.

function headerActionButton(label, busyLabel, onRun) {
  const btn = el('button', { type: 'button', class: 'btn head-btn' }, label);
  for (const evt of ['pointerdown', 'mousedown', 'touchstart']) {
    btn.addEventListener(evt, (e) => e.stopPropagation());
  }
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = busyLabel;
    try {
      await onRun();
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  });
  return btn;
}

function applyTaskResult(taskId, task) {
  if (!lastData || !task) return;
  task.interval = lastData[taskId] ? lastData[taskId].interval : undefined;
  lastData[taskId] = task;
}

function speedtestRunButton() {
  return headerActionButton('Run test', 'Running…', async () => {
    let resp;
    try {
      resp = await fetch('/api/speedtest/run', { method: 'POST' }).then((r) => r.json());
    } catch {
      resp = { ok: false, error: 'The NestX server is unreachable' };
    }
    if (resp.ok) {
      applyTaskResult('speedtests', resp.task);
      renderSpeedtestsBody();
      toast(resp.finished ? 'Speed test finished' : 'Test started — the result will appear shortly');
    } else {
      toast(resp.error || 'Could not run the speed test');
    }
  });
}

function indexersTestButton() {
  return headerActionButton('Test', 'Testing…', async () => {
    let resp;
    try {
      resp = await fetch('/api/indexers/testall', { method: 'POST' }).then((r) => r.json());
    } catch {
      resp = { ok: false, error: 'The NestX server is unreachable' };
    }
    if (resp.ok) {
      applyTaskResult('indexers', resp.task);
      renderIndexersBody();
      toast(resp.failures ? `${resp.failures} indexer${resp.failures === 1 ? '' : 's'} failed the test` : 'All indexers passed');
    } else {
      toast(resp.error || 'Could not test the indexers');
    }
  });
}

function cardWidget(pos) {
  const card = CARDS[pos.id];
  const refreshBtn = el('button', {
    type: 'button',
    class: 'input-btn widget-act act-1',
    title: 'Refresh now',
    'aria-label': 'Refresh now',
    html: ICONS.refresh,
  });
  const gearBtn = el('button', {
    type: 'button',
    class: 'input-btn widget-act act-2',
    title: 'Card settings',
    'aria-label': 'Card settings',
    html: ICONS.gear,
    onclick: card.openSettings,
  });
  const removeBtn = el('button', {
    type: 'button',
    class: 'input-btn widget-act act-3',
    title: 'Remove from this tab',
    'aria-label': `Remove ${card.title} from this tab`,
    html: ICONS.close,
  });
  removeBtn.addEventListener('click', () => {
    const itemEl = removeBtn.closest('.grid-stack-item');
    if (!grid || !itemEl) return;
    grid.removeWidget(itemEl);
    queueLayoutSave();
    toast('Card removed — bring it back in Settings → Cards');
  });
  // keep clicks on the buttons from starting a grid drag (the head is the handle)
  for (const evt of ['pointerdown', 'mousedown', 'touchstart']) {
    refreshBtn.addEventListener(evt, (e) => e.stopPropagation());
    gearBtn.addEventListener(evt, (e) => e.stopPropagation());
    removeBtn.addEventListener(evt, (e) => e.stopPropagation());
  }
  refreshBtn.addEventListener('click', async () => {
    refreshBtn.disabled = true;
    try {
      await fetch(`/api/tasks/${card.refreshTask || pos.id}/run`, { method: 'POST' });
      await refreshData();
    } finally {
      refreshBtn.disabled = false;
    }
  });

  return el('div', {
    class: 'grid-stack-item',
    'gs-id': pos.id,
    'gs-x': pos.x, 'gs-y': pos.y, 'gs-w': pos.w, 'gs-h': pos.h,
    'gs-min-w': '2', 'gs-min-h': '95',
  },
    el('div', { class: 'grid-stack-item-content widget' },
      el('div', { class: 'widget-head drag-handle' },
        el('span', { class: 'widget-title' }, card.title),
        el('span', { class: 'widget-count', 'data-widget-count': pos.id }),
        el('span', { class: 'widget-spacer' }),
        card.headerAction ? card.headerAction() : null,
        refreshBtn,
        gearBtn,
        removeBtn,
      ),
      el('div', { class: 'widget-body', 'data-widget-body': pos.id },
        el('div', { class: 'widget-empty' }, 'Fetching…'),
      ),
    ),
  );
}

// ---------- bookmark tiles ----------

function bookmarkTile(pos, bm) {
  const removeBtn = el('button', {
    type: 'button',
    class: 'input-btn widget-act act-3 bm-remove',
    title: 'Remove from this tab',
    'aria-label': `Remove ${bm.name || 'bookmark'} from this tab`,
    html: ICONS.close,
  });
  for (const evt of ['pointerdown', 'mousedown', 'touchstart']) {
    removeBtn.addEventListener(evt, (e) => e.stopPropagation());
  }
  removeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const itemEl = removeBtn.closest('.grid-stack-item');
    if (!grid || !itemEl) return;
    grid.removeWidget(itemEl);
    queueLayoutSave();
    toast('Removed from this tab — the bookmark stays in Settings → Dashboard');
  });

  const open = () => { if (!editMode) window.open(bm.url, '_blank', 'noopener'); };
  const tile = el('div', {
    class: 'grid-stack-item-content widget bm-tile drag-handle',
    role: 'link',
    tabindex: '0',
    title: bm.url,
    onclick: open,
  },
    bm.icon
      ? el('img', { class: 'bm-icon', src: bm.icon, alt: '', draggable: 'false' })
      : el('div', { class: 'bm-noicon' }, (bm.name || '?')[0]),
    el('span', { class: 'bm-name' }, bm.name || bm.url),
    removeBtn,
  );
  tile.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });

  return el('div', {
    class: 'grid-stack-item',
    'gs-id': `bm-${bm.id}`,
    'gs-x': pos.x, 'gs-y': pos.y, 'gs-w': pos.w, 'gs-h': pos.h,
    'gs-min-w': '1', 'gs-min-h': '95',
  }, tile);
}

// ---------- recently added card ----------

// Momentum drag-scroll for the poster strip: 1:1 tracking while held, then an
// iOS-style glide — velocity measured over the last ~80ms of movement, decayed
// exponentially in real time, so a flick sails and eases out instead of stalling.
function enableDragScroll(strip) {
  let down = false;
  let dragging = false;
  let startX = 0;
  let startScroll = 0;
  let velocity = 0; // px/sec
  let raf = null;
  const samples = [];

  const stopGlide = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = null;
  };

  strip.addEventListener('pointerdown', (e) => {
    down = true;
    dragging = false;
    startX = e.clientX;
    startScroll = strip.scrollLeft;
    samples.length = 0;
    samples.push({ x: e.clientX, t: performance.now() });
    stopGlide();
  });

  strip.addEventListener('pointermove', (e) => {
    if (!down) return;
    const dx = e.clientX - startX;
    if (!dragging) {
      if (Math.abs(dx) < 4) return;
      dragging = true;
      strip.classList.add('dragging');
      strip.setPointerCapture(e.pointerId);
    }
    strip.scrollLeft = startScroll - dx;
    const now = performance.now();
    samples.push({ x: e.clientX, t: now });
    while (samples.length > 2 && now - samples[0].t > 80) samples.shift();
  });

  const release = () => {
    if (!down) return;
    down = false;
    if (!dragging) return;
    strip.classList.remove('dragging');
    const first = samples[0];
    const last = samples[samples.length - 1];
    const dt = last.t - first.t;
    if (samples.length < 2 || dt <= 0) return;
    velocity = ((last.x - first.x) / dt) * 1000;
    let prev = performance.now();
    const glide = (now) => {
      const elapsed = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      strip.scrollLeft -= velocity * elapsed;
      velocity *= Math.exp(-elapsed / 0.45);
      if (Math.abs(velocity) > 15) raf = requestAnimationFrame(glide);
      else raf = null;
    };
    raf = requestAnimationFrame(glide);
  };

  strip.addEventListener('pointerup', release);
  strip.addEventListener('pointercancel', release);
  strip.addEventListener('wheel', stopGlide, { passive: true });
}

function artUrl(thumb, w, h) {
  return `/api/art?img=${encodeURIComponent(thumb)}&w=${w}&h=${h}`;
}

function renderRecentRow(item) {
  return listRow({
    thumbUrl: item.thumb ? artUrl(item.thumb, 80, 120) : null,
    fallbackChar: (item.title || '?')[0],
    title: item.title,
    titleRight: chip(MEDIA_TYPE_LABELS[item.mediaType] || item.mediaType),
    subLeft: item.sub || '',
    subRight: agoChip(item.addedAt),
  });
}

function renderRecentPoster(item) {
  const art = item.thumb
    ? el('img', { src: artUrl(item.thumb, 240, 360), alt: '', loading: 'lazy', draggable: 'false' })
    : el('div', { class: 'ra-noart' }, item.title[0] || '?');
  return el('div', { class: 'ra-poster', title: `${item.title}${item.sub ? ' · ' + item.sub : ''}` },
    art,
    el('span', { class: 'ra-when' }, formatAgo(item.addedAt)),
  );
}

let recentSig = null;

function renderRecentlyAddedBody() {
  const body = view.querySelector('[data-widget-body="recentlyAdded"]');
  if (!body) { recentSig = null; return; }
  const count = view.querySelector('[data-widget-count="recentlyAdded"]');
  const entry = lastData && lastData.recentlyAdded;
  const viewMode = cardSetting('recentlyAdded', 'viewMode', 'posters');

  body.classList.toggle('fit', cardSetting('recentlyAdded', 'fitContent', false) === true);
  queueMicrotask(() => fitCardToContent('recentlyAdded'));

  // skip the rebuild when nothing changed, so a browsing scroll position survives polling
  const sig = JSON.stringify([viewMode, entry && entry.ok, entry && entry.error,
    entry && entry.ok ? entry.data.items.map((i) => i.id) : null]);
  if (sig === recentSig) return;
  const oldStrip = body.querySelector('.ra-strip');
  const keepScroll = oldStrip ? oldStrip.scrollLeft : 0;
  recentSig = sig;
  body.textContent = '';

  if (!entry) {
    body.append(el('div', { class: 'widget-empty err' }, 'The NestX server is unreachable'));
    return;
  }
  if (!entry.ok && entry.error === 'notConfigured') {
    body.append(el('div', { class: 'widget-empty' },
      el('p', {}, 'Connect Tautulli to see what just landed.'),
      el('a', { class: 'btn', href: '#/settings' }, 'Open integrations'),
    ));
    return;
  }
  if (!entry.ok && entry.error === 'pending') {
    body.append(el('div', { class: 'widget-empty' }, 'Fetching…'));
    return;
  }
  if (!entry.ok) {
    body.append(el('div', { class: 'widget-empty err' }, entry.error));
    return;
  }
  const { items } = entry.data;
  if (count) count.textContent = items.length ? `${items.length} items` : '';
  if (!items.length) {
    body.append(el('div', { class: 'widget-empty' },
      el('div', { class: 'mini-nest', html: NEST_SVG }),
      'Nothing new in the nest',
    ));
    return;
  }
  if (viewMode === 'list') {
    body.classList.remove('compact', 'ra-mode');
    for (const item of items) body.append(renderRecentRow(item));
  } else {
    body.classList.remove('compact');
    body.classList.add('ra-mode');
    body.append(posterStrip(items, keepScroll, renderRecentPoster));
  }
}

// ---------- shared card view components ----------
// Every card view is assembled from these four modes (List, Compact, Posters,
// Showcase). Structure is documented in the "NestX Card Anatomy" artifact —
// keep them in sync.

const nodes = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

// Canonical badge. tone: '' | 'good' | 'warn' | 'bad'; opts: { icon, title }.
function chip(text, tone = '', opts = {}) {
  return el('span', {
    class: 'chip' + (tone ? ' ' + tone : '') + (opts.icon ? ' icon' : ''),
    ...(opts.title ? { title: opts.title } : {}),
  },
    opts.icon ? el('span', { class: 'chip-ic', html: opts.icon }) : null,
    text,
  );
}

// List mode: two lines with an optional lead element spanning both.
// lead (image / date badge / state icon) | primary text + trailing badges
//                                        | secondary text + optional center + trailing badges
function listRow({ thumbUrl, fallbackChar, lead, className, title, titleRight, subLeft, subCenter, subRight }) {
  const art = lead
    || (thumbUrl ? el('img', { class: 'wh-thumb', src: thumbUrl, alt: '', loading: 'lazy', draggable: 'false' })
      : fallbackChar ? el('div', { class: 'wh-noart' }, fallbackChar) : null);
  return el('div', { class: 'wh-row' + (className ? ' ' + className : '') },
    art,
    el('div', { class: 'wh-main' },
      el('div', { class: 'wh-top' },
        el('span', { class: 'wh-title', title }, title),
        ...nodes(titleRight).filter(Boolean),
      ),
      el('div', { class: 'wh-sub' },
        el('span', { class: 'wh-user' }, ...nodes(subLeft)),
        subCenter || el('span', { class: 'wh-flex' }),
        ...nodes(subRight).filter(Boolean),
      ),
    ),
  );
}

// Compact mode: one line.
// lead(s) | primary (flexes + truncates) | optional center | trailing badges
function compactRow({ lead, className, primary, primaryTitle, center, badges }) {
  return el('div', { class: 'c-row wh-chips' + (className ? ' ' + className : '') },
    ...nodes(lead).filter(Boolean),
    el('span', { class: 'c-title', title: primaryTitle || '' }, ...nodes(primary)),
    center || null,
    ...nodes(badges).filter(Boolean),
  );
}

// Posters mode: a momentum drag-strip of 2:3 artwork tiles.
function posterStrip(items, keepScroll, tileFn) {
  const strip = el('div', { class: 'ra-strip' }, ...items.map(tileFn));
  enableDragScroll(strip);
  strip.scrollLeft = keepScroll;
  return strip;
}

function agoChip(ts) {
  return chip(formatAgo(ts));
}

// Renders the shared unreachable / not-configured / fetching / error states.
// Returns true when it handled the body; renderers continue only on false.
function renderCardStates(body, entry, connectText) {
  if (!entry) {
    body.append(el('div', { class: 'widget-empty err' }, 'The NestX server is unreachable'));
    return true;
  }
  if (!entry.ok && entry.error === 'notConfigured') {
    body.append(el('div', { class: 'widget-empty' },
      el('p', {}, connectText),
      el('a', { class: 'btn', href: '#/settings' }, 'Open integrations'),
    ));
    return true;
  }
  if (!entry.ok && entry.error === 'pending') {
    body.append(el('div', { class: 'widget-empty' }, 'Fetching…'));
    return true;
  }
  if (!entry.ok) {
    body.append(el('div', { class: 'widget-empty err' }, entry.error));
    return true;
  }
  return false;
}

function emptyNest(text) {
  return el('div', { class: 'widget-empty' }, el('div', { class: 'mini-nest', html: NEST_SVG }), text);
}

function formatSizeMb(mb) {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}

function formatMbps(mbps) {
  return mbps >= 100 ? String(Math.round(mbps)) : mbps.toFixed(1);
}


// ---------- watch history card ----------

function decisionChip(decision) {
  if (decision === 'transcode') return chip('Transcode', 'bad');
  if (decision === 'copy') return chip('Direct Stream', 'warn');
  if (decision) return chip('Direct Play', 'good');
  return null;
}

function renderHistoryRow(item) {
  return listRow({
    thumbUrl: item.thumb ? artUrl(item.thumb, 80, 120) : null,
    fallbackChar: item.title[0],
    title: item.title,
    titleRight: decisionChip(item.transcodeDecision),
    subLeft: item.user,
    subCenter: progressBar(item.percent, { slim: true, title: `${Math.round(item.percent)}% watched` }),
    subRight: agoChip(item.watchedAt),
  });
}

let historySig = null;

function renderWatchHistoryBody() {
  const body = view.querySelector('[data-widget-body="watchHistory"]');
  if (!body) { historySig = null; return; }
  const count = view.querySelector('[data-widget-count="watchHistory"]');
  const entry = lastData && lastData.watchHistory;
  const viewMode = cardSetting('watchHistory', 'viewMode', 'list');

  body.classList.toggle('fit', cardSetting('watchHistory', 'fitContent', false) === true);
  queueMicrotask(() => fitCardToContent('watchHistory'));

  const sig = JSON.stringify([viewMode, entry && entry.ok, entry && entry.error,
    entry && entry.ok ? entry.data.items.map((i) => i.id) : null]);
  if (sig === historySig) return;
  const oldStrip = body.querySelector('.ra-strip');
  const keepScroll = oldStrip ? oldStrip.scrollLeft : 0;
  historySig = sig;
  body.textContent = '';

  if (!entry) {
    body.append(el('div', { class: 'widget-empty err' }, 'The NestX server is unreachable'));
    return;
  }
  if (!entry.ok && entry.error === 'notConfigured') {
    body.append(el('div', { class: 'widget-empty' },
      el('p', {}, 'Connect Tautulli to see what was watched.'),
      el('a', { class: 'btn', href: '#/settings' }, 'Open integrations'),
    ));
    return;
  }
  if (!entry.ok && entry.error === 'pending') {
    body.append(el('div', { class: 'widget-empty' }, 'Fetching…'));
    return;
  }
  if (!entry.ok) {
    body.append(el('div', { class: 'widget-empty err' }, entry.error));
    return;
  }
  const { items } = entry.data;
  if (count) count.textContent = items.length ? `${items.length} plays` : '';
  if (!items.length) {
    body.append(el('div', { class: 'widget-empty' },
      el('div', { class: 'mini-nest', html: NEST_SVG }),
      'Nothing watched yet',
    ));
    return;
  }
  if (viewMode === 'posters') {
    body.classList.add('ra-mode');
    body.append(posterStrip(items, keepScroll, (i) => renderRecentPoster({
      thumb: i.thumb, title: i.title, sub: i.user, addedAt: i.watchedAt, mediaType: i.mediaType,
    })));
  } else {
    body.classList.remove('ra-mode');
    for (const item of items) body.append(renderHistoryRow(item));
  }
}

// ---------- jelly requests card ----------

const REQUEST_BADGES = {
  available: ['good', 'Available'],
  partial: ['good', 'Partial'],
  processing: ['warn', 'Processing'],
  approved: ['good', 'Approved'],
  declined: ['bad', 'Rejected'],
  pending: ['warn', 'Pending'],
};

async function actOnRequest(item, action, buttons) {
  buttons.forEach((b) => { b.disabled = true; });
  let resp;
  try {
    resp = await fetch(`/api/requests/${item.id}/${action}`, { method: 'POST' }).then((r) => r.json());
  } catch {
    resp = { ok: false, error: 'The NestX server is unreachable' };
  }
  if (resp.ok) {
    if (lastData && lastData.jellyRequests) {
      resp.task.interval = lastData.jellyRequests.interval;
      lastData.jellyRequests = resp.task;
    }
    renderJellyRequestsBody();
    toast(action === 'approve' ? 'Request approved' : 'Request rejected');
  } else {
    buttons.forEach((b) => { b.disabled = false; });
    toast(resp.error || 'Could not update the request');
  }
}

function requestActions(item) {
  const approve = el('button', { type: 'button', class: 'req-btn approve', title: 'Approve', 'aria-label': `Approve ${item.title}`, html: ICONS.check });
  const decline = el('button', { type: 'button', class: 'req-btn decline', title: 'Reject', 'aria-label': `Reject ${item.title}`, html: ICONS.close });
  const buttons = [approve, decline];
  approve.addEventListener('click', () => actOnRequest(item, 'approve', buttons));
  decline.addEventListener('click', () => actOnRequest(item, 'decline', buttons));
  return el('div', { class: 'req-actions' }, approve, decline);
}

function renderRequestRow(item) {
  const [badgeCls, badgeText] = REQUEST_BADGES[item.status] || REQUEST_BADGES.pending;
  return listRow({
    thumbUrl: item.posterPath ? `https://image.tmdb.org/t/p/w185${item.posterPath}` : null,
    fallbackChar: item.title[0],
    title: item.year ? `${item.title} (${item.year})` : item.title,
    titleRight: chip(badgeText, badgeCls),
    subLeft: item.user,
    subRight: [
      item.status === 'pending' ? requestActions(item) : null,
      agoChip(item.requestedAt),
    ],
  });
}

let requestsSig = null;

function renderJellyRequestsBody() {
  const body = view.querySelector('[data-widget-body="jellyRequests"]');
  if (!body) { requestsSig = null; return; }
  const count = view.querySelector('[data-widget-count="jellyRequests"]');
  const entry = lastData && lastData.jellyRequests;

  body.classList.toggle('fit', cardSetting('jellyRequests', 'fitContent', false) === true);
  queueMicrotask(() => fitCardToContent('jellyRequests'));

  const sig = JSON.stringify([entry && entry.ok, entry && entry.error,
    entry && entry.ok ? entry.data.items.map((i) => `${i.id}:${i.status}`) : null]);
  if (sig === requestsSig) return;
  requestsSig = sig;
  body.textContent = '';

  if (!entry) {
    body.append(el('div', { class: 'widget-empty err' }, 'The NestX server is unreachable'));
    return;
  }
  if (!entry.ok && entry.error === 'notConfigured') {
    body.append(el('div', { class: 'widget-empty' },
      el('p', {}, 'Connect Seerr to manage requests from here.'),
      el('a', { class: 'btn', href: '#/settings' }, 'Open integrations'),
    ));
    return;
  }
  if (!entry.ok && entry.error === 'pending') {
    body.append(el('div', { class: 'widget-empty' }, 'Fetching…'));
    return;
  }
  if (!entry.ok) {
    body.append(el('div', { class: 'widget-empty err' }, entry.error));
    return;
  }
  const { items } = entry.data;
  if (count) {
    count.textContent = '';
    if (items.length) {
      count.append(`${items.length} requests`);
      const pending = items.filter((i) => i.status === 'pending').length;
      if (pending) count.append(el('span', { class: 'chip warn' }, `${pending} pending`));
    }
  }
  if (!items.length) {
    body.append(el('div', { class: 'widget-empty' },
      el('div', { class: 'mini-nest', html: NEST_SVG }),
      'No requests yet',
    ));
    return;
  }
  for (const item of items) body.append(renderRequestRow(item));
}

// ---------- downloads card ----------

const DOWNLOAD_STATUS_CLS = { Downloading: 'good', Paused: 'warn' };

function renderDownloadRow(item) {
  return listRow({
    title: item.name,
    titleRight: chip(item.status, DOWNLOAD_STATUS_CLS[item.status] || ''),
    subLeft: `${formatSizeMb(item.sizeMb - item.leftMb)} of ${formatSizeMb(item.sizeMb)}${item.category ? ` · ${item.category}` : ''}`,
    subCenter: progressBar(item.percent, { slim: true, title: `${Math.round(item.percent)}%` }),
    subRight: item.timeleft ? chip(item.timeleft) : null,
  });
}

function renderDownloadRowCompact(item) {
  return compactRow({
    primary: item.name,
    primaryTitle: item.name,
    center: progressBar(item.percent, { slim: true, extraClass: 'dl-bar', title: `${Math.round(item.percent)}%` }),
    badges: [
      el('span', { class: 'c-pct' }, `${Math.round(item.percent)}%`),
      item.timeleft ? chip(item.timeleft) : null,
    ],
  });
}

let downloadsSig = null;

function renderDownloadsBody() {
  const body = view.querySelector('[data-widget-body="downloads"]');
  if (!body) { downloadsSig = null; return; }
  const count = view.querySelector('[data-widget-count="downloads"]');
  const entry = lastData && lastData.downloads;
  const viewMode = cardSetting('downloads', 'viewMode', 'list');

  body.classList.toggle('fit', cardSetting('downloads', 'fitContent', false) === true);
  queueMicrotask(() => fitCardToContent('downloads'));

  const sig = JSON.stringify([viewMode, entry && entry.ok, entry && entry.error,
    entry && entry.ok ? [entry.data.speedKbps, entry.data.items.map((i) => `${i.id}:${i.percent}:${i.status}`)] : null]);
  if (sig === downloadsSig) return;
  downloadsSig = sig;
  body.textContent = '';

  if (renderCardStates(body, entry, 'Connect SABnzbd to watch your downloads.')) return;

  const { items, speedKbps, paused } = entry.data;
  if (count) {
    count.textContent = '';
    if (items.length) {
      count.append(`${items.length} in queue`);
      if (paused) count.append(el('span', { class: 'chip warn' }, 'Paused'));
      else if (speedKbps) count.append(el('span', { class: 'chip good' }, `${(speedKbps / 1024).toFixed(1)} MB/s`));
    }
  }
  if (!items.length) {
    body.append(emptyNest('The queue is empty'));
    return;
  }
  for (const item of items) {
    body.append(viewMode === 'compact' ? renderDownloadRowCompact(item) : renderDownloadRow(item));
  }
}

// ---------- speed tests card ----------

function speedSummary(item) {
  return `↓ ${formatMbps(item.downloadMbps)} · ↑ ${formatMbps(item.uploadMbps)} Mbps`;
}

function speedTitle(item) {
  return item.failed ? 'Test failed' : speedSummary(item);
}

function pingChip(item) {
  if (item.failed) return chip('Failed', 'bad');
  return chip(`${item.ping} ms`);
}

function renderSpeedtestRow(item) {
  return listRow({
    title: speedTitle(item),
    titleRight: pingChip(item),
    subLeft: item.server || 'Speed test',
    subRight: agoChip(item.when),
  });
}

function renderSpeedtestRowCompact(item) {
  return compactRow({
    primary: speedTitle(item),
    primaryTitle: item.server || '',
    badges: [pingChip(item), agoChip(item.when)],
  });
}

let speedtestsSig = null;

function renderSpeedtestsBody() {
  const body = view.querySelector('[data-widget-body="speedtests"]');
  if (!body) { speedtestsSig = null; return; }
  const count = view.querySelector('[data-widget-count="speedtests"]');
  const entry = lastData && lastData.speedtests;
  const viewMode = cardSetting('speedtests', 'viewMode', 'list');

  body.classList.toggle('fit', cardSetting('speedtests', 'fitContent', false) === true);
  queueMicrotask(() => fitCardToContent('speedtests'));

  const sig = JSON.stringify([viewMode, entry && entry.ok, entry && entry.error,
    entry && entry.ok ? entry.data.items.map((i) => i.id) : null]);
  if (sig === speedtestsSig) return;
  speedtestsSig = sig;
  body.textContent = '';

  if (renderCardStates(body, entry, 'Connect Speedtest Tracker (with an API token) to see results.')) return;

  const { items } = entry.data;
  if (count) {
    count.textContent = '';
    const latest = items.find((i) => !i.failed);
    if (latest) {
      count.append(
        el('span', { class: 'chip good' }, `↓ ${formatMbps(latest.downloadMbps)} Mbps`),
        el('span', { class: 'chip warn' }, `↑ ${formatMbps(latest.uploadMbps)} Mbps`),
      );
    } else if (items.length) {
      count.append(el('span', { class: 'chip bad' }, 'Last test failed'));
    }
  }
  if (!items.length) {
    body.append(emptyNest('No speed tests yet'));
    return;
  }
  for (const item of items) {
    body.append(viewMode === 'compact' ? renderSpeedtestRowCompact(item) : renderSpeedtestRow(item));
  }
}

// ---------- calendar card ----------

const CAL_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const CAL_DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

function calendarDateBadge(when) {
  const d = new Date(when);
  return el('div', { class: 'cal-date', title: d.toLocaleDateString() },
    el('span', { class: 'cal-month' }, CAL_MONTHS[d.getMonth()]),
    el('span', { class: 'cal-day' }, String(d.getDate())),
    el('span', { class: 'cal-dow' }, CAL_DAYS[d.getDay()]),
  );
}

function renderCalendarRow(item) {
  const icon = item.mediaType === 'movie' ? ICONS.film : ICONS.pTv;
  const label = item.mediaType === 'movie' ? 'Movie' : 'Series';
  return listRow({
    lead: calendarDateBadge(item.when),
    title: item.title,
    titleRight: chip('', '', { icon, title: label }),
    subLeft: item.info,
    subRight: chip(new Date(item.when).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
  });
}

// ---------- indexers card ----------

function indexerStatusChip(item) {
  if (!item.enabled) return chip('Disabled');
  if (item.failing) return chip('Failing', 'bad');
  return chip('OK', 'good');
}

function renderIndexerRow(item) {
  return compactRow({
    className: item.enabled ? '' : 'dimmed',
    primary: item.name,
    primaryTitle: item.privacy || '',
    badges: [
      item.grabs != null
        ? chip(`${item.grabs} grabs`, '', { title: item.queries != null ? `${item.queries} queries` : '' })
        : null,
      item.protocol ? chip(item.protocol) : null,
      indexerStatusChip(item),
    ],
  });
}

let indexersSig = null;

function renderIndexersBody() {
  const body = view.querySelector('[data-widget-body="indexers"]');
  if (!body) { indexersSig = null; return; }
  const count = view.querySelector('[data-widget-count="indexers"]');
  const entry = lastData && lastData.indexers;

  body.classList.toggle('fit', cardSetting('indexers', 'fitContent', false) === true);
  queueMicrotask(() => fitCardToContent('indexers'));

  const sig = JSON.stringify([entry && entry.ok, entry && entry.error,
    entry && entry.ok ? entry.data.items.map((i) => `${i.id}:${i.enabled}:${i.failing}:${i.grabs}`) : null]);
  if (sig === indexersSig) return;
  indexersSig = sig;
  body.textContent = '';

  if (renderCardStates(body, entry, 'Connect Prowlarr to watch indexer health.')) return;

  const { items } = entry.data;
  if (count) {
    count.textContent = '';
    if (items.length) {
      count.append(`${items.length} indexers`);
      const failing = items.filter((i) => i.failing).length;
      if (failing) count.append(el('span', { class: 'chip bad' }, `${failing} failing`));
    }
  }
  if (!items.length) {
    body.append(emptyNest('No indexers configured'));
    return;
  }
  for (const item of items) body.append(renderIndexerRow(item));
}

let calendarSig = null;

function renderCalendarBody() {
  const body = view.querySelector('[data-widget-body="calendar"]');
  if (!body) { calendarSig = null; return; }
  const count = view.querySelector('[data-widget-count="calendar"]');
  const entry = lastData && lastData.calendar;

  body.classList.toggle('fit', cardSetting('calendar', 'fitContent', false) === true);
  queueMicrotask(() => fitCardToContent('calendar'));

  const lookAhead = cardSetting('calendar', 'lookAhead', 14);
  const sig = JSON.stringify([lookAhead, entry && entry.ok, entry && entry.error,
    entry && entry.ok ? entry.data.items.map((i) => i.id) : null]);
  if (sig === calendarSig) return;
  calendarSig = sig;
  body.textContent = '';

  if (renderCardStates(body, entry, 'Connect Radarr or Sonarr to see upcoming releases.')) return;

  const { items } = entry.data;
  if (count) count.textContent = items.length ? `next ${lookAhead} days` : '';
  if (!items.length) {
    body.append(emptyNest(`Nothing scheduled in the next ${lookAhead} days`));
    return;
  }
  for (const item of items) body.append(renderCalendarRow(item));
}

// ---------- poster showcase card ----------
// No task of its own: pinned streams come from activeStreams data, upcoming
// releases from the calendar task. A client-side timer rotates the slides.

let showcaseTimer = null;
let showcaseSlides = [];
let showcaseIndex = 0;
let showcaseSig = null;

function showcaseSlideEl(s) {
  return el('div', { class: 'sc-slide' },
    el('div', { class: 'sc-img', style: s.poster ? `background-image:url("${s.poster.replace(/["\\\n]/g, encodeURIComponent)}")` : '' }),
    el('div', { class: 'sc-info' },
      el('div', { class: 'sc-title' }, s.title),
      el('div', { class: 'sc-sub' }, s.sub),
      s.progress != null
        ? el('div', { class: 'progressbar slim sc-progress' },
            el('div', { class: 'fill', style: `width:${s.progress}%; background:${progressColor(s.progress)}` }))
        : null,
    ),
  );
}

function advanceShowcase() {
  const stage = view.querySelector('[data-widget-body="showcase"] .sc-stage');
  if (!stage || showcaseSlides.length < 2) return;
  showcaseIndex = (showcaseIndex + 1) % showcaseSlides.length;
  const next = showcaseSlideEl(showcaseSlides[showcaseIndex]);
  next.classList.add('sc-enter');
  const prev = stage.querySelector('.sc-slide:not(.sc-enter)');
  stage.append(next);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    next.classList.remove('sc-enter');
    if (prev) prev.classList.add('sc-exit');
  }));
  setTimeout(() => { if (prev) prev.remove(); }, 800);
}

function buildShowcaseSlides() {
  const pin = cardSetting('showcase', 'pinStreams', true) === true;
  if (pin && lastData && lastData.activeStreams && lastData.activeStreams.ok) {
    const sessions = lastData.activeStreams.data.sessions.filter((s) => s.thumb);
    if (sessions.length) {
      return sessions.map((s) => ({
        key: `st-${s.id}`,
        poster: artUrl(s.thumb, 400, 600),
        title: s.mediaType === 'movie' && s.year ? `${s.title} (${s.year})` : s.title,
        sub: `${s.user} · ${s.state === 'paused' ? 'Paused' : 'Playing'}`,
        progress: Math.min(100, Math.max(0, s.progress)),
      }));
    }
  }
  const cal = lastData && lastData.calendar;
  if (!cal || !cal.ok) return null; // let the state gate handle it
  return cal.data.items.filter((i) => i.poster).slice(0, 15).map((i) => ({
    key: i.id,
    poster: i.poster,
    title: i.title,
    sub: `${i.info} · ${new Date(i.when).toLocaleDateString([], { month: 'short', day: 'numeric' })}`,
    progress: null,
  }));
}

function renderShowcaseBody() {
  const body = view.querySelector('[data-widget-body="showcase"]');
  if (!body) {
    showcaseSig = null;
    clearInterval(showcaseTimer);
    showcaseTimer = null;
    return;
  }
  body.classList.add('sc-body');
  const rotate = cardSetting('showcase', 'rotate', 10);
  const transition = cardSetting('showcase', 'transition', 'fade');
  const slides = buildShowcaseSlides();

  const sig = JSON.stringify([rotate, transition, slides && slides.map((s) => s.key)]);
  if (sig === showcaseSig) {
    if (slides) showcaseSlides = slides; // keep progress fresh for upcoming rotations
    return;
  }
  showcaseSig = sig;
  clearInterval(showcaseTimer);
  showcaseTimer = null;
  body.textContent = '';

  if (slides === null) {
    if (renderCardStates(body, lastData && lastData.calendar, 'Connect Radarr or Sonarr to see upcoming posters.')) return;
  }
  if (!slides || !slides.length) {
    body.append(emptyNest('No posters to show yet'));
    return;
  }

  showcaseSlides = slides;
  showcaseIndex = 0;
  const stage = el('div', { class: 'sc-stage', 'data-effect': transition });
  stage.append(showcaseSlideEl(slides[0]));
  body.append(stage);
  if (slides.length > 1) showcaseTimer = setInterval(advanceShowcase, Math.max(3, rotate) * 1000);
}

async function refreshData() {
  try {
    const res = await fetch('/api/data');
    const body = res.ok ? await res.json() : null;
    // the task map sits under tasks, beside the section revisions
    lastData = body && body.tasks ? body.tasks : null;
  } catch {
    lastData = null;
  }
  renderAllCardBodies();
  updateWeatherWidget();
}

function renderAllCardBodies() {
  renderActiveStreamsBody();
  renderRecentlyAddedBody();
  renderWatchHistoryBody();
  renderJellyRequestsBody();
  renderDownloadsBody();
  renderSpeedtestsBody();
  renderCalendarBody();
  renderIndexersBody();
  renderShowcaseBody();
}

// The layout is serialized at change time (keyed by dashboard id) and only the
// POST is debounced — so a quick tab switch can't save one tab's grid into
// another tab's slot, and flushLayoutSave() can fire pending edits on navigation.
let pendingLayout = null;

function captureLayout() {
  // don't persist the squashed single-column phone layout
  if (!grid || grid.getColumn() !== GRID_COLUMNS) return;
  pendingLayout = {
    dashId: activeDashboard().id,
    layout: grid.save(false).map((n) => ({
      id: n.id, x: n.x || 0, y: n.y || 0, w: n.w || 1, h: n.h || 1,
    })),
  };
}

function queueLayoutSave() {
  captureLayout();
  clearTimeout(layoutSaveTimer);
  layoutSaveTimer = setTimeout(flushLayoutSave, 600);
}

async function flushLayoutSave() {
  clearTimeout(layoutSaveTimer);
  if (!pendingLayout) return;
  const { dashId, layout } = pendingLayout;
  pendingLayout = null;
  const dashboards = currentDashboards().map((d) => (d.id === dashId ? { ...d, layout } : d));
  savedConfig.dashboards = dashboards; // optimistic, so an immediate re-render shows the new positions
  await saveDashboards(dashboards);
}

function renderDashboard() {
  recentSig = null;
  historySig = null;
  requestsSig = null;
  downloadsSig = null;
  speedtestsSig = null;
  calendarSig = null;
  indexersSig = null;
  showcaseSig = null;
  const prefs = currentGridPrefs();
  const dashboards = currentDashboards();
  const active = activeDashboard();

  if (dashboards.length > 1 || editMode) {
    view.append(el('div', { class: 'dash-tabs' },
      ...dashboards.map((d) => {
        const btn = el('button', {
          type: 'button',
          class: 'dash-tab' + (d.id === active.id ? ' active' : ''),
          'aria-pressed': String(d.id === active.id),
        }, d.name);
        btn.addEventListener('click', () => {
          if (d.id === active.id) return;
          flushLayoutSave();
          setActiveDashboard(d.id);
          render();
        });
        return btn;
      }),
    ));
  }

  // Render in visual order (top-to-bottom, left-to-right). With vertical
  // compaction, gridstack packs in NODE order at load — unsorted, that
  // reshuffles the board into creation order instead of the user's
  // arrangement, which read as "everything resets after editing".
  const layout = active.layout
    .filter((item) => CARDS[item.id] || (item.id.startsWith('bm-') && getBookmark(item.id.slice(3))))
    .sort((a, b) => (a.y - b.y) || (a.x - b.x));

  if (!layout.length) {
    view.append(el('section', { class: 'roost' },
      el('div', { html: NEST_SVG }),
      el('h1', {}, 'Nothing on this tab'),
      el('p', {}, 'Add cards in Settings → Cards, or place a bookmark from Settings → Dashboard.'),
      el('a', { class: 'btn btn-primary', href: '#/settings' }, 'Open settings'),
    ));
    refreshData();
    return;
  }

  const wrap = el('div', { class: 'grid-stack' });
  for (const item of layout) {
    wrap.append(CARDS[item.id] ? cardWidget(item) : bookmarkTile(item, getBookmark(item.id.slice(3))));
  }
  view.append(wrap);
  grid = GridStack.init({
    cellHeight: GRID_CELL,
    margin: GRID_MARGIN,
    column: GRID_COLUMNS,
    animate: true,
    float: prefs.compaction === 'none',
    resizable: { handles: prefs.resize === 'all' ? 'se,sw,ne,nw' : 'se' },
    staticGrid: !editMode,
    handle: '.drag-handle',
    // columnMax MUST match GRID_COLUMNS: responsive mode derives the column count
    // from it (default 12), silently overriding `column` — which also made the
    // save guard bail on every drag.
    columnOpts: { breakpointForWindow: true, columnMax: GRID_COLUMNS, breakpoints: [{ w: 720, c: 1 }] },
  }, wrap);
  // NOTE: never call grid.compact() here — it re-packs cards sideways into any open
  // slot on every load. float:false alone gives true vertical-only compaction.
  // The change handler attaches one frame late so adjustments gridstack makes
  // WHILE loading (collision nudges, compaction packing) never overwrite the
  // saved layout — only real interactions persist.
  const thisGrid = grid;
  requestAnimationFrame(() => {
    if (grid === thisGrid) thisGrid.on('change', queueLayoutSave);
  });
  // on release: fit-enabled cards snap back to their content; manual cards snap
  // to the alignment step from Settings > General
  const settle = (event, elItem) => {
    const node = elItem && elItem.gridstackNode;
    const id = (node && node.id) || (elItem && elItem.getAttribute('gs-id'));
    setTimeout(() => {
      if (id && cardSetting(id, 'fitContent', false) === true) fitCardToContent(id);
      else snapCard(elItem);
    }, 60);
  };
  grid.on('resizestop', settle);
  grid.on('dragstop', settle);
  // paint instantly from the data already in memory, then refresh in the background
  if (lastData) renderAllCardBodies();
  refreshData();
}

// ---------- router ----------

function render() {
  const route = location.hash.startsWith('#/settings') ? 'settings' : 'dashboard';
  closeModal();
  flushLayoutSave();
  if (grid) {
    grid.destroy(false);
    grid = null;
  }
  view.textContent = '';
  document.querySelectorAll('.topnav a').forEach((a) => {
    a.classList.toggle('active', a.dataset.nav === route);
  });
  if (route === 'settings') {
    editMode = false;
    renderSettings();
  } else {
    renderDashboard();
  }
  view.classList.toggle('editing', editMode && route === 'dashboard');
  applyBackground();
  updateGreetingWidget();
  updateEditButton();
  updateSaveBar();
}

// ---------- boot ----------

document.getElementById('save-btn').addEventListener('click', saveDraft);
document.getElementById('discard-btn').addEventListener('click', discardDraft);
editBtn.addEventListener('click', toggleEditMode);
window.addEventListener('hashchange', render);

const greetingEl = document.getElementById('tw-greeting');
greetingEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); greetingEl.blur(); }
});
greetingEl.addEventListener('blur', () => {
  if (greetingEl.contentEditable !== 'plaintext-only') return;
  saveGreetingText(greetingEl.textContent.trim().slice(0, 80));
});

(async function boot() {
  try {
    const res = await fetch('/api/config');
    if (res.ok) {
      const cfg = await res.json();
      savedConfig = {
        integrations: cfg.integrations || {},
        tasks: cfg.tasks || {},
        dashboards: cfg.dashboards || [],
        bookmarks: cfg.bookmarks || [],
        cards: cfg.cards || {},
        widgets: cfg.widgets || {},
        general: cfg.general || {},
        appearance: cfg.appearance || {},
      };
    }
  } catch {}
  applyTheme(currentTheme());
  applyGeneral();
  applyTopbar();
  renderTopWidgets();
  render();
  refreshData();
  pollTimer = setInterval(refreshData, 10000);
  setInterval(updateClockWidget, 5000);
  // a refresh inside the save debounce would lose the last layout change;
  // a keepalive fetch survives page teardown and, unlike sendBeacon, can
  // carry the X-NestX header
  window.addEventListener('pagehide', () => {
    if (!pendingLayout) return;
    const { dashId, layout } = pendingLayout;
    pendingLayout = null;
    const dashboards = currentDashboards().map((d) => (d.id === dashId ? { ...d, layout } : d));
    try {
      fetch('/api/config', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboards }) });
    } catch {}
  });
  let refitTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(refitTimer);
    refitTimer = setTimeout(() => {
      for (const id of Object.keys(CARDS)) fitCardToContent(id);
    }, 150);
  });
})();
