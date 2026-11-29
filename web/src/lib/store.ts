import { useLayoutEffect, useReducer, useRef, useSyncExternalStore } from 'react'
import { ApiError, getConfig, getData, postConfig, runTask as runTaskApi } from './api'

// ---------- constants (must match server.js) ----------

export const GRID_CELL = 1
export const GRID_MARGIN = 5
export const GRID_MIN_ROWS = 95
export const GRID_COLUMNS = 14
export const SNAP_STEP = 20

export const DEFAULT_CARD_SIZE = { w: 7, h: 304 }
// a search card is one input line; fit-to-content trims it the rest of the way
export const SEARCH_CARD_SIZE = { w: 7, h: 95 }
export const BOOKMARK_SIZE = { w: 2, h: 95 }

export const TMDB_REGIONS = ['US', 'GB', 'CA', 'AU', 'IE', 'DE', 'FR', 'ES', 'IT', 'NL', 'SE', 'BR', 'MX', 'IN', 'JP', 'KR', 'AE', 'SA', 'KW']

// Free picture sources for the dynamic background; Wallhaven has the categories.
export const DYNAMIC_SOURCES: [string, string][] = [['bing', 'Bing picture of the day'], ['wallhaven', 'Wallhaven'], ['picsum', 'Lorem Picsum']]
export const WALLHAVEN_CATEGORIES: [string, string][] = [
  ['landscape', 'Landscapes'], ['nature', 'Nature'], ['mountains', 'Mountains'], ['forest', 'Forests'], ['ocean', 'Ocean'], ['lakes', 'Lakes'],
  ['space', 'Space'], ['night', 'Night sky'], ['city', 'Cities'], ['architecture', 'Architecture'], ['abstract', 'Abstract'],
  ['minimal', 'Minimal'], ['animals', 'Animals'], ['cars', 'Cars'], ['anime', 'Anime'],
]

export const SERVICES = [
  { id: 'seerr', name: 'Seerr', sub: 'Overseerr / Jellyseerr', port: 5055, color: '#6f6cf1', keyLabel: 'API key' },
  { id: 'prowlarr', name: 'Prowlarr', sub: 'Indexer manager', port: 9696, color: '#e66000', keyLabel: 'API key' },
  { id: 'radarr', name: 'Radarr', sub: 'Movies', port: 7878, color: '#ffc230', keyLabel: 'API key' },
  { id: 'radarr4k', name: 'Radarr 4K', sub: 'Movies in 4K (optional second instance)', port: 7878, color: '#ffc230', keyLabel: 'API key' },
  { id: 'sabnzbd', name: 'SABnzbd', sub: 'Usenet downloads', port: 8080, color: '#fbb03b', keyLabel: 'API key' },
  { id: 'sonarr', name: 'Sonarr', sub: 'Series', port: 8989, color: '#35c5f0', keyLabel: 'API key' },
  { id: 'sonarr4k', name: 'Sonarr 4K', sub: 'Series in 4K (optional second instance)', port: 8989, color: '#35c5f0', keyLabel: 'API key' },
  { id: 'speedtest', name: 'Speedtest Tracker', sub: 'Speed history', group: 'system', port: 2216, color: '#38bdf8', keyLabel: 'API token (optional)' },
  { id: 'tautulli', name: 'Tautulli', sub: 'Plex activity', port: 8181, color: '#e5a00d', keyLabel: 'API key',
    options: [
      { key: 'statsRange', label: 'User stats time range', fallback: 'all', hint: 'How far back the User stats card counts plays and watch time.',
        values: [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['all', 'All time']] },
    ] },
  { id: 'unraid', name: 'Unraid', sub: 'Array, pools, parity', port: 80, color: '#f15a2c', keyLabel: 'API key (Viewer role)', group: 'system',
    hint: 'Create the key under Settings → Management Access → API Keys with the Viewer role. Needs Unraid 7.2+, or the Unraid Connect plugin on 6.12 and newer.' },
  { id: 'glances', name: 'Glances', sub: 'System stats', group: 'system', port: 61208, color: '#8fbf4f', keyLabel: 'Password (optional)', basicAuth: true,
    hint: 'Needs Glances 4 or 5 in web mode (-w). Run its container with network_mode: host, mount /:/rootfs:ro and /var/run/docker.sock (for the container stats), and add [fs] allow=shfs to glances.conf so /mnt/user shows up.' },
  { id: 'tmdb', name: 'TMDB', sub: 'The Movie Database', group: 'cloud', color: '#01b4e4', keyLabel: 'API key or v4 token', fixedUrl: 'https://api.themoviedb.org/3',
    options: [
      { key: 'region', label: 'Region', fallback: 'US', select: true, hint: 'Films open on different dates in different countries; this picks whose dates the Recently released and Upcoming cards use.',
        values: TMDB_REGIONS.map((c) => [c, c]) },
      { key: 'trendingWindow', label: 'Trending over', fallback: 'day', values: [['day', 'Today'], ['week', 'This week']] },
    ] },
] as any[]

export const TASK_DEFS = [
  { id: 'activeStreams', label: 'Active streams', sourceName: 'Tautulli', desc: 'Feeds the Active streams card', defaultInterval: 60, hint: "Local, no limit. 15 to 60 s keeps progress bars current." },
  { id: 'recentlyAdded', label: 'Recently added', sourceName: 'Tautulli', desc: 'Feeds the Recently added card', defaultInterval: 300, hint: "Local, no limit. 5 min is plenty; new titles cost one extra lookup each, once." },
  { id: 'watchHistory', label: 'Watch history', sourceName: 'Tautulli', desc: 'Feeds the Watch history card', defaultInterval: 300, hint: "Local, no limit. 5 min is plenty; new titles cost one extra lookup each, once." },
  { id: 'userStats', label: 'User stats', sourceName: 'Tautulli', desc: 'Feeds the User stats card', defaultInterval: 900, hint: "Local, no limit, but a heavier query. 15 to 30 min." },
  { id: 'libraryStats', label: 'Library stats', sourceName: 'Tautulli', desc: 'Feeds the Library stats card', defaultInterval: 1800, hint: "Local, no limit, but a heavier query. 15 to 30 min." },
  { id: 'jellyRequests', label: 'Seerr requests', sourceName: 'Seerr', desc: 'Feeds the Seerr requests card', defaultInterval: 300, hint: "Local, no limit. 1 to 5 min; new requests cost one details lookup each, once." },
  { id: 'downloads', label: 'Downloads', sourceName: 'SABnzbd', desc: 'Feeds the Downloads card', defaultInterval: 30, hint: "Local, no limit. 15 to 30 s for live progress." },
  { id: 'speedtests', label: 'Speed tests', sourceName: 'Speedtest Tracker', desc: 'Feeds the Speed tests card', defaultInterval: 1800, hint: "Reads stored results only, it never runs a test. 15 to 30 min." },
  { id: 'calendar', label: 'Calendar', sourceName: 'Radarr + Sonarr', desc: 'Feeds the Calendar card', defaultInterval: 3600, hint: "Local, two to four calls per run. Releases change rarely; hourly." },
  { id: 'indexers', label: 'Indexers', sourceName: 'Prowlarr', desc: 'Feeds the Indexers card', defaultInterval: 900, hint: "Local, status only, the Test button runs the tests. 15 min." },
  { id: 'docker', label: 'Docker', sourceName: 'Docker socket', desc: 'Feeds the Docker card', defaultInterval: 60, hint: "Local socket, no limit. 30 to 60 s." },
  { id: 'weather', label: 'Weather', sourceName: 'Open-Meteo', desc: 'Feeds the weather widget in the top bar', defaultInterval: 900, hint: "Open-Meteo, free, about 10,000 calls a day. Updates hourly upstream; 15 min." },
  { id: 'dynamicBackground', label: 'Background picture', sourceName: 'Bing / Wallhaven / Picsum', desc: 'Replaces the picked background picture, for every theme that has one', defaultInterval: 86400, hint: "Bing: one picture a day, no stated limit.\nWallhaven: 45 requests a minute.\nLorem Picsum: no stated limit.\nEach run downloads 1 to 10 MB; hourly or slower." },
  { id: 'tmdbReleased', label: 'Recently released', sourceName: 'TMDB', desc: 'Feeds the Recently released card', defaultInterval: 21600, hint: "TMDB, free key, about 50 requests a second. Lists change daily; 6 to 24 h." },
  { id: 'tmdbUpcoming', label: 'Upcoming', sourceName: 'TMDB', desc: 'Feeds the Upcoming card', defaultInterval: 21600, hint: "TMDB, free key, about 50 requests a second. Lists change daily; 6 to 24 h." },
  { id: 'tmdbTrending', label: 'Trending', sourceName: 'TMDB', desc: 'Feeds the Trending card', defaultInterval: 21600, hint: "TMDB, free key, about 50 requests a second. Lists change daily; 6 to 24 h." },
  { id: 'unraidArray', label: 'Unraid array', sourceName: 'Unraid', desc: 'Feeds the System card’s storage and parity', defaultInterval: 60, hint: 'Local GraphQL, one query per run. 60 s.' },
  { id: 'system', label: 'System', sourceName: 'Glances', desc: 'Feeds the System card', defaultInterval: 15, hint: "Local, about 12 plugin reads per run. 10 to 15 s for live graphs." },
]

// Regions the TMDB release cards can ask about; must match server.js.

export const INTERVAL_PRESETS = [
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
  { value: 604800, label: 'Every week' },
]

export const THEMES = [
  { id: 'slate', name: 'Midnight Slate', desc: 'Cool graphite with a glacier-blue accent, the default.', sw: { bg: '#181616', surface: '#1d1b1b', text: '#e6e9ee', muted: '#8d99a8', accent: '#6ea8f7', ok: '#13a544', err: '#dd2f1f' } },
  { id: 'dawn', name: 'First Light', desc: 'Warm paper and straw for daylight rooms.', sw: { bg: '#f4f1e8', surface: '#fbf9f3', text: '#262d24', muted: '#6d745f', accent: '#b0730f', ok: '#13a544', err: '#dd2f1f' } },
]

// Background and top bar are stored per theme, so their defaults are too: each
// theme starts from its own ground, and its top bar color steps toward that
// scheme's extreme. Mirrors THEME_APPEARANCE_DEFAULTS in server.js.
export const THEME_APPEARANCE_DEFAULTS: Record<string, { background: any; topbar: any; card: any }> = {
  slate: {
    background: { type: 'theme', color: '#181616', from: '#181616', to: '#1a1f2b', angle: '180deg', url: '', opacity: 100, blur: 0, imageBg: '', dynamic: { enabled: false, source: 'bing', category: 'landscape' } },
    topbar: { style: 'theme', color: '#101014', blur: true },
    card: { opacity: 100, blur: 0 },
  },
  dawn: {
    background: { type: 'theme', color: '#f4f1e8', from: '#f4f1e8', to: '#e7dfc9', angle: '180deg', url: '', opacity: 100, blur: 0, imageBg: '', dynamic: { enabled: false, source: 'bing', category: 'landscape', refresh: 'daily' } },
    topbar: { style: 'theme', color: '#fbf9f3', blur: true },
    card: { opacity: 100, blur: 0 },
  },
}

export function themeAppearanceDefaults(theme?: string): { background: any; topbar: any; card: any } {
  return THEME_APPEARANCE_DEFAULTS[theme || currentTheme()] || THEME_APPEARANCE_DEFAULTS.slate
}

// The reset buttons in Settings, Appearance restore the active theme's own colors.
export function themeBgDefaults(): { color: string; from: string; to: string } {
  return themeAppearanceDefaults().background
}

export const WIDGET_DEFAULTS: Record<string, any> = {
  search: { enabled: false, url: 'https://www.google.com/search?q=', placeholder: 'Search the web…' },
  weather: { enabled: false, location: '', units: 'celsius' },
  datetime: { enabled: false, timeFormat: 'auto', seconds: false, dateFormat: 'auto' },
  greeting: { enabled: false, text: 'Welcome home', font: 'sans', size: 'md', effect: 'none' },
}

export const MEDIA_TYPE_LABELS: Record<string, string> = {
  movie: 'Movie', episode: 'Episode', season: 'Season', show: 'Series', album: 'Album', track: 'Track',
}

export const DEFAULT_GRID_PREFS = { compaction: 'vertical', resize: 'one', columns: GRID_COLUMNS, rowSnap: SNAP_STEP }

// How every progress bar on every card looks. Global like the grid prefs: bars
// are theme-independent by design. Mirrors DEFAULT_PROGRESS_LOOK in server.js.
export const DEFAULT_PROGRESS_LOOK = { style: 'pill', thickness: 'regular', color: 'vibrant', customColor: '#6ea8f7', opacity: 100, glow: false }
export const PROGRESS_STYLES = [
  { id: 'pill', name: 'Pill' },
  { id: 'rect', name: 'Rectangle' },
  { id: 'dashed', name: 'Dashed' },
  { id: 'fill', name: 'Fill' },
]
export const PROGRESS_THICKNESS = [
  { id: 'thin', name: 'Thin' },
  { id: 'regular', name: 'Regular' },
  { id: 'thick', name: 'Thick' },
]
// swatch: the colors a preset runs through from empty to full, for the picker
export const PROGRESS_COLORS = [
  { id: 'vibrant', name: 'Vibrant', desc: 'Red through amber to green as it fills', swatch: ['hsl(8 85% 55%)', 'hsl(75 85% 55%)', 'hsl(142 85% 55%)'] },
  { id: 'greens', name: 'Green shades', desc: 'Deep to bright green', swatch: ['hsl(142 45% 32%)', 'hsl(142 85% 54%)'] },
  { id: 'blues', name: 'Blue shades', desc: 'Deep to bright blue', swatch: ['hsl(212 55% 40%)', 'hsl(212 85% 58%)'] },
  { id: 'accent', name: 'Accent', desc: 'The theme accent', swatch: ['var(--nx-accent)', 'var(--nx-accent)'] },
  { id: 'neutral', name: 'Neutral', desc: 'Quiet, matches the text', swatch: ['var(--nx-muted)', 'var(--nx-muted)'] },
  { id: 'custom', name: 'Custom', desc: 'One color of your own', swatch: [] },
]
export const GRID_COLUMN_CHOICES = [10, 12, 14, 16, 20, 24]
export const GRID_ROW_CHOICES = [10, 20, 40, 80]

// ---------- reactive state ----------

export type StatusTone = 'info' | 'ok' | 'error'

type State = {
  config: any
  // the task map from /api/data; each entry keeps its object identity across
  // polls while its content is unchanged, so selectors can compare by Object.is
  data: any
  editMode: boolean
  route: 'dashboard' | 'settings'
  activeDashId: string | null
  // true once a real config has been loaded; nothing saves before that
  booted: boolean
  // the first config load failed and is being retried
  bootFailed: boolean
  // true only after a /api/data fetch has actually failed; a null data map by
  // itself just means the first poll hasn't answered yet
  dataFailed: boolean
  // when the data on screen last arrived, for the stale indicator
  dataAt: number | null
  // transient, never saved: appearance values being adjusted right now, so the
  // page can follow a slider drag or an open color picker before commit. Stamped
  // with the theme it belongs to, so a half-adjusted color cannot bleed into
  // another theme when the picker is switched mid-drag.
  appearancePreview: { theme: string; background?: any; topbar?: any; card?: any; progress?: any } | null
  // version, build commit, build date: reported by the server, never part of the saved config
  about: { version: string; build: string; builtAt: number | null } | null
  // the one inline status line under the top bar (aria-live)
  status: { id: number; message: string; tone: StatusTone } | null
  // bumped when the saved layout must be redrawn from the config (a failed save)
  layoutEpoch: number
  // a hash the user tried to leave Settings for while the save bar was dirty
  leaveTarget: string | null
}

const state: State = {
  config: { integrations: {}, tasks: {}, dashboards: [], bookmarks: [], cards: {}, widgets: {}, general: {}, appearance: {}, revs: {} },
  data: null,
  editMode: false,
  route: location.hash.startsWith('#/settings') ? 'settings' : 'dashboard',
  activeDashId: safeGet('nestx-dash'),
  booted: false,
  bootFailed: false,
  dataFailed: false,
  dataAt: null,
  appearancePreview: null,
  about: null,
  status: null,
  layoutEpoch: 0,
  leaveTarget: null,
}

const listeners = new Set<() => void>()

function emit() {
  for (const fn of listeners) fn()
}

export function getState() {
  return state
}

export function setState(patch: Partial<State>) {
  Object.assign(state, patch)
  emit()
}

const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

export function shallowEqual(a: any, b: any): boolean {
  if (Object.is(a, b)) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  for (const k of ka) if (!Object.is(a[k], b[k])) return false
  return true
}

// Selector hook: a component re-renders only when what it selects changes
// (Object.is by default, or the given comparison), so a poll that touches one
// task re-renders only the cards that read that task. Selectors may return
// derived values; pass shallowEqual for small derived objects.
export function useStore<T>(selector: (s: State) => T, isEqual: (a: T, b: T) => boolean = Object.is): T {
  const [, force] = useReducer((c: number) => c + 1, 0)
  const selected = selector(state)
  const latest = useRef({ selector, selected, isEqual })
  useLayoutEffect(() => {
    latest.current = { selector, selected, isEqual }
  })
  useLayoutEffect(() => {
    const check = () => {
      const cur = latest.current
      let next: T
      try { next = cur.selector(state) } catch { force(); return }
      if (!cur.isEqual(next, cur.selected)) force()
    }
    const unsub = subscribe(check)
    // anything that changed between render and subscribe
    check()
    return unsub
  }, [])
  return selected
}

// Inline feedback, toasts are deliberately not used: one status line under
// the top bar, read out by screen readers. Errors stay until replaced or
// dismissed, everything else clears itself.
let statusSeq = 0
let statusTimer: any = null
export function notify(message: string, tone: StatusTone = 'info') {
  clearTimeout(statusTimer)
  const id = ++statusSeq
  setState({ status: { id, message, tone } })
  if (tone !== 'error') {
    statusTimer = setTimeout(() => { if (state.status?.id === id) setState({ status: null }) }, 6000)
  }
}

export function clearStatus() {
  clearTimeout(statusTimer)
  if (state.status) setState({ status: null })
}

function safeGet(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

export function safeSet(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch {}
}

// ---------- selectors / helpers (ported from app.js) ----------

export function uid(): string {
  if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function currentDashboards(): any[] {
  return state.config.dashboards.length ? state.config.dashboards : [{ id: 'home', name: 'Home', layout: [] }]
}

export function activeDashboard(): any {
  const dashboards = currentDashboards()
  return dashboards.find((d) => d.id === state.activeDashId) || dashboards[0]
}

export function setActiveDashboard(id: string) {
  safeSet('nestx-dash', id)
  setState({ activeDashId: id })
}

export function getBookmark(id: string): any {
  return state.config.bookmarks.find((b: any) => b.id === id) || null
}

export function cardSetting(cardId: string, key: string, fallback: any): any {
  const entry = state.config.cards[cardId]
  return entry && entry[key] !== undefined ? entry[key] : fallback
}

export function currentWidgets(): Record<string, any> {
  const widgets: Record<string, any> = {}
  for (const [id, defaults] of Object.entries(WIDGET_DEFAULTS)) {
    widgets[id] = { ...defaults, ...(state.config.widgets[id] || {}) }
  }
  return widgets
}

export function currentTheme(): string {
  return state.config.appearance.theme || 'slate'
}

// Background and top bar live per theme under appearance.byTheme. A client that
// loaded a config from before that change still holds the old flat keys, so they
// are honored, but only for the theme that was active when they were written.
export function themeAppearance(theme?: string): { background: any; topbar: any; card: any } {
  const id = theme || currentTheme()
  const appearance = state.config.appearance || {}
  const defaults = themeAppearanceDefaults(id)
  const stored = appearance.byTheme?.[id]
    || (!appearance.byTheme && id === (appearance.theme || 'slate')
      ? { background: appearance.background, topbar: appearance.topbar }
      : null)
    || {}
  return {
    background: { ...defaults.background, ...(stored.background || {}) },
    topbar: { ...defaults.topbar, ...(stored.topbar || {}) },
    card: { ...defaults.card, ...(stored.card || {}) },
  }
}

function livePreview(): { background?: any; topbar?: any; card?: any; progress?: any } {
  const preview = state.appearancePreview
  return preview && preview.theme === currentTheme() ? preview : {}
}

export function currentProgressLook(): any {
  return { ...DEFAULT_PROGRESS_LOOK, ...(state.config.appearance.progress || {}), ...(livePreview().progress || {}) }
}

export function currentBackground(): any {
  return { ...themeAppearance().background, ...(livePreview().background || {}) }
}

export function currentTopbar(): any {
  return { ...themeAppearance().topbar, ...(livePreview().topbar || {}) }
}

export function currentCardLook(): any {
  return { ...themeAppearance().card, ...(livePreview().card || {}) }
}

// Live preview while adjusting in Settings, Appearance: the patch wins over the
// saved config everywhere (page background, topbar) until it is cleared by a
// commit or by leaving the page. Pass null to drop the preview.
export function previewAppearance(patch: { background?: any; topbar?: any; card?: any; progress?: any } | null) {
  if (patch === null) {
    if (!state.appearancePreview) return
    setState({ appearancePreview: null })
  } else {
    setState({ appearancePreview: { ...livePreview(), ...patch, theme: currentTheme() } })
  }
  applyBackground()
  applyCardLook()
  applyProgressLook()
}

export function currentGridPrefs(): any {
  return { ...DEFAULT_GRID_PREFS, ...(state.config.appearance.grid || {}) }
}

export function currentColumns(): number {
  return Number(currentGridPrefs().columns) || GRID_COLUMNS
}

export function currentRowSnap(): number {
  return Number(currentGridPrefs().rowSnap) || SNAP_STEP
}

export function currentGeneral(): any {
  return { showScrollbars: false, cardScroll: true, ...(state.config.general || {}) }
}

// ---------- DOM side-effects (theme / background / scrollbars) ----------

export function applyTheme(id: string) {
  document.documentElement.dataset.theme = id
  safeSet('nestx-theme', id)
}

function escapeCssUrl(url: string) {
  return url.replace(/["\\\n]/g, encodeURIComponent as any)
}

export function resolveBackground(bg: any, ground?: string): string {
  if (!bg || bg.type === 'theme') return ''
  if (bg.type === 'color') return bg.color
  if (bg.type === 'gradient') return `linear-gradient(${bg.angle}, ${bg.from}, ${bg.to})`
  if (bg.type === 'image' && bg.url) {
    return `url("${escapeCssUrl(bg.url)}") center / cover no-repeat, ${bg.imageBg || ground || themeAppearanceDefaults().background.color}`
  }
  return ''
}

export function applyBackground() {
  const bg = currentBackground()
  const layer = document.getElementById('bg-layer')
  if (!layer) return
  if (bg.type === 'image' && bg.url) {
    // the image layer sits over the body ground, so this is what shows through
    // at reduced opacity; empty keeps the theme's own ground color
    document.body.style.background = bg.imageBg || ''
    layer.style.display = 'block'
    layer.style.backgroundImage = `url("${escapeCssUrl(bg.url)}")`
    layer.style.opacity = String((bg.opacity ?? 100) / 100)
    layer.style.filter = bg.blur ? `blur(${bg.blur}px)` : ''
  } else {
    // clear the layer too, so switching to a theme without an image does not
    // leave the old bitmap (and its blur) alive behind the page
    layer.style.display = 'none'
    layer.style.backgroundImage = ''
    layer.style.opacity = ''
    layer.style.filter = ''
    document.body.style.background = resolveBackground(bg)
  }
}

export function applyGeneral() {
  const general = currentGeneral()
  document.documentElement.classList.toggle('hide-scrollbars', !general.showScrollbars)
  document.documentElement.classList.toggle('no-card-scroll', general.cardScroll === false)
}

// The card and row surfaces read their alpha and blur from root variables, so
// one assignment restyles every card without a render. The blur class gates
// the backdrop filter: at zero no card pays for a compositing layer.
export function applyCardLook() {
  const look = currentCardLook()
  const blur = Math.max(0, Number(look.blur) || 0)
  const root = document.documentElement
  root.style.setProperty('--nx-card-alpha', String((Number(look.opacity) || 100) / 100))
  root.style.setProperty('--nx-card-blur', `${blur}px`)
  root.classList.toggle('card-blur', blur > 0)
}

// Same idea for the bars: shape, thickness and opacity are root variables plus
// a data attribute the CSS branches on, so a setting change restyles every bar
// at once. Color depends on each bar's own progress, so ProgressBar computes it.
const PROGRESS_HEIGHTS: Record<string, [number, number]> = { thin: [12, 4], regular: [16, 6], thick: [20, 8] }

export function applyProgressLook() {
  const look = currentProgressLook()
  const root = document.documentElement
  const [big, slim] = PROGRESS_HEIGHTS[look.thickness] || PROGRESS_HEIGHTS.regular
  root.style.setProperty('--nx-pb-alpha', String((Number(look.opacity) || 100) / 100))
  root.style.setProperty('--nx-pb-h', `${big}px`)
  root.style.setProperty('--nx-pb-h-slim', `${slim}px`)
  root.style.setProperty('--nx-pb-radius', look.style === 'rect' || look.style === 'dashed' ? '0px' : '999px')
  root.dataset.pbStyle = look.style
}

export function applyAppearanceSideEffects() {
  applyTheme(currentTheme())
  applyBackground()
  applyCardLook()
  applyProgressLook()
  applyGeneral()
}

// ---------- saves ----------

// Saves run one at a time, so each one is sent with the revisions the
// previous answer handed back (C4), and a payload builder runs at send time,
// on the config as the previous save left it.
let saveChain: Promise<unknown> = Promise.resolve()
let savesInFlight = 0

export function saveInFlight(): boolean {
  return savesInFlight > 0
}

type Sections = Record<string, any>

function baseRevsFor(sections: Sections): Record<string, number> {
  const revs = state.config.revs || {}
  const out: Record<string, number> = {}
  for (const key of Object.keys(sections)) if (typeof revs[key] === 'number') out[key] = revs[key]
  return out
}

// The server never sends a key back (C3), and the about block is not config.
function adoptConfig(raw: any) {
  const { about, ...cfg } = raw || {}
  if (!cfg.revs) cfg.revs = {}
  return { cfg, about: about || null }
}

// Posts the sections and answers { ok, error }. On a conflict the latest
// config is loaded first, so the screen shows what is really saved.
export function commitSections(sections: Sections | (() => Sections)): Promise<{ ok: boolean; error?: string; conflict?: boolean }> {
  savesInFlight++
  const run = async () => {
    try {
      if (!state.booted) {
        const error = 'Not saved, the settings have not loaded yet, wait a moment and try again'
        notify(error, 'error')
        return { ok: false, error }
      }
      const body = typeof sections === 'function' ? sections() : sections
      const raw = await postConfig(body, baseRevsFor(body))
      const { cfg } = adoptConfig(raw)
      // the saved config takes over from any in-flight appearance preview
      setState({ config: cfg, appearancePreview: null })
      applyAppearanceSideEffects()
      return { ok: true }
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError('Not saved, reload the page and try again', 0)
      if (err.status === 409) {
        await reloadConfig()
        notify(err.message, 'error')
        return { ok: false, error: err.message, conflict: true }
      }
      notify(err.message, 'error')
      return { ok: false, error: err.message }
    } finally {
      savesInFlight--
    }
  }
  const p = saveChain.then(run, run)
  saveChain = p
  return p
}

async function saveSections(sections: Sections | (() => Sections)): Promise<boolean> {
  return (await commitSections(sections)).ok
}

// Only the keys being changed go over the wire: the server merges appearance per
// key, so a grid tweak from a stale tab can never overwrite a background.
export function saveAppearance(patch: any): Promise<boolean> {
  return saveSections({ appearance: patch })
}

export function saveProgressLook(patch: any): Promise<boolean> {
  return saveSections(() => ({ appearance: { progress: { ...currentProgressLook(), ...patch } } }))
}

// Scoped to the theme in view; the server keeps every other theme as stored.
export function saveThemeAppearance(patch: any): Promise<boolean> {
  return saveSections(() => ({ appearance: { byTheme: { [currentTheme()]: { ...themeAppearance(), ...patch } } } }))
}

// The theme swap is applied locally first so the background, top bar and card
// surfaces all change in the same frame instead of waiting out the round trip.
export async function setTheme(id: string): Promise<boolean> {
  const previous = currentTheme()
  if (id === previous) return true
  if (!state.booted) return false
  setState({ config: { ...state.config, appearance: { ...state.config.appearance, theme: id } }, appearancePreview: null })
  applyAppearanceSideEffects()
  const ok = await saveAppearance({ theme: id })
  if (!ok && currentTheme() === id) {
    setState({ config: { ...state.config, appearance: { ...state.config.appearance, theme: previous } } })
    applyAppearanceSideEffects()
  }
  return ok
}

export function saveGeneral(patch: any): Promise<boolean> {
  return saveSections(() => ({ general: { ...currentGeneral(), ...patch } }))
}

export function saveCardSettings(cardId: string, patch: any): Promise<boolean> {
  return saveSections(() => ({
    cards: { ...state.config.cards, [cardId]: { ...(state.config.cards[cardId] || {}), ...patch } },
  }))
}

// Deleting an instanced card (web pages) also drops its settings entry.
export function deleteCardSettings(cardId: string): Promise<boolean> {
  return saveSections(() => {
    const cards = { ...state.config.cards }
    delete cards[cardId]
    return { cards }
  })
}

export function saveDashboards(dashboards: any[], bookmarks?: any[]): Promise<boolean> {
  const body: any = { dashboards }
  if (bookmarks) body.bookmarks = bookmarks
  return saveSections(body)
}

export function saveDraftSections(sections: Record<string, any>): Promise<boolean> {
  return saveSections(sections)
}

// Some non-config endpoints (background upload, dynamic refresh) change the
// config themselves and answer with the new revisions; adopting them keeps
// the next save from claiming a stale revision.
export function adoptRevs(revs: any) {
  if (!revs || typeof revs !== 'object') return
  setState({ config: { ...state.config, revs: { ...(state.config.revs || {}), ...revs } } })
}

// The revisions a pagehide save should claim, for layout.ts.
export function currentRevsFor(keys: string[]): Record<string, number> {
  return baseRevsFor(Object.fromEntries(keys.map((k) => [k, true])))
}

// ---------- layout placement ----------

export function findSlot(layout: any[], w: number, h: number) {
  const columns = currentColumns()
  const candidates = [...new Set([0, ...layout.map((n) => n.y + n.h)])].sort((a, b) => a - b)
  for (const y of candidates) {
    for (let x = 0; x <= columns - w; x++) {
      const overlaps = layout.some((n) => n.x < x + w && x < n.x + n.w && n.y < y + h && y < n.y + n.h)
      if (!overlaps) return { x, y }
    }
  }
  return { x: 0, y: candidates[candidates.length - 1] || 0 }
}

export function placeInLayout(layout: any[], id: string, size: { w: number; h: number }) {
  return [...layout, { id, ...findSlot(layout, size.w, size.h), ...size }]
}

// ---------- formatting ----------

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

// Date-only values (C6) arrive as YYYY-MM-DD and mean that calendar day where
// the viewer is, so they are read as local midnight, never through Date.parse
// (which reads them as UTC and can land on the previous day).
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

export function toTime(v: any): number {
  if (v == null || v === '') return 0
  if (typeof v === 'number') return v
  const s = String(v)
  const m = DATE_ONLY.exec(s)
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime()
  const t = Date.parse(s)
  return Number.isNaN(t) ? 0 : t
}

export function isDateOnly(v: any): boolean {
  return typeof v === 'string' && DATE_ONLY.test(v)
}

export function formatAgo(ts: number | string): string {
  const t = toTime(ts)
  if (!t) return ''
  const diff = Math.round((Date.now() - t) / 1000)
  if (diff < 0) {
    const ahead = -diff
    if (ahead < 60) return 'just now'
    if (ahead < 3600) return `in ${Math.floor(ahead / 60)}m`
    if (ahead < 86400) return `in ${Math.floor(ahead / 3600)}h`
    return `in ${Math.floor(ahead / 86400)}d`
  }
  if (diff < 60) return `${diff}s ago`
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  return `${Math.floor(diff / 86400)}d ago`
}

export function intervalLabel(secs: number): string {
  const preset = INTERVAL_PRESETS.find((p) => p.value === secs)
  if (preset) return preset.label.replace('Every ', 'every ')
  return `every ${secs}s`
}

export function formatSizeMb(mb: number): string {
  if (mb >= 1048576) return `${(mb / 1048576).toFixed(1)} TB`
  if (mb >= 102400) return `${Math.round(mb / 1024)} GB`
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`
}

export function formatWatchTime(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  if (h >= 48) return `${Math.floor(h / 24)}d ${h % 24}h`
  if (h >= 1) return `${h}h ${Math.floor((seconds % 3600) / 60)}m`
  if (!(seconds > 0)) return '0m'
  return `${Math.max(1, Math.floor(seconds / 60))}m`
}

export function formatMbps(mbps: number): string {
  return mbps >= 100 ? String(Math.round(mbps)) : mbps.toFixed(1)
}

// Glances reports bytes; the array alone is past what formatSizeMb can say.
// "12.3/30.5 GB": a used-of-total pair in the total's unit, for narrow chips
export function formatBytesOf(used: number, total: number): string {
  const t = formatBytes(total)
  const unit = t.split(' ')[1]
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  const div = Math.pow(1024, Math.max(0, units.indexOf(unit)))
  const u = Math.max(0, Number(used) || 0) / div
  return `${unit === 'B' || unit === 'KB' ? Math.round(u) : u.toFixed(1)}/${t}`
}

export function formatBytes(n: number): string {
  const v = Math.max(0, Number(n) || 0)
  if (v < 1024) return `${Math.round(v)} B`
  const units = ['KB', 'MB', 'GB', 'TB', 'PB']
  let x = v / 1024
  let i = 0
  while (x >= 1024 && i < units.length - 1) { x /= 1024; i++ }
  return `${i === 0 ? Math.round(x) : x.toFixed(1)} ${units[i]}`
}

export function formatRate(bps: number): string {
  return `${formatBytes(bps)}/s`
}

export function formatUptime(seconds: number | null): string {
  if (seconds == null) return ''
  const d = Math.floor(seconds / 86400)
  const h = Math.floor((seconds % 86400) / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (d >= 1) return `${d}d ${h}h`
  if (h >= 1) return `${h}h ${m}m`
  return `${m}m`
}

// Load is the opposite of progress: high is the bad end.
export function usageColor(p: number): string {
  return progressColor(100 - Math.min(100, Math.max(0, p)))
}

export function usageTone(p: number): string {
  return p < 60 ? 'good' : p < 85 ? 'warn' : 'bad'
}

export function formatResolution(res: any): string {
  const r = String(res).toLowerCase()
  if (/^\d+$/.test(r)) return `${r}p`
  if (r === '4k') return '4K'
  if (r === 'sd' || r === 'hd') return r.toUpperCase()
  return String(res)
}

// Progress-driven color: red-orange at the start, through amber, to green.
export function progressHue(p: number): number {
  return Math.round(8 + (Math.min(100, Math.max(0, p)) / 100) * 134)
}

export function progressColor(p: number): string {
  return `hsl(${progressHue(p)} 85% 55%)`
}

export function progressGlow(p: number): string {
  return `0 0 14px hsl(${progressHue(p)} 85% 55% / 0.35)`
}

// The fill color of one bar under the chosen preset. Only the vibrant scale
// honors invert (a full usage bar reads red); a single-hue scale always brightens
// as it fills, since a dim bar for high usage would read as low.
export function progressFill(p: number, invert: boolean, look: any): { color: string; glow: string } {
  const t = Math.min(100, Math.max(0, p)) / 100
  let color: string
  switch (look.color) {
    case 'greens': color = `hsl(142 ${Math.round(45 + 40 * t)}% ${Math.round(32 + 22 * t)}%)`; break
    case 'blues': color = `hsl(212 ${Math.round(55 + 30 * t)}% ${Math.round(40 + 18 * t)}%)`; break
    case 'accent': color = 'var(--nx-accent)'; break
    case 'neutral': color = 'var(--nx-muted)'; break
    case 'custom': color = look.customColor || DEFAULT_PROGRESS_LOOK.customColor; break
    default: color = progressColor(invert ? 100 - p : p)
  }
  return { color, glow: `0 0 14px color-mix(in srgb, ${color} 35%, transparent)` }
}

// Where a poster opens in Seerr: the media page when the TMDB id is known,
// Seerr's own search for the title otherwise, nothing without Seerr or for music.
export function seerrLink(item: { tmdbId?: number | null; seerrType?: string; mediaType?: string; type?: string; seerrTitle?: string | null }): string | null {
  const url = String(state.config.integrations?.seerr?.url || '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(url)) return null
  // seerrType names the thing Seerr knows (the series behind an episode)
  const type = item.seerrType || item.type || item.mediaType
  if (item.tmdbId) return `${url}/${type === 'tv' ? 'tv' : 'movie'}/${item.tmdbId}`
  if (item.seerrTitle) return `${url}/search?query=${encodeURIComponent(item.seerrTitle)}`
  return null
}

export function searchTarget(template: string, query: string): string {
  const encoded = encodeURIComponent(query)
  return template.includes('{query}') ? template.replace('{query}', encoded) : template + encoded
}

export const WMO_LABELS: Record<number, string> = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Rime fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm', 99: 'Thunderstorm' }

export function weatherEmoji(code: number, isDay: boolean): string {
  if (code === 0) return isDay ? '☀️' : '🌙'
  if (code === 1 || code === 2) return isDay ? '🌤️' : '☁️'
  if (code === 3) return '☁️'
  if (code === 45 || code === 48) return '🌫️'
  if (code >= 51 && code <= 57) return '🌦️'
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return '🌧️'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '🌨️'
  if (code >= 95) return '⛈️'
  return '🌡️'
}

// ---------- one-column (phone) layout ----------

// gridstack drops to one column at this window width (GridBoard breakpoints);
// layouts are never edited or saved in that squashed view
export const ONE_COLUMN_MAX = 720
const narrowQuery = typeof matchMedia === 'function' ? matchMedia(`(max-width: ${ONE_COLUMN_MAX}px)`) : null

export function isNarrow(): boolean {
  return !!narrowQuery?.matches
}

export function useNarrow(): boolean {
  return useSyncExternalStore(
    (cb) => {
      if (!narrowQuery) return () => {}
      narrowQuery.addEventListener('change', cb)
      return () => narrowQuery.removeEventListener('change', cb)
    },
    isNarrow,
  )
}

narrowQuery?.addEventListener('change', () => {
  if (isNarrow() && state.editMode) {
    setState({ editMode: false })
    notify('Layout edits need a wider window')
  }
})

// ---------- task data ----------

// Per task, the JSON last seen and the entry object it produced; an entry
// whose JSON did not change keeps its old object, so nothing that reads it
// re-renders. The data block is shared on its own too, so a new run with the
// same result (only fetchedAt and stats moved) leaves card bodies alone.
const taskJson: Record<string, string> = {}
const taskDataJson: Record<string, string> = {}

function shareEntry(id: string, next: any, prev: any): any {
  if (!next || typeof next !== 'object') return next
  const json = JSON.stringify(next)
  if (prev && taskJson[id] === json) return prev
  taskJson[id] = json
  const dataJson = JSON.stringify([next.ok, next.error ?? null, next.data ?? null])
  if (prev && taskDataJson[id] === dataJson && 'data' in prev) {
    taskDataJson[id] = dataJson
    return { ...next, data: prev.data }
  }
  taskDataJson[id] = dataJson
  return next
}

function mergeTasks(incoming: Record<string, any>): any {
  const prev = state.data || {}
  let changed = !state.data
  const out: Record<string, any> = {}
  for (const [id, entry] of Object.entries(incoming || {})) {
    const old = prev[id]
    // a result written locally (a refresh button, an action) is newer than
    // what a poll that started earlier can bring back
    if (old && entry && old.fetchedAt && entry.fetchedAt && entry.fetchedAt < old.fetchedAt) {
      out[id] = old
      continue
    }
    out[id] = shareEntry(id, entry, old)
    if (out[id] !== old) changed = true
  }
  if (!changed && Object.keys(prev).length !== Object.keys(out).length) changed = true
  return changed ? out : state.data
}

// Writes one task's fresh result (from a run or an action response) into the
// data map, keeping the schedule fields the result does not carry.
export function setTaskEntry(id: string, entry: any) {
  if (!entry || typeof entry !== 'object') return
  const prev = state.data?.[id]
  const merged = { ...(prev || {}), ...entry }
  const shared = shareEntry(id, merged, prev)
  if (shared !== prev) setState({ data: { ...(state.data || {}), [id]: shared } })
}

// Runs a task now and shows its result at once.
export async function runTaskNow(id: string): Promise<any> {
  const r = await runTaskApi(id)
  if (r && r.fetchedAt !== undefined) setTaskEntry(id, r)
  refreshData()
  return r
}

// ---------- boot & polling ----------

const POLL_MS = 10000
let pollTimer: any = null
let polling = false
let pollAgain = false

// the last background-picture stamp per theme seen in the data poll; a new
// one means the server swapped the file, and the config (which holds the
// versioned URL) has to be re-read for the page to show it. Only used with
// a server that does not report revisions.
let dynamicStamps = ''

function revsDiffer(remote: Record<string, number> | undefined): boolean {
  if (!remote) return false
  const local = state.config.revs || {}
  return Object.keys(remote).some((k) => remote[k] !== local[k])
}

function schedulePoll(delay = POLL_MS) {
  clearTimeout(pollTimer)
  pollTimer = null
  if (document.hidden) return
  pollTimer = setTimeout(refreshData, delay)
}

// One poll at a time; asking while one is out queues exactly one more, so a
// refresh after a run always sees the run's result.
export async function refreshData(): Promise<void> {
  if (polling) { pollAgain = true; return }
  polling = true
  clearTimeout(pollTimer)
  try {
    const raw = await getData()
    const legacy = !(raw && raw.tasks && raw.revs)
    const tasks = legacy ? raw : raw.tasks
    const data = mergeTasks(tasks)
    setState(data !== state.data || state.dataFailed || !state.dataAt
      ? { data, dataFailed: false, dataAt: Date.now() }
      : { dataAt: Date.now() })
    if (!legacy) {
      if (revsDiffer(raw.revs) && !saveInFlight()) reloadConfig()
    } else {
      const themes = tasks?.dynamicBackground?.data?.themes
      const stamps = themes ? Object.values(themes).map((t: any) => t.fetchedAt || 0).join(',') : ''
      if (stamps !== dynamicStamps) {
        const first = dynamicStamps === ''
        dynamicStamps = stamps
        if (!first) reloadConfig()
      }
    }
  } catch {
    // the last good data stays on screen, marked stale by the status strip
    if (!state.dataFailed) setState({ dataFailed: true })
  } finally {
    polling = false
    if (pollAgain) { pollAgain = false; refreshData() } else schedulePoll()
  }
}

let reloading: Promise<void> | null = null

// Re-reads the saved config, for changes made somewhere else (another tab,
// another device, the server itself) and applies the look.
export function reloadConfig(): Promise<void> {
  if (reloading) return reloading
  reloading = (async () => {
    try {
      const { cfg, about } = adoptConfig(await getConfig())
      setState({ config: cfg, about: about || state.about })
      applyAppearanceSideEffects()
    } catch {
      // the poll marks the server unreachable; the config on screen stays
    } finally {
      reloading = null
    }
  })()
  return reloading
}

// After a failed layout save: load what is really saved and redraw the grid from it.
export async function resyncLayout() {
  await reloadConfig()
  setState({ layoutEpoch: state.layoutEpoch + 1 })
}

// ---------- leaving Settings with unsaved changes ----------

let leaveGuard: (() => boolean) | null = null

export function setLeaveGuard(fn: (() => boolean) | null) {
  leaveGuard = fn
}

export function leaveSettings(target: string) {
  leaveGuard = null
  setState({ leaveTarget: null })
  location.hash = target
}

function onHashChange(e: HashChangeEvent) {
  const toSettings = location.hash.startsWith('#/settings')
  if (state.route === 'settings' && !toSettings && leaveGuard && leaveGuard()) {
    const target = location.hash || '#/'
    history.replaceState(null, '', e.oldURL)
    setState({ leaveTarget: target, editMode: false })
    return
  }
  setState({
    route: toSettings ? 'settings' : 'dashboard',
    editMode: toSettings ? false : state.editMode,
  })
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

let bootStarted = false

// Nothing is shown, and nothing can save, until a real config has loaded;
// until then the page says so and keeps retrying with backoff.
export async function boot() {
  if (bootStarted) return
  bootStarted = true
  window.addEventListener('hashchange', onHashChange)
  document.addEventListener('visibilitychange', () => {
    if (!state.booted) return
    if (document.hidden) { clearTimeout(pollTimer); pollTimer = null }
    else refreshData()
  })
  let delay = 1000
  for (;;) {
    try {
      const { cfg, about } = adoptConfig(await getConfig())
      state.config = cfg
      state.about = about
      break
    } catch {
      if (!state.bootFailed) setState({ bootFailed: true })
      await sleep(delay)
      delay = Math.min(delay * 2, 30000)
    }
  }
  state.activeDashId = safeGet('nestx-dash')
  applyAppearanceSideEffects()
  setState({ booted: true, bootFailed: false })
  refreshData()
}
