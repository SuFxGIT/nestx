const express = require('express');
const dns = require('node:dns');
const net = require('node:net');
// Docker bridge networks resolve IPv6 addresses they cannot route; Node tries
// IPv6 first and sometimes fails the whole connect in ~250ms (ETIMEDOUT)
// instead of falling back, which made Open-Meteo look flaky. IPv4 first, and
// the multi-attempt connector off: its 250ms-per-address timer aggregates to
// ETIMEDOUT on slow cold handshakes; a plain connect gets the real timeout.
dns.setDefaultResultOrder('ipv4first');
net.setDefaultAutoSelectFamily(false);
const http = require('http');
const fs = require('fs');
const path = require('path');
const pkg = require('./package.json');

const PORT = process.env.PORT || 6910;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
// connection tests stay snappy; scheduled fetches get room for slow queries
// (Tautulli's get_libraries on a big library can take longer than 8s)
const TEST_TIMEOUT_MS = 8000;
const FETCH_TIMEOUT_MS = 20000;
const DOCKER_SOCK = process.env.DOCKER_SOCK || '/var/run/docker.sock';

// Leveled logs for docker logs: LOG_LEVEL=debug traces every upstream fetch,
// info (the default) is quiet in health, warn/error carry every failure with
// the real cause. LOG_FORMAT=json swaps the readable lines for raw JSON.
const LOG_LEVEL = process.env.LOG_LEVEL || 'info';
const log = require('pino')({
  level: LOG_LEVEL,
  base: null,
  ...(process.env.LOG_FORMAT === 'json' ? {} : {
    transport: { target: 'pino-pretty', options: { singleLine: true, translateTime: 'SYS:HH:MM:ss' } },
  }),
});

// API keys never reach the logs: credential query params are masked.
function redactUrl(url) {
  return String(url).replace(/([?&](?:apikey|api_key|token|password)=)[^&]*/gi, '$1***');
}

process.on('unhandledRejection', (err) => log.error({ err }, 'unhandled rejection'));
process.on('uncaughtException', (err) => {
  log.fatal({ err }, 'uncaught exception');
  process.exit(1);
});

const app = express();
app.use(express.json({ limit: '2mb' })); // bookmark icons travel as base64 data URIs
app.use('/api', (req, res, next) => {
  if (!log.isLevelEnabled('debug')) return next();
  const started = Date.now();
  res.on('finish', () => log.debug({ method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode, ms: Date.now() - started }, 'api'));
  next();
});
// The React frontend (web/dist) is served when built; the legacy vanilla
// frontend in public/ remains the fallback for source checkouts without a build.
const WEB_DIST = path.join(__dirname, 'web/dist');
if (fs.existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST));
} else {
  app.use(express.static(path.join(__dirname, 'public')));
  app.use('/vendor/gridstack', express.static(path.join(__dirname, 'node_modules/gridstack/dist')));
}

// ---------- config persistence ----------

function loadConfig() {
  let cfg = null;
  try {
    cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch {}
  if (!cfg || typeof cfg !== 'object') cfg = {};
  if (!cfg.integrations || typeof cfg.integrations !== 'object') cfg.integrations = {};
  if (!cfg.tasks || typeof cfg.tasks !== 'object') cfg.tasks = {};
  if (!cfg.cards || typeof cfg.cards !== 'object') cfg.cards = {};
  if (!cfg.widgets || typeof cfg.widgets !== 'object') cfg.widgets = {};
  if (!cfg.general || typeof cfg.general !== 'object') cfg.general = sanitizeGeneral(null);
  if (!cfg.appearance || typeof cfg.appearance !== 'object') cfg.appearance = {};
  // retired themes fall back to the default
  if (cfg.appearance.theme && !THEME_IDS.includes(cfg.appearance.theme)) cfg.appearance.theme = 'slate';
  // default-shaped backgrounds follow the theme now that every theme carries the shared ground.
  // Must stay above migrateThemeAppearance: once that runs the flat key is gone and this
  // fixup could never fire again, stranding a near-black solid under the light theme.
  const bg = cfg.appearance.background;
  if (bg && bg.type === 'color' && ['#0f1013', '#181616'].includes(String(bg.color).toLowerCase())) {
    bg.type = 'theme';
  }
  // pre-rename configs stored activeStreams' list mode as 'normal'
  if (cfg.cards.activeStreams && cfg.cards.activeStreams.viewMode === 'normal') {
    cfg.cards.activeStreams.viewMode = 'list';
  }
  migrateThemeAppearance(cfg);
  if (!cfg.appearance.grid) cfg.appearance.grid = sanitizeGridPrefs(null);
  if (!cfg.appearance.progress) cfg.appearance.progress = sanitizeProgressLook(null);
  if (!Array.isArray(cfg.dashboards) || !cfg.dashboards.length) {
    // legacy single-dashboard configs: normalize the flat layout before wrapping it
    if (!Array.isArray(cfg.layout)) cfg.layout = [];
    migrateLayoutScale(cfg);
    migrateLayoutColumns(cfg);
  }
  migrateDashboards(cfg);
  migrateCardCopies(cfg);
  migrateIntegrationOptions(cfg);
  if (!Array.isArray(cfg.bookmarks)) cfg.bookmarks = [];
  return cfg;
}

// Region, the trending window, and the user stats time range used to be card
// settings; they are integration options now. An integration with no options
// entry yet takes the values its cards had saved, persisted once. The stale
// card keys fall away on the next cards save, the schema no longer lists them.
function migrateIntegrationOptions(cfg) {
  let changed = false;
  const cards = cfg.cards || {};
  const moves = {
    tmdb: {
      region: (cards.tmdbReleased && cards.tmdbReleased.region) || (cards.tmdbUpcoming && cards.tmdbUpcoming.region),
      trendingWindow: cards.tmdbTrending && cards.tmdbTrending.window,
    },
    tautulli: { statsRange: cards.userStats && cards.userStats.timeRange },
  };
  for (const [id, from] of Object.entries(moves)) {
    const i = cfg.integrations[id];
    if (!i || typeof i !== 'object' || (i.options && typeof i.options === 'object')) continue;
    i.options = sanitizeIntegrationOptions(id, from);
    changed = true;
  }
  if (changed) saveConfig(cfg);
}

// Every placement of a card has settings of its own. Before card copies
// existed the same bare id could sit on several tabs and they shared one
// settings entry; the first tab keeps the bare id and every later one becomes
// a copy named after its tab, deterministic so repeated loads agree, with the
// shared settings duplicated so nothing changes on screen. Persisted once.
function migrateCardCopies(cfg) {
  const seen = new Set();
  let changed = false;
  for (const d of cfg.dashboards) {
    if (!d || !Array.isArray(d.layout)) continue;
    for (const n of d.layout) {
      if (!n || typeof n.id !== 'string' || !CARD_SETTINGS[n.id]) continue;
      if (!seen.has(n.id)) { seen.add(n.id); continue; }
      const base = n.id;
      let copy = `${base}-${String(d.id).replace(/[^A-Za-z0-9-]/g, '') || 'tab'}`;
      while (d.layout.some((o) => o !== n && o.id === copy) || cfg.cards[copy]) copy += '-x';
      if (cfg.cards[base]) cfg.cards[copy] = { ...cfg.cards[base] };
      n.id = copy;
      changed = true;
    }
  }
  if (changed) saveConfig(cfg);
}

// Background and top bar used to be one global pair; they now live per theme
// under appearance.byTheme. The existing look belongs to whichever theme was
// active when it was set, so it moves there and the other theme starts from its
// own defaults. Runs after the retired-theme fallback, so a stale theme id can
// never park the user's background under a key THEME_IDS does not read.
function migrateThemeAppearance(cfg) {
  const a = cfg.appearance;
  const active = THEME_IDS.includes(a.theme) ? a.theme : 'slate';
  if (a.byTheme && typeof a.byTheme === 'object') {
    a.byTheme = sanitizeThemeAppearance(a.byTheme, null);
    delete a.background;
    delete a.topbar;
    return;
  }
  const hadLegacy = !!(a.background || a.topbar);
  a.byTheme = sanitizeThemeAppearance({ [active]: { background: a.background, topbar: a.topbar } }, null);
  delete a.background;
  delete a.topbar;
  if (hadLegacy) saveConfig(cfg);
}

// Cards live on named dashboard tabs; the flat config.layout wraps into
// dashboards[0] ("Home") once. Fresh installs start with an empty dashboard,
// cards are added via the + button or Settings, Cards.
function migrateDashboards(cfg) {
  if (Array.isArray(cfg.dashboards) && cfg.dashboards.length) {
    delete cfg.layout;
    return;
  }
  const legacy = Array.isArray(cfg.layout) ? cfg.layout : [];
  cfg.dashboards = [{ id: 'home', name: 'Home', layout: legacy }];
  const hadLegacy = legacy.length > 0;
  delete cfg.layout;
  if (hadLegacy) saveConfig(cfg);
}

const SAFE_ID_RE = /^[A-Za-z0-9-]{1,40}$/;
const ICON_DATA_URI_RE = /^data:image\/(png|jpe?g|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/=]+$/;

function sanitizeBookmarks(list) {
  const out = [];
  const seen = new Set();
  for (const b of Array.isArray(list) ? list : []) {
    if (!b || !SAFE_ID_RE.test(String(b.id || '')) || seen.has(b.id)) continue;
    const url = typeof b.url === 'string' ? b.url.trim() : '';
    if (!/^https?:\/\//i.test(url)) continue;
    const icon = typeof b.icon === 'string' ? b.icon : '';
    seen.add(b.id);
    out.push({
      id: b.id,
      name: typeof b.name === 'string' ? b.name.trim().slice(0, 40) : '',
      showName: b.showName !== false,
      url: url.slice(0, 500),
      icon: icon && (
        (icon.length <= 220000 && ICON_DATA_URI_RE.test(icon)) ||
        new RegExp('^/api/bookmark-icon/' + b.id + '(\\?v=\\d+)?$').test(icon)
      ) ? icon : '',
    });
    if (out.length >= 50) break;
  }
  return out;
}

function sanitizeLayoutEntries(list, bookmarks) {
  const seen = new Set();
  const out = [];
  for (const n of Array.isArray(list) ? list : []) {
    // the same id twice is still invalid (gridstack and the portals key on it);
    // two cards of one type are two distinct ids, see baseCardId
    if (!n || typeof n.id !== 'string' || seen.has(n.id)) continue;
    // some cards (showcase) have no task of their own
    const isCard = !!baseCardId(n.id) || !!TASKS[n.id];
    const isBookmark = n.id.startsWith('bm-') && bookmarks.some((b) => `bm-${b.id}` === n.id);
    if (!isCard && !isBookmark) continue;
    seen.add(n.id);
    out.push({
      id: n.id,
      x: Math.max(0, Number(n.x) || 0),
      y: Math.max(0, Number(n.y) || 0),
      w: Math.max(1, Number(n.w) || 1),
      h: Math.max(1, Number(n.h) || 1),
    });
  }
  return out;
}

function sanitizeDashboards(list, bookmarks, prev) {
  const out = [];
  const seen = new Set();
  for (const d of Array.isArray(list) ? list : []) {
    if (!d || !SAFE_ID_RE.test(String(d.id || '')) || seen.has(d.id)) continue;
    seen.add(d.id);
    out.push({
      id: d.id,
      name: (typeof d.name === 'string' && d.name.trim().slice(0, 40)) || 'Tab',
      layout: sanitizeLayoutEntries(d.layout, bookmarks),
    });
    if (out.length >= 12) break;
  }
  return out.length ? out : prev;
}

// The grid widened from 12 to 14 columns; rescale stored x/w once.
const LAYOUT_COLUMNS = 14;

function migrateLayoutColumns(cfg) {
  const current = Number(cfg.layoutColumns) || 12;
  if (current === LAYOUT_COLUMNS) return;
  const factor = LAYOUT_COLUMNS / current;
  cfg.layout = cfg.layout.map((n) => {
    const x = Math.min(LAYOUT_COLUMNS - 1, Math.max(0, Math.round(n.x * factor)));
    const w = Math.min(LAYOUT_COLUMNS - x, Math.max(1, Math.round(n.w * factor)));
    return { ...n, x, w };
  });
  cfg.layoutColumns = LAYOUT_COLUMNS;
  if (cfg.layout.length) saveConfig(cfg);
}

function sanitizeGeneral(g) {
  if (!g || typeof g !== 'object') g = {};
  const cardScroll = g.cardScroll !== false;
  // scroll bars require something to scroll; clipped cards force them off
  return { showScrollbars: !!g.showScrollbars && cardScroll, cardScroll };
}

const GRID_COLUMN_CHOICES = [10, 12, 14, 16, 20, 24];
const GRID_ROW_CHOICES = [10, 20, 40, 80];

function sanitizeGridPrefs(g) {
  if (!g || typeof g !== 'object') g = {};
  return {
    compaction: ['none', 'vertical'].includes(g.compaction) ? g.compaction : 'vertical',
    resize: ['one', 'all'].includes(g.resize) ? g.resize : 'one',
    columns: GRID_COLUMN_CHOICES.includes(Number(g.columns)) ? Number(g.columns) : 14,
    rowSnap: GRID_ROW_CHOICES.includes(Number(g.rowSnap)) ? Number(g.rowSnap) : 20,
  };
}

// Changing the column count rescales every tab's layout so cards keep their
// relative positions and widths.
function rescaleDashboards(cfg, fromCols, toCols) {
  if (!fromCols || !toCols || fromCols === toCols) return;
  const factor = toCols / fromCols;
  cfg.dashboards = (cfg.dashboards || []).map((d) => ({
    ...d,
    layout: d.layout.map((n) => {
      const x = Math.min(toCols - 1, Math.max(0, Math.round(n.x * factor)));
      const w = Math.min(toCols - x, Math.max(1, Math.round(n.w * factor)));
      return { ...n, x, w };
    }),
  }));
}

// Grid rows are now 1px (76 → 19 → 1) so card heights are continuous; rescale stored layouts once.
const LAYOUT_SCALE = 76;

function migrateLayoutScale(cfg) {
  const current = Number(cfg.layoutScale) || 1;
  if (current === LAYOUT_SCALE) return;
  const factor = LAYOUT_SCALE / current;
  cfg.layout = cfg.layout.map((n) => ({
    ...n,
    y: Math.round(n.y * factor),
    h: Math.round(n.h * factor),
  }));
  cfg.layoutScale = LAYOUT_SCALE;
  if (cfg.layout.length) saveConfig(cfg);
}

function sanitizeTopbar(t, themeId) {
  if (!t || typeof t !== 'object') t = {};
  return {
    style: ['theme', 'color', 'transparent'].includes(t.style) ? t.style : 'theme',
    color: isHexColor(t.color) ? t.color : themeDefaults(themeId).topbar.color,
    blur: t.blur !== false,
  };
}

function sanitizeWidgets(w) {
  if (!w || typeof w !== 'object') w = {};
  const s = w.search || {};
  const we = w.weather || {};
  const dt = w.datetime || {};
  return {
    search: {
      enabled: !!s.enabled,
      url: typeof s.url === 'string' && /^https?:\/\//i.test(s.url.trim())
        ? s.url.trim().slice(0, 500)
        : 'https://www.google.com/search?q=',
      placeholder: typeof s.placeholder === 'string' ? s.placeholder.slice(0, 60) : 'Search the web…',
    },
    weather: {
      enabled: !!we.enabled,
      location: typeof we.location === 'string' ? we.location.trim().slice(0, 80) : '',
      units: we.units === 'fahrenheit' ? 'fahrenheit' : 'celsius',
    },
    datetime: {
      enabled: !!dt.enabled,
      timeFormat: ['auto', '12', '24'].includes(dt.timeFormat) ? dt.timeFormat : 'auto',
      seconds: !!dt.seconds,
      dateFormat: ['auto', 'long', 'numeric', 'iso', 'none'].includes(dt.dateFormat) ? dt.dateFormat : 'auto',
    },
    greeting: {
      enabled: !!(w.greeting && w.greeting.enabled),
      text: typeof (w.greeting && w.greeting.text) === 'string' ? w.greeting.text.trim().slice(0, 80) : '',
      font: ['sans', 'serif', 'mono', 'script'].includes(w.greeting && w.greeting.font) ? w.greeting.font : 'sans',
      size: ['sm', 'md', 'lg', 'xl'].includes(w.greeting && w.greeting.size) ? w.greeting.size : 'md',
      effect: ['none', 'accent', 'gradient', 'glow'].includes(w.greeting && w.greeting.effect) ? w.greeting.effect : 'none',
    },
  };
}

const THEME_IDS = ['dawn', 'slate'];
const BG_TYPES = ['theme', 'color', 'gradient', 'image'];

// A picture picked for the user from a free source, refreshed on a schedule.
// Wallhaven is the one with categories; each maps to a tag search.
const DYNAMIC_SOURCES = ['bing', 'wallhaven', 'picsum'];
const WALLHAVEN_CATEGORIES = {
  landscape: 'landscape', nature: 'nature', mountains: 'mountains', forest: 'forest', ocean: 'ocean', lakes: 'lake',
  space: 'space', night: 'night sky', city: 'cityscape', architecture: 'architecture', abstract: 'abstract',
  minimal: 'minimalism', animals: 'animals', cars: 'car', anime: '',
};

function sanitizeDynamic(d) {
  if (!d || typeof d !== 'object') d = {};
  return {
    enabled: d.enabled === true,
    source: DYNAMIC_SOURCES.includes(d.source) ? d.source : 'bing',
    category: Object.prototype.hasOwnProperty.call(WALLHAVEN_CATEGORIES, d.category) ? d.category : 'landscape',
  };
}
const BG_ANGLES = ['180deg', '90deg', '135deg', '45deg'];

// Background and top bar are stored per theme, so their color defaults are too:
// each theme starts from its own ground, and its top bar color steps toward that
// scheme's extreme (near-black on the dark theme, paper white on the light one).
// Mirrored in web/src/lib/store.ts, keep the two in sync.
const THEME_APPEARANCE_DEFAULTS = {
  slate: { background: { color: '#181616', from: '#181616', to: '#1a1f2b' }, topbar: { color: '#101014' } },
  dawn: { background: { color: '#f4f1e8', from: '#f4f1e8', to: '#e7dfc9' }, topbar: { color: '#fbf9f3' } },
};
const DEFAULT_BG_COLOR = THEME_APPEARANCE_DEFAULTS.slate.background.color;

function themeDefaults(themeId) {
  return THEME_APPEARANCE_DEFAULTS[themeId] || THEME_APPEARANCE_DEFAULTS.slate;
}

function isHexColor(v) {
  return typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v);
}

// How every progress bar on every card looks. Global, not per theme, like the
// grid prefs: bars are theme-independent by design. Mirrored in
// web/src/lib/store.ts, keep the two in sync.
const PROGRESS_STYLES = ['pill', 'rect', 'dashed', 'fill'];
const PROGRESS_THICKNESS = ['thin', 'regular', 'thick'];
const PROGRESS_COLORS = ['vibrant', 'greens', 'blues', 'accent', 'neutral', 'custom'];
const DEFAULT_PROGRESS_LOOK = { style: 'pill', thickness: 'regular', color: 'vibrant', customColor: '#6ea8f7', opacity: 100, glow: false };

function sanitizeProgressLook(p) {
  if (!p || typeof p !== 'object') p = {};
  const d = DEFAULT_PROGRESS_LOOK;
  const opacity = Math.round(Number(p.opacity));
  return {
    style: PROGRESS_STYLES.includes(p.style) ? p.style : d.style,
    thickness: PROGRESS_THICKNESS.includes(p.thickness) ? p.thickness : d.thickness,
    color: PROGRESS_COLORS.includes(p.color) ? p.color : d.color,
    customColor: isHexColor(p.customColor) ? p.customColor : d.customColor,
    opacity: Number.isFinite(opacity) ? Math.min(100, Math.max(10, opacity)) : d.opacity,
    glow: p.glow === true,
  };
}

function sanitizeBackground(b, themeId) {
  if (!b || typeof b !== 'object') b = {};
  const d = themeDefaults(themeId).background;
  const opacity = Math.round(Number(b.opacity));
  const blur = Math.round(Number(b.blur));
  return {
    type: BG_TYPES.includes(b.type) ? b.type : 'theme',
    color: isHexColor(b.color) ? b.color : d.color,
    from: isHexColor(b.from) ? b.from : d.from,
    to: isHexColor(b.to) ? b.to : d.to,
    angle: BG_ANGLES.includes(b.angle) ? b.angle : '180deg',
    url: typeof b.url === 'string' && /^(https?:\/\/|\/api\/background(\/dynamic\/[a-z0-9]+)?(\?v=\d+)?$)/i.test(b.url.trim())
      ? b.url.trim().slice(0, 1000)
      : '',
    dynamic: sanitizeDynamic(b.dynamic),
    opacity: Number.isFinite(opacity) ? Math.min(100, Math.max(10, opacity)) : 100,
    blur: Number.isFinite(blur) ? Math.min(40, Math.max(0, blur)) : 0,
    // color behind the image; it shows through when opacity drops. '' = theme ground.
    imageBg: isHexColor(b.imageBg) ? b.imageBg : '',
  };
}

// Every theme id always gets an entry, and one missing from the input keeps what
// was already stored: that fallback is what lets a client post just the theme it
// is editing without wiping the other one.
// How the cards themselves look, per theme: opacity of the card and row
// surfaces, 100 is solid, 10 is the floor so a card never vanishes entirely,
// and a blur in pixels applied to whatever shows through a transparent card.
function sanitizeCardLook(c) {
  if (!c || typeof c !== 'object') c = {};
  const opacity = Math.round(Number(c.opacity));
  const blur = Math.round(Number(c.blur));
  return {
    opacity: Number.isFinite(opacity) ? Math.min(100, Math.max(10, opacity)) : 100,
    blur: Number.isFinite(blur) ? Math.min(30, Math.max(0, blur)) : 0,
  };
}

function sanitizeThemeAppearance(input, prev) {
  const out = {};
  for (const id of THEME_IDS) {
    // merge per section too: a theme entry posted without, say, its card look
    // keeps the stored one instead of snapping back to the default
    const stored = (prev && prev[id]) || {};
    const posted = (input && input[id] !== undefined && input[id]) || {};
    const src = { ...stored, ...posted };
    out[id] = { background: sanitizeBackground(src.background, id), topbar: sanitizeTopbar(src.topbar, id), card: sanitizeCardLook(src.card) };
  }
  return out;
}

// Any card can sit on a tab more than once. The first copy keeps the bare
// card id, so older configs are untouched; every further copy is
// "<cardId>-<uid>" and shares the base card's schema, task, and data. Card
// ids never contain a dash, so the base is everything before the first one.
const INSTANCE_ID = /^([A-Za-z][A-Za-z0-9]*)-[A-Za-z0-9-]{1,64}$/;
function baseCardId(id) {
  if (typeof id !== 'string') return null;
  if (CARD_SETTINGS[id]) return id;
  const m = INSTANCE_ID.exec(id);
  return m && CARD_SETTINGS[m[1]] ? m[1] : null;
}
function isInstanceId(id) {
  const base = baseCardId(id);
  return !!base && base !== id;
}

// Short free text for card settings: control characters stripped, trimmed,
// capped; '' clears, anything that is not a string is dropped.
function sanitizeCardText(max) {
  return (v) => {
    if (typeof v !== 'string') return undefined;
    return v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
  };
}

// http(s) URL for free-text card settings; '' clears, anything else is dropped.
function sanitizeCardUrl(v) {
  if (v === '') return '';
  if (typeof v !== 'string') return undefined;
  const url = v.trim().slice(0, 1000);
  return /^https?:\/\//i.test(url) ? url : undefined;
}

// Free-text settings for the System card. Each returns undefined to drop.
function sanitizePercent(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  return Math.min(100, Math.max(0, Math.round(v)));
}

function sanitizeMountList(v) {
  if (v === '') return '';
  if (typeof v !== 'string') return undefined;
  const parts = v.split(',').map((x) => x.trim()).filter(Boolean);
  if (!parts.length || parts.length > 20 || parts.some((x) => !/^\/[^\s,]{0,119}$/.test(x))) return undefined;
  return parts.join(', ');
}

// which storage groups are expanded to their disks: "array,cache" names
function sanitizeExpandList(v) {
  if (v === '') return '';
  if (typeof v !== 'string') return undefined;
  const parts = v.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (!parts.length || parts.length > 20 || parts.some((x) => !/^[a-z0-9_.-]{1,40}$/.test(x))) return undefined;
  return parts.join(',');
}

function sanitizeIfaceName(v) {
  if (v === '') return '';
  return typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,32}$/.test(v) ? v : undefined;
}

// Regions the release cards can ask TMDB about; shared with the client picker.
const TMDB_REGIONS = ['US', 'GB', 'CA', 'AU', 'IE', 'DE', 'FR', 'ES', 'IT', 'NL', 'SE', 'BR', 'MX', 'IN', 'JP', 'KR', 'AE', 'SA', 'KW'];

// Settings that change what a service is asked for, so they belong to the
// integration (Settings, Integrations) rather than to any one card: every
// card fed by that service shares them. Enum values only; mirrored in the
// client's SERVICES entries.
const INTEGRATION_OPTIONS = {
  tmdb: { region: TMDB_REGIONS, trendingWindow: ['day', 'week'] },
  tautulli: { statsRange: ['all', '7', '30', '90'] },
};

function sanitizeIntegrationOptions(id, input) {
  const schema = INTEGRATION_OPTIONS[id];
  const out = {};
  if (!schema) return out;
  for (const [key, values] of Object.entries(schema)) {
    if (input && typeof input === 'object' && values.includes(input[key])) out[key] = input[key];
  }
  return out;
}

function integrationOption(cfg, id, key, fallback) {
  const i = cfg.integrations[id];
  const v = i && i.options && i.options[key];
  return v !== undefined && v !== null ? v : fallback;
}

// Per-card settings whitelist: card id -> setting key -> allowed values,
// or a validator function for free-text values.
const CARD_SETTINGS = {
  activeStreams: { viewMode: ['list', 'compact'], fitContent: [true, false] },
  recentlyAdded: { viewMode: ['posters', 'list', 'compact'], fitContent: [true, false] },
  watchHistory: { viewMode: ['list', 'posters'], fitContent: [true, false], excludeMusic: [true, false] },
  jellyRequests: { viewMode: ['list', 'posters'], fitContent: [true, false] },
  downloads: { viewMode: ['list', 'compact'], fitContent: [true, false] },
  speedtests: { viewMode: ['list', 'compact'], fitContent: [true, false] },
  calendar: { viewMode: ['list', 'compact'], fitContent: [true, false], lookAhead: [3, 7, 14, 30, 90], lookBehind: [0, 3, 5, 7], mediaFilter: ['all', 'movie', 'series'], showCinema: [true, false], showDigital: [true, false], showPhysical: [true, false] },
  indexers: { fitContent: [true, false], showExpiry: [true, false] },
  userStats: { sortBy: ['plays', 'duration', 'name'], viewMode: ['list', 'compact'], fitContent: [true, false] },
  libraryStats: { typeFilter: ['all', 'movie', 'show', 'artist'], sortBy: ['name', 'count'], viewMode: ['list', 'compact'], fitContent: [true, false] },
  docker: { fitContent: [true, false] },
  showcase: { rotate: [5, 10, 20, 30, 60], transition: ['fade', 'slide', 'zoom'], pinStreams: [true, false], posterFit: ['blur', 'plain', 'fill'] },
  iframe: { url: sanitizeCardUrl },
  search: { url: sanitizeCardUrl, placeholder: sanitizeCardText(60), fitContent: [true, false] },
  tmdbReleased: { viewMode: ['posters', 'list'], fitContent: [true, false], mediaFilter: ['all', 'movie', 'tv'] },
  tmdbUpcoming: { viewMode: ['posters', 'list'], fitContent: [true, false], mediaFilter: ['all', 'movie', 'tv'] },
  tmdbTrending: { viewMode: ['posters', 'list'], fitContent: [true, false], mediaFilter: ['all', 'movie', 'tv'] },
  system: {
    viewMode: ['graphs', 'ticker', 'list', 'compact'], fitContent: [true, false],
    tickerSpeed: ['slow', 'normal', 'fast'], containerCount: [3, 5, 8],
    graphOpacity: sanitizePercent, netInterface: sanitizeIfaceName,
    fsExpand: sanitizeExpandList, fsHide: sanitizeExpandList, showParity: [true, false],
    showCpu: [true, false], showTemp: [true, false], showMem: [true, false], showStorage: [true, false],
    showDiskio: [true, false], showNetwork: [true, false], showContainers: [true, false], showUptime: [true, false],
  },
};

// Settings every card accepts: a title of its own (two Calendars on one tab
// can then be told apart) and a hidden header, shown again while editing.
const COMMON_CARD_SETTINGS = { title: sanitizeCardText(40), hideHeader: [true, false] };
for (const id of Object.keys(CARD_SETTINGS)) CARD_SETTINGS[id] = { ...COMMON_CARD_SETTINGS, ...CARD_SETTINGS[id] };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function saveConfig(cfg) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = CONFIG_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2));
  fs.renameSync(tmp, CONFIG_PATH);
}

// ---------- helpers ----------

// Errors thrown by testers carry a user-facing message; network errors get mapped.
function fail(message) {
  const err = new Error(message);
  err.friendly = true;
  throw err;
}

function normalizeUrl(raw) {
  let url = (raw || '').trim().replace(/\/+$/, '');
  if (!url) fail('Enter a URL first');
  if (!/^https?:\/\//i.test(url)) url = 'http://' + url;
  try {
    new URL(url);
  } catch {
    fail('That URL is not valid');
  }
  return url;
}

async function request(url, { headers = {}, timeoutMs = FETCH_TIMEOUT_MS, method = 'GET', body } = {}) {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method,
      headers: { Accept: 'application/json', ...headers },
      body,
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'follow',
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    log.debug({ method, url: redactUrl(url), status: res.status, ms: Date.now() - started }, 'fetch');
    return { res, json };
  } catch (e) {
    // friendlyError reports the wait that actually applied, not a constant
    e.timeoutMs = timeoutMs;
    log.warn({ method, url: redactUrl(url), ms: Date.now() - started, cause: (e.cause && e.cause.code) || e.name || e.message }, 'fetch failed');
    throw e;
  }
}

function friendlyError(e) {
  if (e.friendly) return e.message;
  if (e.name === 'TimeoutError' || e.name === 'AbortError') {
    return `No response after ${Math.round((e.timeoutMs || FETCH_TIMEOUT_MS) / 1000)}s, check the host and port`;
  }
  const cause = e.cause || {};
  if (/bad port/i.test(cause.message || '')) return 'That port is on the browser/fetch blocked list, check the port number';
  const code = cause.code || (cause.errors && cause.errors[0] && cause.errors[0].code) || e.code;
  switch (code) {
    case 'ECONNREFUSED': return 'Connection refused, nothing is listening on that port';
    case 'ENOTFOUND':
    case 'EAI_AGAIN': return 'Host not found, check the address';
    case 'EHOSTUNREACH':
    case 'ENETUNREACH': return 'Host unreachable from the NestX container';
    case 'ECONNRESET': return 'Connection was reset, is that the right port and protocol?';
    case 'DEPTH_ZERO_SELF_SIGNED_CERT':
    case 'SELF_SIGNED_CERT_IN_CHAIN':
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':
    case 'ERR_TLS_CERT_ALTNAME_INVALID':
    case 'CERT_HAS_EXPIRED':
      return 'HTTPS certificate could not be verified, try http:// on the LAN';
    default: return e.message || 'Connection failed';
  }
}

// ---------- integration testers ----------
// Each tester resolves to { version, detail? } or throws a friendly error.

function arrTester(name, apiVersion) {
  return async ({ url, apiKey }) => {
    if (!apiKey) fail('Enter the API key (Settings → General in ' + name + ')');
    const { res, json } = await request(`${url}/api/${apiVersion}/system/status`, {
      headers: { 'X-Api-Key': apiKey },
      timeoutMs: TEST_TIMEOUT_MS,
    });
    if (res.status === 401 || res.status === 403) fail('The API key was rejected');
    if (!res.ok) fail(`Unexpected response (HTTP ${res.status})`);
    if (!json || !json.version) fail(`Reached the host, but it does not answer like ${name}`);
    if (json.appName && json.appName.toLowerCase() !== name.toLowerCase()) {
      fail(`That URL answers as ${json.appName}, not ${name}`);
    }
    return { version: json.version };
  };
}

// ---- TMDB ----
// One fetch helper for the tester and every TMDB task. A key starting with "eyJ"
// is a v4 read access token (a JWT) and travels as a Bearer header; anything
// else is a v3 key and goes in the query string. The base URL is fixed in the
// UI, so it is only trimmed here, never run through normalizeUrl(), which would
// throw on an empty string.
const TMDB_DEFAULT_URL = 'https://api.themoviedb.org/3';

function tmdbTarget(url, apiKey, path, params = {}) {
  const base = (url || TMDB_DEFAULT_URL).trim().replace(/\/+$/, '');
  const isV4Token = typeof apiKey === 'string' && apiKey.startsWith('eyJ');
  const query = new URLSearchParams(params);
  if (!isV4Token) query.set('api_key', apiKey);
  const qs = query.toString();
  return {
    url: `${base}${path}${qs ? '?' + qs : ''}`,
    headers: isV4Token ? { Authorization: `Bearer ${apiKey}` } : {},
  };
}

async function tmdbFetch(cfg, path, params) {
  const i = cfg.integrations.tmdb || {};
  const { url, headers } = tmdbTarget(i.url, i.apiKey, path, params);
  const { res, json } = await request(url, { headers });
  if (res.status === 401) fail('The TMDB API key was rejected');
  if (!res.ok) fail(`TMDB answered HTTP ${res.status}`);
  return json || {};
}

// A TMDB result row, movie or series, down to what the cards draw. The poster
// stays a bare path; the client picks the CDN size it wants, like Seerr items.
function mapTmdbItem(r, mediaType) {
  const type = r.media_type || mediaType || 'movie';
  return {
    id: `${type}-${r.id}`,
    tmdbId: Number(r.id) || null,
    mediaType: type === 'tv' ? 'tv' : 'movie',
    title: r.title || r.name || 'Untitled',
    posterPath: typeof r.poster_path === 'string' ? r.poster_path : null,
    releaseDate: Date.parse(r.release_date || r.first_air_date || '') || 0,
    rating: Math.round((Number(r.vote_average) || 0) * 10) / 10,
    votes: Number(r.vote_count) || 0,
  };
}

// a calendar date N days from today, as TMDB's discover filters want it
function tmdbDay(offset) {
  return new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
}

function tmdbReady(cfg) {
  const i = cfg.integrations.tmdb;
  return !!(i && i.apiKey);
}

// ---- Glances ----
// Services that sign in with a username and password instead of an API key.
// The password travels in apiKey so the rest of the pipeline is unchanged, and
// username is only persisted for these ids so other integrations keep their shape.
const BASIC_AUTH_SERVICES = new Set(['glances']);

function glancesBase(url) {
  // a pasted /api/4 suffix is forgiven
  return normalizeUrl(url).replace(/\/api\/\d+\/?$/i, '').replace(/\/+$/, '');
}

function glancesHeaders(i) {
  const user = (i && i.username) || '';
  const pass = (i && i.apiKey) || '';
  if (!user && !pass) return {};
  return { Authorization: 'Basic ' + Buffer.from(`${user || 'glances'}:${pass}`).toString('base64') };
}

// Glances 4 serves /api/4. Glances 5 moved to /api/5, swapped /status for
// /version, wraps list plugins in { data }, and puts the per-second rates back
// on the base field names (bytes_recv, read_bytes). The API is probed once per
// base URL and the v5 answers are reshaped to the v4 form the pollers read.
const glancesApis = new Map();

async function glancesApi(i, timeoutMs) {
  const base = glancesBase(i.url);
  if (glancesApis.has(base)) return glancesApis.get(base);
  const headers = glancesHeaders(i);
  // a 401 still proves the route exists; glancesGet reports the bad login
  const probe = async (path) => {
    const { res, json } = await request(`${base}${path}`, { headers, timeoutMs });
    return res.status === 404 ? null : { res, json };
  };
  let api = null;
  const v4 = await probe('/api/4/status');
  if (v4) api = { base, v: 4, res: v4.res, version: v4.json && v4.json.version };
  else {
    const v5 = await probe('/api/5/version');
    if (v5) api = { base, v: 5, res: v5.res, version: v5.json && v5.json.version };
    else if (await probe('/api/3/status')) fail('Glances 3 detected, NestX needs Glances 4 or newer, update the container');
    else fail('Reached the host, but it does not answer like Glances (check the port)');
  }
  if (api.res.ok) glancesApis.set(base, api);
  return api;
}

function glancesFromV5(plugin, json) {
  const out = json && typeof json === 'object' && Array.isArray(json.data) ? json.data : json;
  if (!Array.isArray(out)) return out;
  if (plugin === 'network') {
    return out.map((n) => ({ ...n, bytes_recv_rate_per_sec: n.bytes_recv, bytes_sent_rate_per_sec: n.bytes_sent, speed: (Number(n.bytes_speed_rate_per_sec) || 0) * 8 }));
  }
  if (plugin === 'diskio') {
    return out.map((d) => ({ ...d, read_bytes_rate_per_sec: d.read_bytes, write_bytes_rate_per_sec: d.write_bytes }));
  }
  return out;
}

// One GET against a Glances plugin. A 400 means the plugin is disabled in
// Glances, which is a null here rather than a failure.
async function glancesGet(i, plugin, timeoutMs, retried) {
  const api = await glancesApi(i, timeoutMs);
  const { res, json } = await request(`${api.base}/api/${api.v}/${plugin}`, { headers: glancesHeaders(i), timeoutMs });
  if (res.status === 401) {
    fail(i.username || i.apiKey
      ? 'The username or password was rejected'
      : 'Glances asks for a login, enter the username (default glances) and password');
  }
  // the container changed major version under us: probe again once
  if (res.status === 404 && !retried) {
    glancesApis.delete(api.base);
    return glancesGet(i, plugin, timeoutMs, true);
  }
  if (res.status === 400 || res.status === 404) return null;
  if (!res.ok) fail(`Glances answered HTTP ${res.status}`);
  if (json === null) fail('Reached the host, but it does not answer like Glances (check the port)');
  return api.v >= 5 ? glancesFromV5(plugin, json) : json;
}

// "Unraid OS 7.3.2" rather than "Unraid OS 7.3.2 64bit / Linux 6.18.38-Unraid".
function glancesOsName(sys) {
  if (!sys || typeof sys !== 'object') return '';
  const distro = String(sys.linux_distro || '').trim();
  if (distro) return distro;
  return String(sys.hr_name || sys.os_name || '').split('/')[0].replace(/\s*\d+bit\s*$/i, '').trim();
}

// Glances reports uptime as text, "3 days, 4:05:01" or "1:27:01".
function parseUptime(v) {
  if (v && typeof v === 'object' && Number.isFinite(Number(v.seconds))) return Number(v.seconds);
  const m = String(v || '').match(/(?:(\d+) days?, )?(\d+):(\d+):(\d+)/);
  if (!m) return null;
  return (Number(m[1]) || 0) * 86400 + Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4]);
}

// The CPU temperature is the package sensor when there is one, else the hottest core.
function pickCpuTemp(sensors) {
  const temps = (Array.isArray(sensors) ? sensors : [])
    .filter((x) => x && x.type === 'temperature_core' && Number.isFinite(Number(x.value)))
    .map((x) => ({ label: String(x.label || ''), value: Number(x.value), unit: x.unit || 'C', warning: x.warning ?? null, critical: x.critical ?? null }));
  if (!temps.length) return null;
  const pkg = temps.find((t) => /package|tctl|tdie|tccd|cpu/i.test(t.label));
  const pick = pkg || temps.reduce((a, b) => (b.value > a.value ? b : a));
  return { value: pick.value, unit: pick.unit, label: pick.label, sensors: temps };
}

// Mounts: a container sees host paths under /rootfs. Every real mount ships;
// the card picks Unraid's array and cache by default or its own list.
const FS_PSEUDO = /^(overlay|tmpfs|squashfs|devtmpfs|proc|sysfs|cgroup2?|nsfs|fuse\.portal)$/i;
function listMounts(fsList) {
  return (Array.isArray(fsList) ? fsList : [])
    .filter((f) => f && typeof f.mnt_point === 'string' && !FS_PSEUDO.test(String(f.fs_type || '')) && !/^overlay/.test(String(f.device_name || '')))
    .map((f) => ({
      mount: f.mnt_point.replace(/^\/(rootfs|host)(?=\/)/, ''),
      device: String(f.device_name || ''),
      type: String(f.fs_type || ''),
      size: Number(f.size) || 0,
      used: Number(f.used) || 0,
      free: Number(f.free) || 0,
      percent: Math.min(100, Math.max(0, Number(f.percent) || 0)),
    }))
    .slice(0, 60);
}

// Rates only exist from Glances' second sample on; until then the whole
// section is null and the card says it is measuring.
const NET_VIRTUAL = /^(lo|veth|br-|docker|virbr|tunl|sit|shim-|vnet|wg)/i;
function pickInterfaces(network) {
  const list = (Array.isArray(network) ? network : [])
    .filter((n) => n && typeof n.interface_name === 'string' && !NET_VIRTUAL.test(n.interface_name) && n.is_up !== false)
    .map((n) => ({
      name: n.interface_name,
      rx: Number.isFinite(Number(n.bytes_recv_rate_per_sec)) ? Number(n.bytes_recv_rate_per_sec) : null,
      tx: Number.isFinite(Number(n.bytes_sent_rate_per_sec)) ? Number(n.bytes_sent_rate_per_sec) : null,
      speed: Number(n.speed) || 0,
    }));
  const measured = list.filter((n) => n.rx !== null && n.tx !== null);
  if (!measured.length) return null;
  // the busiest interface headlines; a card can pick another from ifaces
  const head = measured.reduce((a, b) => ((b.rx + b.tx) > (a.rx + a.tx) ? b : a));
  return { rx: head.rx, tx: head.tx, iface: head.name, ifaces: measured };
}

function pickDisks(diskio) {
  const list = (Array.isArray(diskio) ? diskio : [])
    .filter((d) => d && typeof d.disk_name === 'string' && !/^(loop|ram|zram)/.test(d.disk_name))
    .map((d) => ({
      name: d.disk_name,
      read: Number.isFinite(Number(d.read_bytes_rate_per_sec)) ? Number(d.read_bytes_rate_per_sec) : null,
      write: Number.isFinite(Number(d.write_bytes_rate_per_sec)) ? Number(d.write_bytes_rate_per_sec) : null,
    }));
  const measured = list.filter((d) => d.read !== null && d.write !== null);
  if (!measured.length) return null;
  // md and dm devices sit on top of real disks; summing both would double count
  const physical = measured.filter((d) => !/^(md|dm-)/.test(d.name));
  const sum = (arr, k) => arr.reduce((t, d) => t + d[k], 0);
  return { read: sum(physical, 'read'), write: sum(physical, 'write'), disks: measured };
}

// Glances' containers plugin (needs the Docker socket in the Glances
// container): one entry per container with cpu_percent and memory_usage in bytes.
function topContainers(list, n) {
  const items = (Array.isArray(list) ? list : [])
    .filter((x) => x && typeof x === 'object' && x.name)
    .map((x) => ({
      id: String(x.id || x.name).slice(0, 12),
      name: String(x.name || '').slice(0, 60),
      image: Array.isArray(x.image) ? String(x.image[0] || '') : String(x.image || ''),
      status: String(x.status || ''),
      cpu: Math.round((Number(x.cpu_percent) || 0) * 10) / 10,
      mem: Number(x.memory_usage) || 0,
      memLimit: Number(x.memory_limit) || 0,
    }));
  return {
    byCpu: [...items].sort((a, b) => b.cpu - a.cpu).slice(0, n),
    byMem: [...items].sort((a, b) => b.mem - a.mem).slice(0, n),
  };
}

// Sparkline history lives here, not in Glances: in web mode Glances only
// samples when something asks, so its own history has no steady timebase.
const SYSTEM_HISTORY_SIZE = 60;
const systemHistory = { url: '', samples: [] };

// the largest look-ahead and look-behind presets in CARD_SETTINGS.calendar
const CALENDAR_MAX_AHEAD = 90;
const CALENDAR_MAX_BEHIND = 7;

const TESTERS = {
  radarr: arrTester('Radarr', 'v3'),
  sonarr: arrTester('Sonarr', 'v3'),
  prowlarr: arrTester('Prowlarr', 'v1'),

  seerr: async ({ url, apiKey }) => {
    if (!apiKey) fail('Enter the API key (Settings → General)');
    const { res, json } = await request(`${url}/api/v1/settings/about`, {
      timeoutMs: TEST_TIMEOUT_MS,
      headers: { 'X-Api-Key': apiKey },
    });
    if (res.status === 401 || res.status === 403) fail('The API key was rejected');
    if (!res.ok) fail(`Unexpected response (HTTP ${res.status})`);
    if (!json || !json.version) fail('Reached the host, but it does not answer like Overseerr/Jellyseerr');
    return { version: json.version };
  },

  sabnzbd: async ({ url, apiKey }) => {
    if (!apiKey) fail('Enter the API key (Config → General)');
    const { res, json } = await request(
      `${url}/api?mode=queue&output=json&apikey=${encodeURIComponent(apiKey)}`,
      { timeoutMs: TEST_TIMEOUT_MS }
    );
    if (!res.ok) fail(`Unexpected response (HTTP ${res.status})`);
    if (json && json.error) fail(/api ?key/i.test(json.error) ? 'The API key was rejected' : json.error);
    if (!json || !json.queue || !json.queue.version) {
      fail('Reached the host, but it does not answer like SABnzbd');
    }
    return { version: json.queue.version };
  },

  tautulli: async ({ url, apiKey }) => {
    if (!apiKey) fail('Enter the API key (Settings → Web Interface)');
    const { res, json } = await request(
      `${url}/api/v2?apikey=${encodeURIComponent(apiKey)}&cmd=get_tautulli_info`,
      { timeoutMs: TEST_TIMEOUT_MS }
    );
    if (!res.ok) fail(`Unexpected response (HTTP ${res.status})`);
    const r = json && json.response;
    if (!r) fail('Reached the host, but it does not answer like Tautulli');
    if (r.result !== 'success') fail(r.message || 'The API key was rejected');
    return { version: r.data && r.data.tautulli_version };
  },

  speedtest: async ({ url, apiKey }) => {
    const { res, json } = await request(`${url}/api/healthcheck`, { timeoutMs: TEST_TIMEOUT_MS });
    if (!res.ok || !json || !json.message) {
      fail('Reached the host, but it does not answer like Speedtest Tracker');
    }
    if (apiKey) {
      const check = await request(`${url}/api/v1/results/latest`, {
        timeoutMs: TEST_TIMEOUT_MS,
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (check.res.status === 401 || check.res.status === 403) fail('The API token was rejected');
      return { version: null, detail: 'Healthy, API token accepted' };
    }
    // The Speedtest Tracker API does not expose a version number.
    return { version: null, detail: 'Healthy (no API token to verify)' };
  },

  tmdb: async ({ url, apiKey }) => {
    if (!apiKey) fail('Enter an API key or v4 read access token');
    const isV4Token = apiKey.startsWith('eyJ');
    const target = tmdbTarget(url, apiKey, '/configuration');
    const { res, json } = await request(target.url, { headers: target.headers, timeoutMs: TEST_TIMEOUT_MS });
    if (res.status === 401) fail('The API key was rejected');
    if (!res.ok) fail(`Unexpected response (HTTP ${res.status})`);
    if (!json || !json.images) fail('Reached the host, but it does not answer like the TMDB API');
    return { version: null, detail: isV4Token ? 'API v3, v4 token accepted' : 'API v3, key accepted' };
  },

  glances: async ({ url, apiKey, username }) => {
    const i = { url, apiKey, username };
    glancesApis.delete(glancesBase(url));
    const api = await glancesApi(i, TEST_TIMEOUT_MS);
    // /status and /version stay open even with a password set, so credentials are proven on a plugin
    await glancesGet(i, 'cpu', TEST_TIMEOUT_MS);
    if (!api.version) fail('Reached the host, but it does not answer like Glances (check the port)');
    return { version: api.version, detail: username || apiKey ? 'password accepted' : null };
  },
};

// ---- Unraid ----
// The Unraid API: GraphQL at /graphql, x-api-key auth, built into 7.2+ and on
// 6.12-7.1 via the Connect plugin. Keys are made under Settings, Management
// Access, API Keys; the read-only Viewer role covers everything asked here.
const UNRAID_INFO_QUERY = '{ info { os { distro release } versions { core { unraid api } } } }';

async function unraidGraphql(i, query, timeoutMs) {
  return request(`${normalizeUrl(i.url)}/graphql`, {
    method: 'POST',
    headers: { 'x-api-key': i.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
    timeoutMs,
  });
}

function unraidForbidden(json) {
  return !!(json && Array.isArray(json.errors) && json.errors.some((e) => e && e.extensions && e.extensions.code === 'FORBIDDEN'));
}

TESTERS.unraid = async ({ url, apiKey }) => {
  if (!apiKey) fail('Enter an API key (Settings → Management Access → API Keys, Viewer role)');
  const { res, json } = await unraidGraphql({ url, apiKey }, UNRAID_INFO_QUERY, TEST_TIMEOUT_MS);
  if (res.status === 401) fail('The API key was rejected');
  if (res.status === 403 || unraidForbidden(json)) fail('The key lacks permission, create it with the Viewer role (needs Unraid API 4.24.1 or newer)');
  if (res.status === 404) fail('The Unraid API is not running, needs Unraid 7.2+, or the Unraid Connect plugin on 6.12+');
  const info = json && json.data && json.data.info;
  if (!res.ok || !info) fail('Reached the host, but it does not answer like the Unraid API');
  const core = (info.versions && info.versions.core) || {};
  return { version: core.unraid || (info.os && info.os.release) || null, detail: core.api ? `api ${core.api}` : null };
};

// The 4K instances are the same apps, so they share the base testers.
TESTERS.radarr4k = TESTERS.radarr;
TESTERS.sonarr4k = TESTERS.sonarr;

// ---------- tasks: scheduled fetchers feeding dashboard cards ----------
// Each task polls its source integration on config.tasks[id].interval (seconds)
// and stores a lean display shape in an in-memory cache served by GET /api/data.

function pad2(n) {
  return String(n).padStart(2, '0');
}

function sessionTitle(s) {
  if (s.media_type === 'episode') {
    const code = `S${pad2(s.parent_media_index || 0)}E${pad2(s.media_index || 0)}`;
    return [s.grandparent_title, code, s.title].filter(Boolean).join(' · ');
  }
  if (s.media_type === 'track') {
    return [s.grandparent_title, s.title].filter(Boolean).join(' · ');
  }
  return s.full_title || s.title || 'Unknown';
}

function mapSession(s) {
  return {
    id: s.session_key,
    user: s.friendly_name || s.username || 'Unknown',
    title: sessionTitle(s),
    year: s.year || null,
    mediaType: s.media_type,
    state: s.state, // playing | paused | buffering
    progress: Number(s.progress_percent) || 0,
    viewOffsetMs: Number(s.view_offset) || 0,
    durationMs: Number(s.duration) || 0,
    player: [s.product, s.player].filter(Boolean).join(' · '),
    platform: s.platform || null,
    thumb: (s.media_type === 'episode' ? (s.grandparent_thumb || s.thumb) : (s.thumb || s.parent_thumb)) || null,
    transcodeDecision: s.transcode_decision, // direct play | copy | transcode
    videoDecision: s.video_decision,
    audioDecision: s.audio_decision,
    container: s.container || null,
    streamContainer: s.stream_container || null,
    resolution: s.video_full_resolution || s.video_resolution || null,
    streamResolution: s.stream_video_full_resolution || null,
    audioCodec: s.audio_codec || null,
    streamAudioCodec: s.stream_audio_codec || null,
    audioLanguage: s.audio_language || null,
    audioLanguageCode: s.audio_language_code || null,
    subtitleLanguage: s.subtitle_language || null,
    subtitleCode: s.subtitle_language_code || null,
    location: s.location || null, // lan | wan
    bandwidthKbps: Number(s.bandwidth) || 0,
    qualityProfile: s.quality_profile || null,
  };
}

function mapRecentItem(i) {
  const mt = i.media_type;
  let title = i.title;
  let sub = '';
  if (mt === 'movie') { title = i.title; sub = i.year ? String(i.year) : 'Movie'; }
  else if (mt === 'episode') { title = i.grandparent_title; sub = `S${pad2(i.parent_media_index || 0)}E${pad2(i.media_index || 0)} · ${i.title}`; }
  else if (mt === 'season') { title = i.parent_title; sub = i.title; }
  else if (mt === 'show') { title = i.title; sub = 'New series'; }
  else if (mt === 'album') { title = i.parent_title; sub = i.title; }
  else if (mt === 'track') { title = i.grandparent_title; sub = i.title; }
  const thumb = (mt === 'episode' || mt === 'season')
    ? (i.grandparent_thumb || i.parent_thumb || i.thumb)
    : (i.thumb || i.parent_thumb);
  return {
    id: i.rating_key,
    mediaType: isMusicRow(i) ? 'track' : mt,
    seerrTitle: isMusicRow(i) ? null : seerrTitle(i),
    title: title || i.full_title || 'Unknown',
    sub,
    addedAt: (Number(i.added_at) || 0) * 1000,
    thumb: thumb || null,
    library: i.library_name || null,
  };
}

// Music in Tautulli is media_type "track", but grouped rows and some agents
// report the parent types or only a music guid; all of those count as music.
function isMusicRow(r) {
  return ['track', 'album', 'artist'].includes(r.media_type)
    || /plexmusic|\/(track|album|artist)\/|musicbrainz/i.test(String(r.guid || r.grandparent_guid || r.parent_guid || ''))
    || String(r.section_type || r.library_section_type || '') === 'artist';
}

// What to search for in Seerr: the movie or the series, never an episode title
function seerrTitle(r) {
  if (r.media_type === 'movie') return r.title || null;
  if (r.media_type === 'episode' || r.media_type === 'season') return r.grandparent_title || r.parent_title || null;
  if (r.media_type === 'show') return r.title || null;
  return null;
}

// The TMDB id behind a Plex item, so a poster can open its exact Seerr page.
// Tautulli's lists only carry Plex guids; get_metadata has the guids list with
// tmdb://<id>. For an episode or season the series is what Seerr knows, so the
// series' key is looked up. One call per new key, remembered afterwards.
const tmdbIdCache = new Map();
const TMDB_ID_CACHE_MAX = 3000;

function tmdbFromGuids(guids) {
  for (const g of Array.isArray(guids) ? guids : []) {
    const m = /^tmdb:\/\/(\d+)/.exec(String(g));
    if (m) return Number(m[1]);
  }
  return null;
}

async function tautulliTmdbId(integration, ratingKey) {
  const key = String(ratingKey || '');
  if (!key) return null;
  const cacheKey = `${integration.url}|${key}`;
  if (tmdbIdCache.has(cacheKey)) return tmdbIdCache.get(cacheKey);
  let id = null;
  try {
    const { res, json } = await request(
      `${normalizeUrl(integration.url)}/api/v2?apikey=${encodeURIComponent(integration.apiKey)}&cmd=get_metadata&rating_key=${encodeURIComponent(key)}`,
      { timeoutMs: 8000 }
    );
    const data = res.ok && json && json.response && json.response.data;
    if (data) id = tmdbFromGuids(data.guids);
  } catch (e) {
    log.debug({ ratingKey: key, err: e.message }, 'tautulli metadata lookup failed');
  }
  if (tmdbIdCache.size >= TMDB_ID_CACHE_MAX) tmdbIdCache.delete(tmdbIdCache.keys().next().value);
  tmdbIdCache.set(cacheKey, id);
  return id;
}

// Which Plex key names the thing Seerr knows: the movie itself, or the series
// behind an episode or season. Music has no Seerr page.
function seerrKeyOf(raw) {
  const mt = raw.media_type;
  if (mt === 'movie') return { key: raw.rating_key, type: 'movie' };
  if (mt === 'show') return { key: raw.rating_key, type: 'tv' };
  if (mt === 'season') return { key: raw.parent_rating_key, type: 'tv' };
  if (mt === 'episode') return { key: raw.grandparent_rating_key, type: 'tv' };
  return null;
}

// Adds tmdbId and seerrType to mapped items, a few lookups at a time.
async function attachTmdbIds(integration, raws, items) {
  const pending = raws.map((raw, i) => ({ raw, item: items[i], target: seerrKeyOf(raw) })).filter((x) => x.target && x.target.key);
  for (const x of pending) x.item.seerrType = x.target.type;
  let cursor = 0;
  const worker = async () => {
    while (cursor < pending.length) {
      const x = pending[cursor++];
      // the list itself sometimes carries the guids; spare the call when it does
      const direct = x.raw.media_type === 'movie' || x.raw.media_type === 'show' ? tmdbFromGuids(x.raw.guids) : null;
      x.item.tmdbId = direct || await tautulliTmdbId(integration, x.target.key);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker));
  return items;
}

function mapHistoryItem(h) {
  let title = h.full_title || h.title;
  if (h.media_type === 'episode') {
    title = [h.grandparent_title, `S${pad2(h.parent_media_index || 0)}E${pad2(h.media_index || 0)}`, h.title]
      .filter(Boolean).join(' · ');
  } else if (h.media_type === 'movie' && h.year) {
    title = `${h.title} (${h.year})`;
  }
  return {
    id: h.row_id || h.id || `${h.rating_key}-${h.started}`,
    user: h.friendly_name || h.user || 'Unknown',
    title: title || 'Unknown',
    mediaType: isMusicRow(h) ? 'track' : h.media_type,
    seerrTitle: isMusicRow(h) ? null : seerrTitle(h),
    // when the play started, not when it stopped; that is the "how long ago" people expect
    watchedAt: (Number(h.started) || Number(h.date) || Number(h.stopped) || 0) * 1000,
    percent: Math.min(100, Number(h.percent_complete) || 0),
    transcodeDecision: h.transcode_decision || null,
    thumb: h.thumb || null,
  };
}

// Seerr request lists carry only tmdb ids; titles/posters come from Seerr's own
// media endpoints, cached here so each item is looked up once.
const seerrMediaCache = {};

async function seerrMediaDetails(baseUrl, apiKey, type, tmdbId) {
  const key = `${type}:${tmdbId}`;
  if (seerrMediaCache[key]) return seerrMediaCache[key];
  const path = type === 'tv' ? 'tv' : 'movie';
  const { res, json } = await request(`${baseUrl}/api/v1/${path}/${tmdbId}`, {
    headers: { 'X-Api-Key': apiKey },
  });
  if (!res.ok || !json) {
    log.debug({ type, tmdbId, status: res.status }, 'seerr media details unavailable');
    return { title: 'Unknown title', posterPath: null, year: null };
  }
  const details = {
    title: json.title || json.name || 'Unknown title',
    posterPath: json.posterPath || null,
    year: String(json.releaseDate || json.firstAirDate || '').slice(0, 4) || null,
  };
  seerrMediaCache[key] = details;
  return details;
}

// Docker Engine API over the unix socket; NestX needs /var/run/docker.sock mounted.
function dockerRequest(method, apiPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { socketPath: DOCKER_SOCK, path: apiPath, method, headers: { Host: 'docker' } },
      (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(body); } catch {}
          resolve({ status: res.statusCode, json });
        });
      }
    );
    req.on('error', reject);
    req.setTimeout(30000, () => req.destroy(new Error('Docker did not answer in time')));
    req.end();
  });
}

// Request status codes, matching nestarr's mapping.
const REQUEST_STATUS = { 1: 'pending', 2: 'approved', 3: 'declined', 5: 'deleted' };

// Same resolution as nestarr: media availability wins over request state.
// 4K requests read media.status4k (falling back to media.status); 5 = available,
// 4 = partially available. Only then does the request status decide.
function requestDisplayStatus(r) {
  const media = r.media || {};
  const is4k = !!(r.is4k || media.is4k);
  const mediaStatus = Number(is4k && media.status4k != null ? media.status4k : media.status) || 0;
  if (mediaStatus === 5) return 'available';
  if (mediaStatus === 4) return 'partial';
  return REQUEST_STATUS[r.status] || 'unknown';
}

// Open-Meteo geocoding results, keyed by lowercased location string.
const geoCache = {};

async function geocode(name) {
  const key = name.toLowerCase();
  if (geoCache[key]) return geoCache[key];
  const { res, json } = await request(
    `https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(name)}`
  );
  const hit = res.ok && json && json.results && json.results[0];
  if (!hit) fail(`Could not find “${name}”, try a plain city name`);
  geoCache[key] = {
    lat: hit.latitude,
    lon: hit.longitude,
    label: [hit.name, hit.country_code].filter(Boolean).join(', '),
  };
  return geoCache[key];
}

const TASKS = {
  activeStreams: {
    label: 'Active streams',
    defaultInterval: 60,
    ready(cfg) {
      const i = cfg.integrations.tautulli;
      return !!(i && i.url && i.apiKey);
    },
    async run(cfg) {
      const integration = cfg.integrations.tautulli;
      const url = normalizeUrl(integration.url);
      const { res, json } = await request(
        `${url}/api/v2?apikey=${encodeURIComponent(integration.apiKey)}&cmd=get_activity`
      );
      if (!res.ok) fail(`Tautulli answered HTTP ${res.status}`);
      const r = json && json.response;
      if (!r || r.result !== 'success') fail((r && r.message) || 'Tautulli rejected the request');
      const d = r.data || {};
      const sessions = (d.sessions || []).map(mapSession);
      const total = Number(d.total_bandwidth) || 0;
      const wan = Number(d.wan_bandwidth) || 0;
      return {
        streamCount: Number(d.stream_count) || sessions.length,
        totalBandwidthKbps: total,
        wanBandwidthKbps: wan,
        lanBandwidthKbps: Number(d.lan_bandwidth) || Math.max(0, total - wan),
        sessions,
      };
    },
  },

  recentlyAdded: {
    label: 'Recently added',
    defaultInterval: 300,
    ready(cfg) {
      const i = cfg.integrations.tautulli;
      return !!(i && i.url && i.apiKey);
    },
    async run(cfg) {
      const integration = cfg.integrations.tautulli;
      const url = normalizeUrl(integration.url);
      const { res, json } = await request(
        `${url}/api/v2?apikey=${encodeURIComponent(integration.apiKey)}&cmd=get_recently_added&count=30`
      );
      if (!res.ok) fail(`Tautulli answered HTTP ${res.status}`);
      const r = json && json.response;
      if (!r || r.result !== 'success') fail((r && r.message) || 'Tautulli rejected the request');
      const raws = (r.data && r.data.recently_added) || [];
      const items = await attachTmdbIds(integration, raws, raws.map(mapRecentItem));
      return { items };
    },
  },

  watchHistory: {
    label: 'Watch history',
    defaultInterval: 300,
    ready(cfg) {
      const i = cfg.integrations.tautulli;
      return !!(i && i.url && i.apiKey);
    },
    async run(cfg) {
      const integration = cfg.integrations.tautulli;
      const url = normalizeUrl(integration.url);
      // the deep fetch, always: a card that excludes music drops the tracks
      // itself and still has a full list, and two cards can differ on that
      const { res, json } = await request(
        `${url}/api/v2?apikey=${encodeURIComponent(integration.apiKey)}&cmd=get_history&order_column=started&order_dir=desc&length=90`
      );
      if (!res.ok) fail(`Tautulli answered HTTP ${res.status}`);
      const r = json && json.response;
      if (!r || r.result !== 'success') fail((r && r.message) || 'Tautulli rejected the request');
      const raws = (r.data && r.data.data) || [];
      const items = (await attachTmdbIds(integration, raws, raws.map(mapHistoryItem)))
        .sort((a, b) => b.watchedAt - a.watchedAt)
        .slice(0, 90);
      return { items };
    },
  },

  userStats: {
    label: 'User stats',
    defaultInterval: 900,
    ready(cfg) {
      const i = cfg.integrations.tautulli;
      return !!(i && i.url && i.apiKey);
    },
    async run(cfg) {
      const integration = cfg.integrations.tautulli;
      const url = normalizeUrl(integration.url);
      // The card's time range setting picks the source: all-time totals come from
      // get_users_table, a windowed view from get_home_stats' top-users stat.
      const timeRange = integrationOption(cfg, 'tautulli', 'statsRange', 'all');
      if (timeRange !== 'all') {
        const { res, json } = await request(
          `${url}/api/v2?apikey=${encodeURIComponent(integration.apiKey)}&cmd=get_home_stats&grouping=0&time_range=${encodeURIComponent(timeRange)}&stats_type=duration&stats_count=50&stat_id=top_users`
        );
        if (!res.ok) fail(`Tautulli answered HTTP ${res.status}`);
        const r = json && json.response;
        if (!r || r.result !== 'success') fail((r && r.message) || 'Tautulli rejected the request');
        const stat = Array.isArray(r.data) ? r.data.find((s) => s.stat_id === 'top_users') : r.data;
        const items = ((stat && stat.rows) || [])
          .map((u) => ({
            id: u.user_id,
            name: u.friendly_name || u.user || 'Unknown',
            thumb: typeof u.user_thumb === 'string' && /^https?:\/\//i.test(u.user_thumb) ? u.user_thumb : '',
            plays: Number(u.total_plays) || 0,
            seconds: Number(u.total_duration) || 0,
            lastSeen: u.last_play ? Number(u.last_play) * 1000 : null,
          }))
          .filter((u) => u.plays > 0);
        return { items };
      }
      const { res, json } = await request(
        `${url}/api/v2?apikey=${encodeURIComponent(integration.apiKey)}&cmd=get_users_table&order_column=plays&order_dir=desc&length=50`
      );
      if (!res.ok) fail(`Tautulli answered HTTP ${res.status}`);
      const r = json && json.response;
      if (!r || r.result !== 'success') fail((r && r.message) || 'Tautulli rejected the request');
      const items = ((r.data && r.data.data) || [])
        .map((u) => ({
          id: u.user_id,
          name: u.friendly_name || u.username || 'Unknown',
          thumb: typeof u.user_thumb === 'string' && /^https?:\/\//i.test(u.user_thumb) ? u.user_thumb : '',
          plays: Number(u.plays) || 0,
          seconds: Number(u.duration) || 0,
          lastSeen: u.last_seen ? Number(u.last_seen) * 1000 : null,
        }))
        .filter((u) => u.plays > 0);
      return { items };
    },
  },

  libraryStats: {
    label: 'Library stats',
    defaultInterval: 1800,
    ready(cfg) {
      const i = cfg.integrations.tautulli;
      return !!(i && i.url && i.apiKey);
    },
    async run(cfg) {
      const integration = cfg.integrations.tautulli;
      const url = normalizeUrl(integration.url);
      const { res, json } = await request(
        `${url}/api/v2?apikey=${encodeURIComponent(integration.apiKey)}&cmd=get_libraries`
      );
      if (!res.ok) fail(`Tautulli answered HTTP ${res.status}`);
      const r = json && json.response;
      if (!r || r.result !== 'success') fail((r && r.message) || 'Tautulli rejected the request');
      const items = (Array.isArray(r.data) ? r.data : [])
        .filter((l) => Number(l.is_active) !== 0)
        .map((l) => ({
          id: l.section_id,
          name: l.section_name || 'Unknown',
          type: l.section_type || 'unknown',
          count: Number(l.count) || 0,
          parentCount: l.parent_count != null ? Number(l.parent_count) || 0 : null,
          childCount: l.child_count != null ? Number(l.child_count) || 0 : null,
          thumb: typeof l.thumb === 'string' && l.thumb.startsWith('/') ? l.thumb : '',
        }));
      return { items };
    },
  },

  jellyRequests: {
    label: 'Seerr requests',
    defaultInterval: 300,
    ready(cfg) {
      const i = cfg.integrations.seerr;
      return !!(i && i.url && i.apiKey);
    },
    async run(cfg) {
      const integration = cfg.integrations.seerr;
      const url = normalizeUrl(integration.url);
      const { res, json } = await request(
        `${url}/api/v1/request?take=20&sort=added&sortDirection=desc`,
        { headers: { 'X-Api-Key': integration.apiKey } }
      );
      if (res.status === 401 || res.status === 403) fail('The Seerr API key was rejected');
      if (!res.ok) fail(`Seerr answered HTTP ${res.status}`);
      const results = (json && json.results) || [];
      const items = await Promise.all(results.map(async (r) => {
        const type = (r.media && r.media.mediaType) === 'tv' || r.type === 'tv' ? 'tv' : 'movie';
        const tmdbId = r.media && r.media.tmdbId;
        const details = tmdbId
          ? await seerrMediaDetails(url, integration.apiKey, type, tmdbId).catch(() => ({ title: 'Unknown title', posterPath: null, year: null }))
          : { title: 'Unknown title', posterPath: null, year: null };
        const by = r.requestedBy || {};
        return {
          id: r.id,
          status: requestDisplayStatus(r),
          is4k: !!(r.is4k || (r.media && r.media.is4k)),
          type,
          tmdbId: Number(tmdbId) || null,
          title: details.title,
          year: details.year,
          posterPath: details.posterPath,
          user: by.displayName || by.username || by.plexUsername || 'Unknown',
          requestedAt: Date.parse(r.createdAt) || 0,
        };
      }));
      return { items };
    },
  },

  downloads: {
    label: 'Downloads',
    defaultInterval: 30,
    ready(cfg) {
      const i = cfg.integrations.sabnzbd;
      return !!(i && i.url && i.apiKey);
    },
    async run(cfg) {
      const integration = cfg.integrations.sabnzbd;
      const url = normalizeUrl(integration.url);
      const { res, json } = await request(
        `${url}/api?mode=queue&output=json&apikey=${encodeURIComponent(integration.apiKey)}`
      );
      if (!res.ok) fail(`SABnzbd answered HTTP ${res.status}`);
      if (json && json.error) fail(json.error);
      const q = json && json.queue;
      if (!q) fail('SABnzbd did not answer as expected');
      return {
        items: (q.slots || []).map((s) => ({
          id: s.nzo_id,
          name: s.filename || 'Unknown',
          status: s.status || 'Queued',
          percent: Math.min(100, Number(s.percentage) || 0),
          sizeMb: Number(s.mb) || 0,
          leftMb: Number(s.mbleft) || 0,
          timeleft: s.timeleft || null,
          category: s.cat && s.cat !== '*' ? s.cat : null,
        })),
        // queue-level totals: the header sums the whole queue, not just the slots
        count: Number(q.noofslots_total) || (q.slots || []).length,
        leftMb: Number(q.mbleft) || 0,
        totalMb: Number(q.mb) || 0,
        speedKbps: Number(q.kbpersec) || 0,
        paused: !!q.paused,
      };
    },
  },

  speedtests: {
    label: 'Speed tests',
    defaultInterval: 1800,
    ready(cfg) {
      const i = cfg.integrations.speedtest;
      return !!(i && i.url && i.apiKey);
    },
    async run(cfg) {
      const integration = cfg.integrations.speedtest;
      const url = normalizeUrl(integration.url);
      // sort=-created_at is essential: without it the API returns the OLDEST results
      const { res, json } = await request(`${url}/api/v1/results?per_page=20&sort=-created_at`, {
        headers: { Authorization: `Bearer ${integration.apiKey}` },
      });
      if (res.status === 401 || res.status === 403) fail('The API token was rejected');
      if (!res.ok) fail(`Speedtest Tracker answered HTTP ${res.status}`);
      const rows = (json && json.data) || [];
      const items = rows.map((r) => {
        // r.data is the raw Ookla payload (sometimes a JSON string); its
        // bandwidth fields are bytes/sec, the most reliable numbers available
        let raw = r.data;
        if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { raw = null; } }
        const bitsDown = (raw && raw.download && raw.download.bandwidth != null ? raw.download.bandwidth * 8 : null)
          ?? r.download_bits ?? r.download ?? 0;
        const bitsUp = (raw && raw.upload && raw.upload.bandwidth != null ? raw.upload.bandwidth * 8 : null)
          ?? r.upload_bits ?? r.upload ?? 0;
        const status = r.status ? String(r.status).toLowerCase() : '';
        const failed = status.includes('fail') || status.includes('error') || r.healthy === false;
        return {
          id: r.id,
          downloadMbps: Number(bitsDown) / 1e6 || 0,
          uploadMbps: Number(bitsUp) / 1e6 || 0,
          ping: Math.round(Number(r.ping ?? (raw && raw.ping && raw.ping.latency)) || 0),
          failed,
          server: (raw && raw.server && (raw.server.name || raw.server.host)) || r.server_name || null,
          when: Date.parse(r.created_at) || 0,
        };
      }).sort((a, b) => b.when - a.when).slice(0, 20);
      return { items };
    },
  },

  calendar: {
    label: 'Calendar',
    // only remote (TMDB/TVDB) poster urls are browser-loadable; arr-local paths are not
    pickPoster(images) {
      const p = Array.isArray(images) ? images.find((i) => i.coverType === 'poster') : null;
      return (p && p.remoteUrl) || null;
    },
    defaultInterval: 3600,
    ready(cfg) {
      return ['radarr', 'radarr4k', 'sonarr', 'sonarr4k'].some((id) => {
        const i = cfg.integrations[id];
        return !!(i && i.url && i.apiKey);
      });
    },
    async run(cfg) {
      // the widest window the card settings offer, fetched once; every Calendar
      // card narrows the list to its own look-ahead, look-behind, and release
      // types in the browser, so several cards share this one run. The window
      // opens at midnight so releases from earlier today count as "today".
      const start = new Date(new Date().setHours(0, 0, 0, 0) - CALENDAR_MAX_BEHIND * 86400000);
      const end = new Date(Date.now() + CALENDAR_MAX_AHEAD * 86400000);
      const range = `start=${start.toISOString()}&end=${end.toISOString()}`;
      const items = [];
      const errors = [];
      const releaseFields = [
        ['inCinemas', 'In cinemas', 'cinema'],
        ['digitalRelease', 'Digital release', 'digital'],
        ['physicalRelease', 'Physical release', 'physical'],
      ];

      for (const [id, is4k] of [['radarr', false], ['radarr4k', true]]) {
        const radarr = cfg.integrations[id];
        if (!radarr || !radarr.url || !radarr.apiKey) continue;
        try {
          const { res, json } = await request(
            `${normalizeUrl(radarr.url)}/api/v3/calendar?${range}&unmonitored=false`,
            { headers: { 'X-Api-Key': radarr.apiKey } }
          );
          if (!res.ok || !Array.isArray(json)) throw Object.assign(new Error(`Radarr answered HTTP ${res.status}`), { friendly: true });
          for (const m of json) {
            for (const [field, label, release] of releaseFields) {
              const ts = Date.parse(m[field]);
              if (ts && ts >= start.getTime() - 86400000 && ts <= end.getTime()) {
                items.push({ id: `${id}-m${m.id}-${field}`, mediaType: 'movie', is4k, release, title: m.title, info: label, when: ts, poster: this.pickPoster(m.images) });
              }
            }
          }
        } catch (e) {
          log.warn({ task: 'calendar', instance: id, err: e.message }, 'calendar instance failed');
          errors.push(friendlyError(e));
        }
      }

      for (const [id, is4k] of [['sonarr', false], ['sonarr4k', true]]) {
        const sonarr = cfg.integrations[id];
        if (!sonarr || !sonarr.url || !sonarr.apiKey) continue;
        try {
          const { res, json } = await request(
            `${normalizeUrl(sonarr.url)}/api/v3/calendar?${range}&unmonitored=false&includeSeries=true`,
            { headers: { 'X-Api-Key': sonarr.apiKey } }
          );
          if (!res.ok || !Array.isArray(json)) throw Object.assign(new Error(`Sonarr answered HTTP ${res.status}`), { friendly: true });
          // Several episodes of one series landing the same day (a season drop,
          // a double bill) fold into one entry, S01E01-E03, rather than one row each.
          const groups = new Map();
          for (const e of json) {
            const when = Date.parse(e.airDateUtc) || 0;
            const seriesId = (e.series && e.series.id) || e.seriesId || e.id;
            const key = `${seriesId}-${e.seasonNumber}-${new Date(when).toDateString()}`;
            const g = groups.get(key) || { eps: [], when };
            g.eps.push(e);
            if (when && when < g.when) g.when = when;
            groups.set(key, g);
          }
          for (const g of groups.values()) {
            const eps = g.eps.sort((a, b) => (a.episodeNumber || 0) - (b.episodeNumber || 0));
            const first = eps[0];
            const last = eps[eps.length - 1];
            const season = pad2(first.seasonNumber || 0);
            const code = eps.length > 1
              ? `S${season}E${pad2(first.episodeNumber || 0)}-E${pad2(last.episodeNumber || 0)}`
              : `S${season}E${pad2(first.episodeNumber || 0)}`;
            // Episode 1 of a season is a premiere the card badges; specials (season 0)
            // never are, and a season-drop group qualifies through its lowest episode.
            const seasonNo = first.seasonNumber || 0;
            const premiere = seasonNo > 0 && first.episodeNumber === 1
              ? (seasonNo === 1 ? 'series' : 'season')
              : undefined;
            items.push({
              id: `${id}-s${first.id}`,
              mediaType: 'series',
              is4k,
              title: (first.series && first.series.title) || first.title,
              info: eps.length > 1 ? `${code} · ${eps.length} episodes` : `${code} · ${first.title}`,
              when: g.when,
              poster: this.pickPoster(first.series && first.series.images),
              ...(premiere ? { premiere } : {}),
            });
          }
        } catch (e) {
          log.warn({ task: 'calendar', instance: id, err: e.message }, 'calendar instance failed');
          errors.push(friendlyError(e));
        }
      }

      if (!items.length && errors.length) fail(errors.join(' · '));
      items.sort((a, b) => a.when - b.when);
      // generous: the per-card row budget is applied after the card's own filter
      return { items: items.slice(0, 400) };
    },
  },

  indexers: {
    label: 'Indexers',
    defaultInterval: 900,
    ready(cfg) {
      const i = cfg.integrations.prowlarr;
      return !!(i && i.url && i.apiKey);
    },
    async run(cfg) {
      const integration = cfg.integrations.prowlarr;
      const url = normalizeUrl(integration.url);
      const headers = { 'X-Api-Key': integration.apiKey };
      const [list, status, stats] = await Promise.all([
        request(`${url}/api/v1/indexer`, { headers }),
        request(`${url}/api/v1/indexerstatus`, { headers }),
        request(`${url}/api/v1/indexerstats`, { headers }).catch((e) => {
          log.debug({ err: e.message }, 'prowlarr indexerstats unavailable');
          return { json: null };
        }),
      ]);
      if (list.res.status === 401 || list.res.status === 403) fail('The Prowlarr API key was rejected');
      if (!list.res.ok || !Array.isArray(list.json)) fail(`Prowlarr answered HTTP ${list.res.status}`);
      const failing = new Set(
        (Array.isArray(status.json) ? status.json : []).map((s) => s.indexerId)
      );
      const statRows = (stats.json && (stats.json.indexers || stats.json)) || [];
      const byId = {};
      for (const s of Array.isArray(statRows) ? statRows : []) {
        byId[s.indexerId] = { grabs: Number(s.numberOfGrabs) || 0, queries: Number(s.numberOfQueries) || 0 };
      }
      // private trackers carry a "VIP Expiration" date in their fields
      const vipExpires = (i) => {
        const f = (Array.isArray(i.fields) ? i.fields : []).find((x) => x && /vipExpiration/i.test(String(x.name || '')));
        const ts = f && f.value ? Date.parse(String(f.value)) : NaN;
        return Number.isFinite(ts) ? ts : null;
      };
      const items = list.json.map((i) => ({
        id: i.id,
        name: i.name,
        protocol: i.protocol || null,
        privacy: i.privacy || null,
        vipExpires: vipExpires(i),
        enabled: !!i.enable,
        failing: failing.has(i.id),
        grabs: byId[i.id] ? byId[i.id].grabs : null,
        queries: byId[i.id] ? byId[i.id].queries : null,
      })).sort((a, b) => (a.enabled === b.enabled
        ? ((b.grabs || 0) - (a.grabs || 0) || a.name.localeCompare(b.name))
        : a.enabled ? -1 : 1));
      return { items };
    },
  },

  docker: {
    label: 'Docker',
    defaultInterval: 60,
    ready() {
      return fs.existsSync(DOCKER_SOCK);
    },
    async run() {
      const { status, json } = await dockerRequest('GET', '/containers/json?all=1');
      if (status !== 200 || !Array.isArray(json)) fail(`Docker answered HTTP ${status}`);
      const items = json.map((c) => ({
        id: c.Id.slice(0, 12),
        name: ((c.Names && c.Names[0]) || c.Id.slice(0, 12)).replace(/^\//, ''),
        image: c.Image || '',
        state: c.State || 'unknown',
        status: c.Status || '',
      })).sort((a, b) => ((a.state === 'running') === (b.state === 'running')
        ? a.name.localeCompare(b.name)
        : a.state === 'running' ? -1 : 1));
      return { items };
    },
  },

  // The array as Unraid itself sees it: every device with temp and status,
  // per-disk filesystem usage, pools with their member devices, and the
  // parity check. fs figures arrive in decimal KB, device sizes in KiB.
  unraidArray: {
    label: 'Unraid array',
    defaultInterval: 60,
    ready(cfg) {
      const i = cfg.integrations.unraid;
      return !!(i && i.url && i.apiKey);
    },
    async run(cfg) {
      const i = cfg.integrations.unraid;
      const DISK = 'name device size status temp isSpinning numErrors fsSize fsFree fsUsed';
      const PAR = 'name device size status temp isSpinning numErrors';
      const query = (withParity) => `{ array { state capacity { kilobytes { free used total } } parities { ${PAR} } disks { ${DISK} } caches { ${DISK} } ${withParity ? 'parityCheckStatus { status progress running paused correcting speed date duration errors }' : ''} } }`;
      let { res, json } = await unraidGraphql(i, query(true));
      if (json && Array.isArray(json.errors) && JSON.stringify(json.errors).includes('parityCheckStatus')) {
        // api before 4.16 has no parityCheckStatus; ask again without it
        ({ res, json } = await unraidGraphql(i, query(false)));
      }
      if (res.status === 401) fail('The API key was rejected');
      if (res.status === 403 || unraidForbidden(json)) fail('The key lacks permission, create it with the Viewer role');
      if (res.status === 404) fail('The Unraid API is not running, needs Unraid 7.2+, or the Unraid Connect plugin on 6.12+');
      const arr = json && json.data && json.data.array;
      if (!res.ok || !arr) {
        const msg = json && Array.isArray(json.errors) && json.errors[0] && json.errors[0].message;
        fail(msg ? `Unraid answered: ${String(msg).slice(0, 120)}` : `Unraid answered HTTP ${res.status}`);
      }
      const kb = (v) => (Number(v) || 0) * 1000;
      const kib = (v) => (Number(v) || 0) * 1024;
      const fsOf = (d) => (d.fsSize != null && Number(d.fsSize) > 0
        ? { size: kb(d.fsSize), used: kb(d.fsUsed), free: kb(d.fsFree), percent: Math.min(100, Math.max(0, (Number(d.fsUsed) / Number(d.fsSize)) * 100)) }
        : null);
      const device = (d) => ({
        name: String(d.name || ''),
        device: String(d.device || ''),
        size: kib(d.size),
        temp: Number.isFinite(Number(d.temp)) ? Number(d.temp) : null,
        status: String(d.status || ''),
        ok: d.status === 'DISK_OK',
        spinning: d.isSpinning !== false,
        errors: Number(d.numErrors) || 0,
      });
      const present = (d) => d && d.status !== 'DISK_NP';
      const disks = (Array.isArray(arr.disks) ? arr.disks : []).filter(present).map((d) => {
        const m = /^disk(\d+)$/.exec(String(d.name || ''));
        return { ...device(d), label: m ? `Disk ${m[1]}` : String(d.name || 'Disk'), fs: fsOf(d) };
      });
      const parities = (Array.isArray(arr.parities) ? arr.parities : []).filter(present).map((d, idx) => ({
        ...device(d), label: idx ? `Parity ${idx + 1}` : 'Parity',
      }));
      // pools arrive one entry per member slot (cache, cache2, ...); the
      // mounted member carries the pool's filesystem figures
      const groups = new Map();
      for (const c of Array.isArray(arr.caches) ? arr.caches : []) {
        if (!present(c)) continue;
        const base = String(c.name || '').replace(/\d+$/, '') || 'pool';
        const g = groups.get(base) || { name: base, label: base.charAt(0).toUpperCase() + base.slice(1), fs: null, devices: [] };
        const f = fsOf(c);
        if (f && !g.fs) g.fs = f;
        g.devices.push(device(c));
        groups.set(base, g);
      }
      const cap = arr.capacity && arr.capacity.kilobytes;
      const capacity = cap && Number(cap.total) > 0
        ? { size: kb(cap.total), used: kb(cap.used), free: kb(cap.free), percent: Math.min(100, Math.max(0, (Number(cap.used) / Number(cap.total)) * 100)) }
        : null;
      const pc = arr.parityCheckStatus;
      const parity = pc ? {
        status: String(pc.status || ''),
        progress: pc.progress != null && Number.isFinite(Number(pc.progress)) ? Number(pc.progress) : null,
        running: !!pc.running,
        paused: !!pc.paused,
        correcting: !!pc.correcting,
        speed: pc.speed != null ? String(pc.speed) : null,
        date: Date.parse(pc.date) || null,
        duration: Number(pc.duration) || null,
        errors: Number(pc.errors) || 0,
      } : null;
      return { state: String(arr.state || ''), capacity, disks, parities, pools: [...groups.values()], parity };
    },
  },

  weather: {
    label: 'Weather',
    defaultInterval: 900,
    ready(cfg) {
      const w = cfg.widgets.weather;
      return !!(w && w.enabled && w.location);
    },
    async run(cfg) {
      const w = cfg.widgets.weather;
      const geo = await geocode(w.location);
      const units = w.units === 'fahrenheit' ? 'fahrenheit' : 'celsius';
      const { res, json } = await request(
        `https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}` +
        `&current=temperature_2m,weather_code,is_day&temperature_unit=${units}`
      );
      if (!res.ok || !json || !json.current) fail('Open-Meteo did not answer as expected');
      return {
        temp: Math.round(json.current.temperature_2m),
        unit: units === 'fahrenheit' ? '°F' : '°C',
        code: json.current.weather_code,
        isDay: !!json.current.is_day,
        place: geo.label,
      };
    },
  },

  // The dynamic background: every run checks each theme that has a picture
  // picked for it and fetches a new one once the task's interval has passed
  // since the last (so a restart or "run now" never burns a fetch early; the
  // "New picture now" button forces one). The cache holds the status per theme.
  dynamicBackground: {
    label: 'Background picture',
    defaultInterval: 86400,
    ready(cfg) {
      return THEME_IDS.some((id) => {
        const bg = cfg.appearance.byTheme[id] && cfg.appearance.byTheme[id].background;
        return !!(bg && bg.dynamic && bg.dynamic.enabled);
      });
    },
    async run(cfg) {
      const themes = {};
      const errors = [];
      for (const id of THEME_IDS) {
        const bg = cfg.appearance.byTheme[id] && cfg.appearance.byTheme[id].background;
        if (!bg || !bg.dynamic || !bg.dynamic.enabled) continue;
        const st = await refreshDynamicBackground(id, false);
        if (st) {
          themes[id] = { source: bg.dynamic.source, fetchedAt: st.fetchedAt || null, credit: st.credit || null, error: st.error || null };
          if (st.error) errors.push(`${id}: ${st.error}`);
        }
      }
      if (errors.length && !Object.values(themes).some((t) => t.fetchedAt)) fail(errors.join(' · '));
      return { themes };
    },
  },

  // ---- TMDB cards: library-agnostic, straight from TMDB ----
  // Both release lists are filtered to match their names: TMDB pads now_playing
  // with films still weeks out and upcoming with films already showing. The
  // window opens at midnight so a release today counts on both sides.
  // Films and series both, always; each card filters to what it wants.
  // Series come from discover by first air date, the premiere being the
  // series' "release".
  tmdbReleased: {
    label: 'Recently released',
    defaultInterval: 21600,
    ready: tmdbReady,
    async run(cfg) {
      const region = integrationOption(cfg, 'tmdb', 'region', 'US');
      const endOfToday = new Date().setHours(23, 59, 59, 999);
      const [movies, series] = await Promise.all([
        tmdbFetch(cfg, '/movie/now_playing', { language: 'en-US', page: '1', region }),
        tmdbFetch(cfg, '/discover/tv', {
          language: 'en-US', page: '1', sort_by: 'popularity.desc',
          'first_air_date.gte': tmdbDay(-30), 'first_air_date.lte': tmdbDay(0),
        }).catch(() => ({ results: [] })),
      ]);
      const items = [
        ...(Array.isArray(movies.results) ? movies.results : []).map((r) => mapTmdbItem(r, 'movie')),
        ...(Array.isArray(series.results) ? series.results : []).map((r) => mapTmdbItem(r, 'tv')),
      ]
        .filter((m) => m.releaseDate && m.releaseDate <= endOfToday)
        .sort((a, b) => b.releaseDate - a.releaseDate);
      return { items: items.slice(0, 40) };
    },
  },

  tmdbUpcoming: {
    label: 'Upcoming',
    defaultInterval: 21600,
    ready: tmdbReady,
    async run(cfg) {
      const region = integrationOption(cfg, 'tmdb', 'region', 'US');
      const startOfToday = new Date().setHours(0, 0, 0, 0);
      const [movies, series] = await Promise.all([
        tmdbFetch(cfg, '/movie/upcoming', { language: 'en-US', page: '1', region }),
        tmdbFetch(cfg, '/discover/tv', {
          language: 'en-US', page: '1', sort_by: 'popularity.desc',
          'first_air_date.gte': tmdbDay(0), 'first_air_date.lte': tmdbDay(60),
        }).catch(() => ({ results: [] })),
      ]);
      const items = [
        ...(Array.isArray(movies.results) ? movies.results : []).map((r) => mapTmdbItem(r, 'movie')),
        ...(Array.isArray(series.results) ? series.results : []).map((r) => mapTmdbItem(r, 'tv')),
      ]
        .filter((m) => m.releaseDate && m.releaseDate >= startOfToday)
        .sort((a, b) => a.releaseDate - b.releaseDate);
      return { items: items.slice(0, 40) };
    },
  },

  // Trending keeps TMDB's own order: it is a popularity ranking, and the rank is
  // what the card shows. People can slip in under "all" and are dropped.
  tmdbTrending: {
    label: 'Trending',
    defaultInterval: 21600,
    ready: tmdbReady,
    async run(cfg) {
      const window = integrationOption(cfg, 'tmdb', 'trendingWindow', 'day');
      const json = await tmdbFetch(cfg, `/trending/all/${window}`, { language: 'en-US' });
      const items = (Array.isArray(json.results) ? json.results : [])
        .filter((r) => r.media_type !== 'person')
        .map((r) => mapTmdbItem(r, r.media_type === 'tv' ? 'tv' : 'movie'));
      return { items: items.slice(0, 20) };
    },
  },

  // ---- System: Glances ----
  system: {
    label: 'System',
    defaultInterval: 15,
    ready(cfg) {
      const i = cfg.integrations.glances;
      return !!(i && i.url);
    },
    async run(cfg) {
      const i = cfg.integrations.glances;
      const get = (plugin) => glancesGet(i, plugin);
      // any plugin can be switched off in Glances; only cpu, mem, and load are required
      const opt = (plugin) => get(plugin).catch((e) => {
        log.debug({ plugin, err: e.message }, 'glances plugin unavailable');
        return null;
      });
      const [cpu, mem, load, memswap, fsRaw, diskio, network, sensors, uptime, sys, quick, containerList] = await Promise.all([
        get('cpu'), get('mem'), get('load'),
        opt('memswap'), opt('fs'), opt('diskio'), opt('network'), opt('sensors'), opt('uptime'), opt('system'), opt('quicklook'),
        opt('containers'),
      ]);
      if (!cpu || typeof cpu !== 'object' || !mem || typeof mem !== 'object' || !load || typeof load !== 'object') {
        fail('Reached the host, but it does not answer like Glances (check the port)');
      }
      const cores = Number(load.cpucore) || Number(cpu.cpucore) || Number(quick && quick.cpu_log_core) || 1;
      const min1 = Number(load.min1) || 0;
      const temp = pickCpuTemp(sensors);
      const net = pickInterfaces(network);
      const disks = pickDisks(diskio);
      const swap = memswap && typeof memswap === 'object' && Number(memswap.total) > 0
        ? { percent: Number(memswap.percent) || 0, used: Number(memswap.used) || 0, total: Number(memswap.total) || 0 }
        : null;
      const data = {
        host: {
          hostname: String((sys && sys.hostname) || ''),
          // the distro name alone: hr_name is the long form with the bitness and kernel bolted on
          os: glancesOsName(sys),
          cpuName: String((quick && quick.cpu_name) || ''),
          cores: Number(quick && quick.cpu_phys_core) || cores,
          threads: Number(quick && quick.cpu_log_core) || cores,
        },
        uptimeSec: parseUptime(uptime),
        cpu: { total: Number(cpu.total) || 0, user: Number(cpu.user) || 0, system: Number(cpu.system) || 0, iowait: Number(cpu.iowait) || 0 },
        load: { min1, min5: Number(load.min5) || 0, min15: Number(load.min15) || 0, cores, pct: Math.round((min1 / cores) * 1000) / 10 },
        temp,
        mem: { percent: Number(mem.percent) || 0, used: Number(mem.used) || 0, total: Number(mem.total) || 0, available: Number(mem.available) || 0 },
        swap,
        fs: listMounts(fsRaw),
        diskio: disks,
        net,
        // the largest count the card settings offer; each card slices its own
        containers: Array.isArray(containerList) ? topContainers(containerList, 8) : null,
      };
      // a fresh Glances host starts a fresh history
      if (systemHistory.url !== i.url) { systemHistory.url = i.url; systemHistory.samples = []; }
      systemHistory.samples.push({
        t: Date.now(),
        cpu: data.cpu.total, mem: data.mem.percent, swap: swap ? swap.percent : null, load: data.load.pct,
        temp: temp ? temp.value : null,
        rx: net ? net.rx : null, tx: net ? net.tx : null,
        // per interface too, so a card pinned to one interface graphs that one
        ifs: net ? Object.fromEntries(net.ifaces.map((n) => [n.name, [n.rx, n.tx]])) : null,
        rd: disks ? disks.read : null, wr: disks ? disks.write : null,
      });
      if (systemHistory.samples.length > SYSTEM_HISTORY_SIZE) systemHistory.samples.splice(0, systemHistory.samples.length - SYSTEM_HISTORY_SIZE);
      data.history = systemHistory.samples.slice();
      return data;
    },
  },
};

const dataCache = {};
const taskTimers = {};
const taskRetryTimers = {};
const taskStats = {}; // id -> { runs, failures, lastMs } (in-memory, resets on restart)

function taskInterval(cfg, id) {
  const entry = cfg.tasks[id];
  const secs = entry && Number(entry.interval);
  return Math.max(10, secs || TASKS[id].defaultInterval);
}

async function runTask(id) {
  const cfg = loadConfig();
  const task = TASKS[id];
  if (!task.ready(cfg)) {
    dataCache[id] = { ok: false, error: 'notConfigured', fetchedAt: Date.now() };
    return dataCache[id];
  }
  const started = Date.now();
  const stats = taskStats[id] || (taskStats[id] = { runs: 0, failures: 0, lastMs: 0 });
  const wasFailing = dataCache[id] && dataCache[id].ok === false && dataCache[id].error !== 'notConfigured';
  try {
    const data = await task.run(cfg);
    dataCache[id] = { ok: true, data, fetchedAt: Date.now() };
    if (wasFailing) log.info({ task: id, ms: Date.now() - started }, 'task recovered');
    else log.debug({ task: id, ms: Date.now() - started }, 'task ok');
  } catch (e) {
    const friendly = friendlyError(e);
    dataCache[id] = { ok: false, error: friendly, fetchedAt: Date.now() };
    stats.failures++;
    // keep the message so the Tasks tab can say what failed even after a recovery
    stats.lastError = friendly;
    stats.lastFailedAt = Date.now();
    // friendly errors are expected upstream conditions; the rest are network faults or bugs
    log[e.friendly ? 'warn' : 'error']({ task: id, ms: Date.now() - started, err: e }, `task failed: ${friendly}`);
    // a transient fault heals itself: one quick retry instead of waiting out
    // the whole interval; the regular schedule takes over after that
    if (!taskRetryTimers[id]) {
      taskRetryTimers[id] = setTimeout(() => {
        delete taskRetryTimers[id];
        runTask(id);
      }, 45000);
      log.debug({ task: id }, 'retry in 45s');
    }
  }
  stats.runs++;
  stats.lastMs = Date.now() - started;
  return dataCache[id];
}

function scheduleTasks() {
  const cfg = loadConfig();
  for (const id of Object.keys(TASKS)) {
    clearInterval(taskTimers[id]);
    clearTimeout(taskRetryTimers[id]);
    delete taskRetryTimers[id];
    runTask(id);
    log.debug({ task: id, interval: taskInterval(cfg, id) }, 'task scheduled');
    taskTimers[id] = setInterval(() => runTask(id), taskInterval(cfg, id) * 1000);
  }
  log.info({ tasks: Object.keys(TASKS).length }, 'tasks scheduled');
}

// ---------- routes ----------

// ---- uploaded background image (Settings -> Appearance -> Background -> Image) ----
// One image at a time, stored in the data folder as background.<ext>; a new upload
// replaces it and the ?v= stamp in the saved URL busts browser caches.
const BG_IMAGE_BASE = path.join(DATA_DIR, 'background');
const BG_IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', ico: 'image/x-icon' };

function sniffImageExt(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  if (buf.length > 6 && buf.subarray(0, 4).toString('ascii') === 'GIF8') return 'gif';
  if (buf.length > 4 && buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'ico';
  return null;
}

app.post('/api/background', express.raw({ type: () => true, limit: '15mb' }), (req, res) => {
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) {
    return res.status(400).json({ ok: false, error: 'Send the image file as the request body' });
  }
  const ext = sniffImageExt(buf);
  if (!ext) {
    return res.status(400).json({ ok: false, error: 'That file is not an image, PNG, JPEG, WebP, and GIF work' });
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  for (const e of Object.keys(BG_IMAGE_TYPES)) {
    try { fs.unlinkSync(BG_IMAGE_BASE + '.' + e); } catch {}
  }
  fs.writeFileSync(BG_IMAGE_BASE + '.' + ext, buf);
  const url = '/api/background?v=' + Date.now();
  // Every theme shares this one file, and it is served immutable, so any theme
  // still holding the previous ?v= stamp would keep showing the old image from
  // cache. Re-stamp them all here rather than only the theme being edited.
  const cfg = loadConfig();
  let restamped = false;
  for (const id of THEME_IDS) {
    const entry = cfg.appearance.byTheme[id];
    if (entry && entry.background.url.startsWith('/api/background')) {
      entry.background.url = url;
      restamped = true;
    }
  }
  if (restamped) saveConfig(cfg);
  res.json({ ok: true, url });
});

app.get('/api/background', (req, res) => {
  for (const [ext, mime] of Object.entries(BG_IMAGE_TYPES)) {
    const p = BG_IMAGE_BASE + '.' + ext;
    if (fs.existsSync(p)) {
      res.set('Content-Type', mime);
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
      return res.sendFile(p);
    }
  }
  res.status(404).json({ ok: false, error: 'No background image has been uploaded yet' });
});

// ---- dynamic backgrounds ----
// One picture per theme, fetched from the chosen source and stored on disk so
// the page never hot-links the source on every load. State (when, from what,
// the credit) lives beside the files. The page's URL carries a ?v= stamp, so
// the file is served immutable like an upload.
const DYNAMIC_BG_DIR = path.join(DATA_DIR, 'dynamic-bg');
const DYNAMIC_STATE_PATH = path.join(DYNAMIC_BG_DIR, 'state.json');
const DYNAMIC_MAX_BYTES = 25 * 1024 * 1024;
const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) NestX/' + pkg.version;

function readDynamicState() {
  try { return JSON.parse(fs.readFileSync(DYNAMIC_STATE_PATH, 'utf8')) || {}; } catch { return {}; }
}
function writeDynamicState(state) {
  fs.mkdirSync(DYNAMIC_BG_DIR, { recursive: true });
  fs.writeFileSync(DYNAMIC_STATE_PATH, JSON.stringify(state, null, 2));
}
function dynamicFile(themeId) {
  for (const ext of Object.keys(BG_IMAGE_TYPES)) {
    const f = path.join(DYNAMIC_BG_DIR, `${themeId}.${ext}`);
    if (fs.existsSync(f)) return { file: f, mime: BG_IMAGE_TYPES[ext] };
  }
  return null;
}

// Each source answers { image, credit, link }: the image URL to download and
// who to thank. Bing: the day's picture, UHD. Wallhaven: a random pick from
// this month's top wallpapers matching the category, 1440p or better, wide.
// Picsum: a random photo from Lorem Picsum's Unsplash set.
const DYNAMIC_PICKERS = {
  async bing() {
    const { res, json } = await request('https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=en-US', { headers: { 'User-Agent': BROWSER_UA }, timeoutMs: 15000 });
    const img = json && Array.isArray(json.images) && json.images[0];
    if (!res.ok || !img || !img.urlbase) fail('Bing did not answer with a picture');
    return {
      image: `https://www.bing.com${img.urlbase}_UHD.jpg`,
      fallback: img.url ? `https://www.bing.com${img.url}` : null,
      credit: String(img.copyright || 'Bing picture of the day').slice(0, 200),
      link: typeof img.copyrightlink === 'string' && /^https?:/.test(img.copyrightlink) ? img.copyrightlink : 'https://www.bing.com',
    };
  },
  async wallhaven(category) {
    const tags = WALLHAVEN_CATEGORIES[category] ?? 'landscape';
    const params = new URLSearchParams({
      categories: category === 'anime' ? '010' : '100', purity: '100', sorting: 'toplist', topRange: '1M',
      atleast: '2560x1440', ratios: '16x9,16x10,21x9', q: tags,
    });
    const { res, json } = await request(`https://wallhaven.cc/api/v1/search?${params}`, { headers: { 'User-Agent': BROWSER_UA }, timeoutMs: 15000 });
    const list = json && Array.isArray(json.data) ? json.data.filter((w) => w && typeof w.path === 'string') : [];
    if (res.status === 429) fail('Wallhaven is rate limiting, try again in a minute');
    if (!res.ok || !list.length) fail('Wallhaven had no wallpapers for that category');
    const w = list[Math.floor(Math.random() * list.length)];
    return { image: w.path, credit: `Wallhaven, ${w.resolution || ''} by ${w.uploader && w.uploader.username ? w.uploader.username : 'an uploader'}`.trim(), link: w.url || 'https://wallhaven.cc' };
  },
  async picsum() {
    // a GET redirects to the photo; the id is in the Location, no download yet
    const res = await fetch('https://picsum.photos/2560/1440', { redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': BROWSER_UA } });
    const location = res.headers.get('location') || '';
    const id = (/\/id\/(\d+)\//.exec(location) || [])[1];
    if (!id) fail('Lorem Picsum did not answer with a picture');
    let credit = 'Lorem Picsum';
    let link = 'https://picsum.photos';
    const info = await request(`https://picsum.photos/id/${id}/info`, { timeoutMs: 10000 }).catch(() => null);
    if (info && info.json && info.json.author) { credit = `Photo by ${info.json.author} on Unsplash`; link = info.json.url || link; }
    return { image: `https://picsum.photos/id/${id}/2560/1440`, credit, link };
  },

};

async function downloadImage(url) {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30000), headers: { 'User-Agent': BROWSER_UA, Accept: 'image/*' } });
  if (!res.ok) fail(`The picture could not be downloaded (HTTP ${res.status})`);
  const len = Number(res.headers.get('content-length')) || 0;
  if (len > DYNAMIC_MAX_BYTES) fail('The picture is larger than 25 MB, skipped');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > DYNAMIC_MAX_BYTES) fail('The picture is larger than 25 MB, skipped');
  const ext = sniffImageExt(buf);
  if (!ext || ext === 'ico') fail('The source did not send an image');
  return { buf, ext };
}

const dynamicInFlight = {};

// Fetches a new picture for a theme when due: the source or category changed,
// the refresh period elapsed, or the file is missing; force skips the clock.
// Points the theme's background URL at the stored file on success and records
// the error otherwise, so the settings page can say what happened.
async function refreshDynamicBackground(themeId, force) {
  if (dynamicInFlight[themeId]) return dynamicInFlight[themeId];
  const run = (async () => {
    const cfg = loadConfig();
    const entry = cfg.appearance.byTheme[themeId];
    const bg = entry && entry.background;
    if (!bg || !bg.dynamic || !bg.dynamic.enabled) return null;
    const key = `${bg.dynamic.source}:${bg.dynamic.source === 'wallhaven' ? bg.dynamic.category : ''}`;
    const state = readDynamicState();
    const cur = state[themeId] || {};
    // the picture is replaced on the Background picture task's schedule
    const period = taskInterval(cfg, 'dynamicBackground') * 1000;
    // due once the picture is at least half an interval old: the task tick
    // never lands exactly on the age, so a full-interval test would skip every
    // other tick and double the cadence; a restart still keeps a fresh picture
    const due = force || cur.key !== key || !cur.fetchedAt || Date.now() - cur.fetchedAt >= period / 2 || !dynamicFile(themeId);
    if (!due) return cur;
    try {
      const pick = await DYNAMIC_PICKERS[bg.dynamic.source](bg.dynamic.category);
      let got;
      try { got = await downloadImage(pick.image); }
      catch (e) { if (pick.fallback) got = await downloadImage(pick.fallback); else throw e; }
      fs.mkdirSync(DYNAMIC_BG_DIR, { recursive: true });
      for (const e of Object.keys(BG_IMAGE_TYPES)) { try { fs.unlinkSync(path.join(DYNAMIC_BG_DIR, `${themeId}.${e}`)); } catch {} }
      fs.writeFileSync(path.join(DYNAMIC_BG_DIR, `${themeId}.${got.ext}`), got.buf);
      const fetchedAt = Date.now();
      log.info({ theme: themeId, source: bg.dynamic.source, bytes: got.buf.length }, 'background picture fetched');
      const next = { key, fetchedAt, credit: pick.credit, link: pick.link, error: null };
      state[themeId] = next;
      writeDynamicState(state);
      // the page points at the stored file; re-read the config, the download took a while
      const fresh = loadConfig();
      const target = fresh.appearance.byTheme[themeId];
      if (target && target.background.dynamic && target.background.dynamic.enabled) {
        target.background.type = 'image';
        target.background.url = `/api/background/dynamic/${themeId}?v=${fetchedAt}`;
        saveConfig(fresh);
      }
      return next;
    } catch (e) {
      log.warn({ theme: themeId, source: bg.dynamic.source, err: e }, 'background picture fetch failed');
      const next = { ...cur, key: cur.key === key ? cur.key : cur.key, error: friendlyError(e), erroredAt: Date.now() };
      state[themeId] = next;
      writeDynamicState(state);
      return next;
    }
  })();
  dynamicInFlight[themeId] = run;
  try { return await run; } finally { delete dynamicInFlight[themeId]; }
}

app.get('/api/background/dynamic/:theme', (req, res) => {
  const theme = String(req.params.theme || '');
  if (!THEME_IDS.includes(theme)) return res.status(404).json({ ok: false, error: 'Unknown theme' });
  const f = dynamicFile(theme);
  if (!f) return res.status(404).json({ ok: false, error: 'No picture has been fetched for this theme yet' });
  res.set('Content-Type', f.mime);
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(f.file);
});

app.post('/api/background/dynamic/refresh', async (req, res) => {
  try {
  const theme = String((req.body && req.body.theme) || '');
  if (!THEME_IDS.includes(theme)) return res.status(400).json({ ok: false, error: 'Unknown theme' });
  const state = await refreshDynamicBackground(theme, true);
  if (!state) return res.status(400).json({ ok: false, error: 'Dynamic background is switched off for this theme' });
  const cfg = loadConfig();
  res.json({ ok: !state.error, error: state.error || null, state, url: cfg.appearance.byTheme[theme].background.url });
  } catch (e) {
    log.error({ err: e }, 'background refresh failed');
    res.status(500).json({ ok: false, error: friendlyError(e) });
  }
});

const BOOKMARK_ICON_DIR = path.join(DATA_DIR, 'bookmark-icons');

function deleteBookmarkIcon(id) {
  for (const ext of Object.keys(BG_IMAGE_TYPES)) {
    try { fs.unlinkSync(path.join(BOOKMARK_ICON_DIR, id + '.' + ext)); } catch {}
  }
}

app.post('/api/bookmark-icon/:id', express.raw({ type: () => true, limit: '2mb' }), (req, res) => {
  const { id } = req.params;
  if (!SAFE_ID_RE.test(id)) return res.status(400).json({ ok: false, error: 'Bad bookmark id' });
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) {
    return res.status(400).json({ ok: false, error: 'Send the image file as the request body' });
  }
  const ext = sniffImageExt(buf);
  if (!ext) {
    return res.status(400).json({ ok: false, error: 'That file is not an image, PNG, JPEG, WebP, GIF, and ICO work' });
  }
  fs.mkdirSync(BOOKMARK_ICON_DIR, { recursive: true });
  deleteBookmarkIcon(id);
  fs.writeFileSync(path.join(BOOKMARK_ICON_DIR, id + '.' + ext), buf);
  res.json({ ok: true, url: '/api/bookmark-icon/' + id + '?v=' + Date.now() });
});

app.get('/api/bookmark-icon/:id', (req, res) => {
  const { id } = req.params;
  if (!SAFE_ID_RE.test(id)) return res.status(400).end();
  for (const [ext, mime] of Object.entries(BG_IMAGE_TYPES)) {
    const p = path.join(BOOKMARK_ICON_DIR, id + '.' + ext);
    if (fs.existsSync(p)) {
      res.set('Content-Type', mime);
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
      return res.sendFile(p);
    }
  }
  res.status(404).end();
});

// what is running: the package version, the commit the image was built from,
// and when (both stamped into the image by the workflow; "dev" when run from a checkout)
const ABOUT = {
  version: pkg.version,
  build: String(process.env.NESTX_BUILD || 'dev').slice(0, 7),
  builtAt: Date.parse(process.env.NESTX_BUILD_DATE || '') || null,
};

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', app: 'NestX', ...ABOUT });
});

app.get('/api/config', (req, res) => {
  const cfg = loadConfig();
  const state = readDynamicState();
  for (const id of THEME_IDS) {
    const entry = cfg.appearance.byTheme[id];
    if (entry) entry.background.dynamicInfo = state[id] || null;
  }
  res.json({ ...cfg, about: ABOUT });
});

// Merges only the top-level sections present in the body: integrations, tasks, layout.
app.post('/api/config', async (req, res) => {
  try {
  const body = req.body || {};
  const cfg = loadConfig();
  let touched = false;
  let reschedule = false;
  const dynamicNow = [];

  if (body.integrations && typeof body.integrations === 'object') {
    const integrations = {};
    for (const [id, value] of Object.entries(body.integrations)) {
      if (!TESTERS[id] || !value || typeof value !== 'object') continue;
      integrations[id] = {
        url: String(value.url || '').trim(),
        apiKey: String(value.apiKey || '').trim(),
        ...(BASIC_AUTH_SERVICES.has(id) ? { username: String(value.username || '').trim() } : {}),
        ...(INTEGRATION_OPTIONS[id] ? { options: sanitizeIntegrationOptions(id, value.options) } : {}),
      };
    }
    reschedule = reschedule || JSON.stringify(integrations) !== JSON.stringify(cfg.integrations);
    cfg.integrations = integrations;
    touched = true;
  }

  if (body.tasks && typeof body.tasks === 'object') {
    const tasks = {};
    for (const [id, value] of Object.entries(body.tasks)) {
      if (!TASKS[id] || !value || typeof value !== 'object') continue;
      const interval = Number(value.interval);
      if (!Number.isFinite(interval)) continue;
      tasks[id] = { interval: Math.min(604800, Math.max(10, Math.round(interval))) };
    }
    reschedule = reschedule || JSON.stringify(tasks) !== JSON.stringify(cfg.tasks);
    cfg.tasks = tasks;
    touched = true;
  }

  if (Array.isArray(body.bookmarks)) {
    const before = cfg.bookmarks.map((b) => b.id);
    cfg.bookmarks = sanitizeBookmarks(body.bookmarks);
    const kept = new Set(cfg.bookmarks.map((b) => b.id));
    for (const id of before) if (!kept.has(id)) deleteBookmarkIcon(id);
    touched = true;
  }

  if (Array.isArray(body.dashboards)) {
    cfg.dashboards = sanitizeDashboards(body.dashboards, cfg.bookmarks, cfg.dashboards);
    touched = true;
  }

  if (Array.isArray(body.bookmarks) || Array.isArray(body.dashboards)) {
    // placements of bookmarks that no longer exist are pruned everywhere
    cfg.dashboards = cfg.dashboards.map((d) => ({
      ...d,
      layout: d.layout.filter((n) => !n.id.startsWith('bm-') || cfg.bookmarks.some((b) => `bm-${b.id}` === n.id)),
    }));
  }

  if (Array.isArray(body.dashboards)) {
    // settings of a card copy that no tab shows any more go with it. Bare ids
    // stay: they hold the defaults a card comes back with. Safe because every
    // creation path posts the settings first and the placement second.
    const placed = new Set(cfg.dashboards.flatMap((d) => d.layout.map((n) => n.id)));
    for (const id of Object.keys(cfg.cards)) {
      if (isInstanceId(id) && !placed.has(id)) delete cfg.cards[id];
    }
  }

  if (body.cards && typeof body.cards === 'object') {
    const cards = {};
    for (const [id, value] of Object.entries(body.cards)) {
      const base = baseCardId(id);
      const allowed = base ? CARD_SETTINGS[base] : null;
      if (!allowed || !value || typeof value !== 'object') continue;
      const entry = {};
      for (const [key, values] of Object.entries(allowed)) {
        if (typeof values === 'function') {
          // free-text settings validate through a function; undefined drops the value
          const cleaned = values(value[key]);
          if (cleaned !== undefined) entry[key] = cleaned;
        } else if (values.includes(value[key])) entry[key] = value[key];
      }
      cards[id] = entry;
    }
    cfg.cards = cards;
    touched = true;
  }

  if (body.general && typeof body.general === 'object') {
    cfg.general = sanitizeGeneral(body.general);
    touched = true;
  }

  if (body.widgets && typeof body.widgets === 'object') {
    const widgets = sanitizeWidgets(body.widgets);
    reschedule = reschedule || JSON.stringify(widgets) !== JSON.stringify(cfg.widgets);
    cfg.widgets = widgets;
    touched = true;
  }

  if (body.appearance && typeof body.appearance === 'object') {
    const prevColumns = sanitizeGridPrefs(cfg.appearance.grid).columns;
    const theme = THEME_IDS.includes(body.appearance.theme)
      ? body.appearance.theme
      : (THEME_IDS.includes(cfg.appearance.theme) ? cfg.appearance.theme : 'slate');
    // A writer that predates per-theme appearance (the frozen public/ fallback, a
    // tab loaded before the upgrade, curl) sends a flat background/topbar; fold it
    // into the theme it claims instead of dropping it on the floor.
    let byTheme = body.appearance.byTheme;
    if (byTheme === undefined && (body.appearance.background !== undefined || body.appearance.topbar !== undefined)) {
      byTheme = { [theme]: { background: body.appearance.background, topbar: body.appearance.topbar } };
    }
    cfg.appearance = {
      theme,
      // per id, anything the body leaves out keeps what was stored
      byTheme: sanitizeThemeAppearance(byTheme, cfg.appearance.byTheme),
      grid: sanitizeGridPrefs(
        body.appearance.grid !== undefined ? body.appearance.grid : cfg.appearance.grid
      ),
      // same fallback: a writer that never heard of the bar look keeps what is stored
      progress: sanitizeProgressLook(
        body.appearance.progress !== undefined ? body.appearance.progress : cfg.appearance.progress
      ),
    };
    rescaleDashboards(cfg, prevColumns, cfg.appearance.grid.columns);
    // a theme that just switched its picture on, or to another source or
    // category, gets the new picture before this request answers; the task
    // table is rescheduled too, since the task's readiness follows the switch
    reschedule = true;
    const state = readDynamicState();
    for (const id of THEME_IDS) {
      const bg = cfg.appearance.byTheme[id].background;
      if (!bg.dynamic.enabled) continue;
      const key = `${bg.dynamic.source}:${bg.dynamic.source === 'wallhaven' ? bg.dynamic.category : ''}`;
      if (!state[id] || state[id].key !== key || !dynamicFile(id) || !bg.url.startsWith('/api/background/dynamic/')) dynamicNow.push(id);
    }
    touched = true;
  }

  if (!touched) {
    return res.status(400).json({ error: 'Expected integrations, tasks, dashboards, bookmarks, cards, widgets, general, or appearance' });
  }
  saveConfig(cfg);
  if (reschedule) scheduleTasks();
  if (dynamicNow.length) {
    await Promise.all(dynamicNow.map((id) => refreshDynamicBackground(id, true).catch(() => null)));
    const fresh = loadConfig();
    const state = readDynamicState();
    for (const id of THEME_IDS) fresh.appearance.byTheme[id].background.dynamicInfo = state[id] || null;
    return res.json(fresh);
  }
  res.json(cfg);
  } catch (e) {
    log.error({ err: e }, 'config save failed');
    res.status(500).json({ error: friendlyError(e) });
  }
});

app.get('/api/data', (req, res) => {
  const cfg = loadConfig();
  const out = {};
  for (const id of Object.keys(TASKS)) {
    out[id] = {
      ...(dataCache[id] || { ok: false, error: 'pending', fetchedAt: null }),
      interval: taskInterval(cfg, id),
      stats: taskStats[id] || null,
    };
  }
  res.json(out);
});

// Registered before /api/tasks/:id/run so ":id" never swallows "stats".
app.post('/api/tasks/stats/reset', (req, res) => {
  for (const k of Object.keys(taskStats)) delete taskStats[k];
  res.json({ ok: true });
});

app.post('/api/tasks/:id/run', async (req, res) => {
  if (!TASKS[req.params.id]) return res.status(404).json({ error: 'Unknown task' });
  try {
    res.json(await runTask(req.params.id));
  } catch (e) {
    log.error({ task: req.params.id, err: e }, 'task run failed');
    res.status(500).json({ error: friendlyError(e) });
  }
});

// Trigger a speed test in Speedtest Tracker, wait for the result, refresh the cache.
app.post('/api/speedtest/run', async (req, res) => {
  const cfg = loadConfig();
  const s = cfg.integrations.speedtest;
  if (!s || !s.url || !s.apiKey) return res.status(400).json({ ok: false, error: 'Speedtest Tracker is not configured' });
  const url = normalizeUrl(s.url);
  const headers = { Authorization: `Bearer ${s.apiKey}` };
  try {
    const before = await request(`${url}/api/v1/results/latest`, { headers });
    const beforeId = before.json && (before.json.data || before.json) && (before.json.data || before.json).id;

    const run = await request(`${url}/api/v1/speedtests/run`, { headers, method: 'POST', timeoutMs: 20000 });
    if (run.res.status === 401) return res.json({ ok: false, error: 'The API token was rejected' });
    if (run.res.status === 403) return res.json({ ok: false, error: 'The API token needs the speedtests:run ability' });
    if (!run.res.ok && run.res.status !== 201) return res.json({ ok: false, error: `Speedtest Tracker answered HTTP ${run.res.status}` });

    // the test runs as a queued job; poll for a fresh result (tests take ~30-60s)
    let finished = false;
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      await sleep(5000);
      const { json } = await request(`${url}/api/v1/results/latest`, { headers });
      const latest = json && (json.data || json);
      if (latest && latest.id && latest.id !== beforeId) { finished = true; break; }
    }
    const task = await runTask('speedtests');
    res.json({ ok: true, finished, task });
  } catch (e) {
    res.json({ ok: false, error: friendlyError(e) });
  }
});

// Ask Prowlarr to test every indexer, then refresh the indexers cache.
app.post('/api/indexers/testall', async (req, res) => {
  const cfg = loadConfig();
  const p = cfg.integrations.prowlarr;
  if (!p || !p.url || !p.apiKey) return res.status(400).json({ ok: false, error: 'Prowlarr is not configured' });
  try {
    const { res: upstream, json } = await request(
      `${normalizeUrl(p.url)}/api/v1/indexer/testall`,
      { headers: { 'X-Api-Key': p.apiKey }, method: 'POST', timeoutMs: 90000 }
    );
    if (upstream.status === 401 || upstream.status === 403) return res.json({ ok: false, error: 'The Prowlarr API key was rejected' });
    if (upstream.status >= 500) return res.json({ ok: false, error: `Prowlarr answered HTTP ${upstream.status}` });
    const failures = Array.isArray(json) ? json.filter((r) => r.isValid === false).length : null;
    const task = await runTask('indexers');
    res.json({ ok: true, failures, task });
  } catch (e) {
    res.json({ ok: false, error: friendlyError(e) });
  }
});

// Approve or decline a Seerr request, then refresh the requests cache.
// Pause or resume SABnzbd's whole queue from the Downloads card header.
app.post('/api/downloads/:action', async (req, res) => {
  const { action } = req.params;
  if (!['pause', 'resume'].includes(action)) return res.status(400).json({ ok: false, error: 'Unknown action' });
  const cfg = loadConfig();
  const s = cfg.integrations.sabnzbd;
  if (!s || !s.url || !s.apiKey) return res.status(400).json({ ok: false, error: 'SABnzbd is not configured' });
  try {
    const { res: upstream, json } = await request(
      `${normalizeUrl(s.url)}/api?mode=${action}&output=json&apikey=${encodeURIComponent(s.apiKey)}`
    );
    if (!upstream.ok) return res.json({ ok: false, error: `SABnzbd answered HTTP ${upstream.status}` });
    if (json && json.error) return res.json({ ok: false, error: /api ?key/i.test(json.error) ? 'The API key was rejected' : json.error });
    const task = await runTask('downloads');
    res.json({ ok: true, paused: !!(task.ok && task.data.paused) });
  } catch (e) {
    log.warn({ action, err: e }, 'sabnzbd action failed');
    res.json({ ok: false, error: friendlyError(e) });
  }
});

app.post('/api/requests/:id/:action', async (req, res) => {
  const { id, action } = req.params;
  if (!['approve', 'decline'].includes(action)) return res.status(400).json({ ok: false, error: 'Unknown action' });
  if (!/^\d+$/.test(id)) return res.status(400).json({ ok: false, error: 'Bad request id' });
  const cfg = loadConfig();
  const s = cfg.integrations.seerr;
  if (!s || !s.url || !s.apiKey) return res.status(400).json({ ok: false, error: 'Seerr is not configured' });
  try {
    const { res: upstream } = await request(
      `${normalizeUrl(s.url)}/api/v1/request/${id}/${action}`,
      { headers: { 'X-Api-Key': s.apiKey }, method: 'POST' }
    );
    if (upstream.status === 401 || upstream.status === 403) return res.json({ ok: false, error: 'The Seerr API key was rejected' });
    if (!upstream.ok) return res.json({ ok: false, error: `Seerr answered HTTP ${upstream.status}` });
    const task = await runTask('jellyRequests');
    res.json({ ok: true, task });
  } catch (e) {
    res.json({ ok: false, error: friendlyError(e) });
  }
});

// Container controls for the Docker card; same shape as the Seerr request
// actions: perform the action, then hand back the freshly rerun task.
app.post('/api/docker/:id/:action', async (req, res) => {
  const { id, action } = req.params;
  if (!['start', 'stop', 'restart'].includes(action)) return res.status(400).json({ ok: false, error: 'Unknown action' });
  if (!/^[a-f0-9]{12,64}$/i.test(id)) return res.status(400).json({ ok: false, error: 'Bad container id' });
  if (!fs.existsSync(DOCKER_SOCK)) return res.status(503).json({ ok: false, error: 'The Docker socket is not mounted' });
  try {
    const r = await dockerRequest('POST', `/containers/${id}/${action}`);
    // 304 means the container is already in that state, success for our purposes
    if ((r.status >= 200 && r.status < 300) || r.status === 304) {
      const task = await runTask('docker');
      return res.json({ ok: true, task });
    }
    res.json({ ok: false, error: (r.json && r.json.message) || `Docker answered HTTP ${r.status}` });
  } catch (e) {
    res.json({ ok: false, error: friendlyError(e) });
  }
});

// Poster proxy: streams artwork via Tautulli's pms_image_proxy so the browser
// never needs the Tautulli URL or API key. Only Plex-style paths are accepted.
app.get('/api/art', async (req, res) => {
  const cfg = loadConfig();
  const t = cfg.integrations.tautulli;
  const img = String(req.query.img || '');
  if (!t || !t.url || !t.apiKey || !img.startsWith('/')) return res.status(404).end();
  const w = Math.min(600, Math.max(50, parseInt(req.query.w, 10) || 300));
  const h = Math.min(900, Math.max(50, parseInt(req.query.h, 10) || 450));
  try {
    const url = `${normalizeUrl(t.url)}/api/v2?apikey=${encodeURIComponent(t.apiKey)}` +
      `&cmd=pms_image_proxy&img=${encodeURIComponent(img)}&width=${w}&height=${h}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) return res.status(502).end();
    res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    log.debug({ err: e.message }, 'poster proxy failed');
    res.status(502).end();
  }
});

app.post('/api/test', async (req, res) => {
  const { service, url, apiKey, username } = req.body || {};
  const tester = TESTERS[service];
  if (!tester) return res.status(400).json({ ok: false, error: 'Unknown service' });
  try {
    const input = {
      url: service === 'tmdb' && !(url || '').trim()
        ? 'https://api.themoviedb.org/3'
        : normalizeUrl(url),
      apiKey: String(apiKey || '').trim(),
      username: String(username || '').trim(),
    };
    const result = await tester(input);
    res.json({ ok: true, version: result.version || null, detail: result.detail || null });
  } catch (e) {
    res.json({ ok: false, error: friendlyError(e) });
  }
});

// last resort: anything a route throws synchronously lands here
app.use((err, req, res, next) => {
  log.error({ err, path: req.originalUrl }, 'request failed');
  if (res.headersSent) return next(err);
  res.status(500).json({ error: friendlyError(err) });
});

app.listen(PORT, () => {
  log.info({ version: pkg.version, build: ABOUT.build, port: Number(PORT), dataDir: DATA_DIR, level: LOG_LEVEL }, 'NestX up');
  scheduleTasks();
});
