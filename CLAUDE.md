# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

NestX is a self-hosted home dashboard (Homarr/homepage style) for a homelab. It shows data
cards from the user's services (Tautulli, Radarr, Sonarr, Prowlarr, SABnzbd, Seerr,
Speedtest Tracker, TMDB) and is deployed as a Docker container on port **6910**.

## Commands

```bash
npm install                 # server deps (express, gridstack)
node server.js              # run locally on :6910 (PORT / DATA_DIR env override)

cd web && npm install       # frontend deps (React 19, Vite, Tailwind v4, shadcn base-nova)
cd web && npm run build     # build the frontend into web/dist (tsc -b && vite build)
cd web && npm run typecheck # type-check only (tsc -b)

docker compose up -d --build          # multi-stage: builds web/dist, then the server image
docker build -t nestx:latest .        # image only
```

Runtime state lives in `data/config.json` (bind-mounted to `/app/data`); delete it to reset.
The dev host is the user's Unraid server, their real services run on the same box, and a `nestx` container is usually already running (`docker restart nestx`
after rebuilding the image).

## Architecture

The frontend is **`web/`** — React 19 + Vite + Tailwind v4 + shadcn/ui (base-nova preset,
Base UI primitives; use the shadcn skill/CLI for components). `server.js` serves `web/dist`
when it exists; **`public/` is the frozen legacy vanilla frontend** kept only as a fallback
for unbuilt checkouts — new UI work happens in `web/`, never in `public/`. Key layout:

- `web/src/lib/store.ts` — module-singleton state (config, polled data, editMode, route)
  with a selector-based `useStore(selector, isEqual)` hook (Object.is or shallowEqual, so a poll
  only re-renders cards whose data changed); all constants, helpers, formatters, and the
  instant-save functions. `lib/layout.ts` — per-dashboard layout capture/flush/beacon.
- `web/src/dashboard/GridBoard.tsx` — gridstack stays imperative (cellHeight 1px,
  `columnOpts.columnMax` MUST equal the configured column count, appearance.grid.columns
  with default 14, or saves die; the server rescales all layouts when it changes; a
  pointermove tracker live-corrects the drag placeholder column and preserves gridstack's
  `_orig` drag bookkeeping across mid-drag updates); card content renders
  into items via React portals. `dashboard/cards.tsx` — the CARDS registry: per-card
  Body/Count/Settings/HeaderAction components composed from `components/anatomy.tsx`
  (ListRow / CompactRow / PosterStrip / Chip / ProgressBar — the Card Anatomy artifact).
- `web/src/settings/*` — SettingsPage owns the draft (integrations+widgets+tasks share
  the save bar); General/Dashboard/Cards/Appearance tabs save instantly.
- `web/src/anatomy.css` — the NestX token system with all six themes, prefixed `--nx-*`,
  plus a mapping block that derives shadcn's semantic variables (--background, --primary,
  --border…) from the nx tokens so shadcn components theme automatically. shadcn semantic
  color names collide with old NestX names (--muted, --accent) — always use `--nx-*` for
  NestX tokens in web/.

The backend (`server.js`) is unchanged by the migration:

- **`server.js`** — single-file Express app. Serves `public/` statically, plus
  `/vendor/gridstack` straight out of `node_modules/gridstack/dist`. All state is one JSON
  blob (`{ integrations, tasks, dashboards, bookmarks, cards, widgets, general,
  appearance }`) read/written atomically via `loadConfig()`/`saveConfig()`.
  `POST /api/config` merges only the top-level sections present in the body — callers send
  just the section they changed, plus `baseRevs` for those sections: the server keeps a
  per-section `revs` counter, bumps it on every change, and answers 409 to a stale
  baseRevs so an old tab or another device can never overwrite newer settings (the client
  reloads the config then; each poll also reloads it when `revs` moved). Saves are queued
  one at a time in store.ts. Dashboards are named tabs, each with its own layout array
  (entry ids are card ids, `bm-<bookmarkId>`, or card copies `<cardId>-<uid>`); a card may
  appear on several tabs and more than once per tab; the legacy flat `config.layout`
  migrates into `dashboards[0]` once. Bookmark
  icons are base64 data URIs validated by an anchored regex (json body limit is 2mb for
  this reason). Fresh installs start with an empty dashboard; there is no default card
  seed, cards are added via the top bar + button or Settings → Cards.
- **`public/app.js`** — vanilla-JS SPA, hash-routed (`#/` dashboard, `#/settings`). DOM is
  built with the `el()` helper, no templates. Settings edits accumulate in a `draft` object
  (survives tab/page switches) and only hit the server via the save bar.

Two subsystems span both files; understand them before touching cards or settings:

1. **Integration testers** (`TESTERS` in server.js). Every "Test connection" runs
   server-side to dodge CORS, calls the service's real API, and returns
   `{ ok, version, detail | error }`. Errors are pre-humanized on the server
   (`friendlyError()` maps ECONNREFUSED etc.); the client renders them verbatim.
   Service metadata for the UI (default ports, key labels, brand colors) is the
   `SERVICES` array in store.ts — ids must match `TESTERS` keys exactly. Integrations
   persist `{ url, apiKey }`, but keys never reach the browser: GET/POST config answers carry
   `keySet` instead, a posted entry without `apiKey` keeps the stored key, and `/api/test`
   reuses the stored key only for the same normalized URL; a service flagged `basicAuth` (Glances) also persists
   `username`, with the password riding in `apiKey`, gated server-side by
   `BASIC_AUTH_SERVICES` so every other entry keeps its shape. Glances must be v4 in web
   mode; the task reads `*_rate_per_sec` fields (absent on Glances' first sample, shown as
   measuring), reads the containers plugin only when the card asks for containers, and
   keeps its own 60-sample history ring on the server. The Unraid integration talks GraphQL
   (`unraidGraphql`, POST /graphql, x-api-key, Viewer-role key); the `unraidArray` task maps
   `array{disks,parities,caches,capacity,parityCheckStatus}` (decimal-KB fs fields ×1000,
   KiB sizes ×1024; pools grouped from cache slots by trailing-digit-stripped name). The
   System card storage is groups (array + pools) that always show totals; `fsExpand` names
   the groups expanded to member devices, `showParity` gates the parity metric; Glances
   mounts stand in when Unraid is not connected.

2. **Task scheduler + data cache** (`TASKS` in server.js). Each dashboard card or data
   widget is fed by a named task polled on a per-task interval
   (`config.tasks[id].interval`, seconds; presets offered in Settings → Tasks). A task
   declares `ready(cfg)` (its precondition — an integration for activeStreams, the enabled
   widget + location for weather) and `run(cfg)`. Results land in an in-memory cache
   served by `GET /api/data` as `{ revs, tasks }`; the browser polls that cheap cached
   endpoint globally every ~10s (topbar widgets need it on every page, not just the
   dashboard), one poll at a time, paused while the tab is hidden, keeping the last good
   data marked stale when a poll fails. `runTask` keeps one in-flight run per task. `scheduleTasks()`
   reruns when integrations/tasks/widgets change. Tasks map raw upstream responses to lean
   display shapes on the server — never ship whole third-party payloads to the client.

3. **Topbar widgets** (`config.widgets`, Settings → Widgets tab, draft/save-bar flow like
   integrations). Rendered by `renderTopWidgets()` into two topbar slots (`#tw-center` for
   the search bar, `#tw-info` for weather + clock beside the nav) present on every page:
   search (client-side redirect, `{query}` template), weather (Open-Meteo
   via the `weather` task; geocoding cached in-memory per location string), and a locale
   clock. The topbar's own look (theme|color|transparent + blur) and the page background
   are **per theme**, stored under `appearance.byTheme[themeId]` as `{ background, topbar }`,
   each falling back to that theme's own defaults (`THEME_APPEARANCE_DEFAULTS`, mirrored in
   server.js and store.ts). Within a theme both are shared across dashboard and settings.
   `appearance.theme` and `appearance.grid` stay global, and one uploaded image file is
   shared by every theme. Clients post only the keys they changed: `saveThemeAppearance()`
   writes just the active theme's slot and the server merges per theme id, so a stale tab
   saving grid prefs can never wipe a background. The progress bar look
   (`appearance.progress`: style pill | rect | dashed | fill, thickness, color preset,
   custom color, opacity, glow) is global like `grid`, sanitized by `sanitizeProgressLook`
   with the same keep-what-is-stored fallback, and applied by `applyProgressLook()` through
   `--nx-pb-*` root variables plus a `data-pb-style` root attribute the CSS branches on;
   `ProgressBar` reads the color preset itself via `progressFill()`. Fill mode paints the
   bar across the surface rows only (`.wh-row`, `.stream`, `.widget-body > .c-row`).
   A background's `dynamic` block (`enabled`, `source` bing | wallhaven | picsum, `category`
   for Wallhaven) makes the server fetch a picture into
   `data/dynamic-bg/<theme>.<ext>` (`refreshDynamicBackground`, run by the `dynamicBackground` task on its
   interval, daily by default, and synchronously inside POST /api/config when a theme
   switches it on or changes source or category) and point the theme's `url` at `/api/background/dynamic/<theme>?v=`; the credit
   and last error ride on GET /api/config as `background.dynamicInfo`, never saved.

The dashboard grid is [gridstack](https://github.com/gridstack/gridstack.js) (vanilla
equivalent of react-grid-layout), locked (`staticGrid`) outside edit mode. The topbar's
"Edit dashboard" button toggles `editMode` (client state, not persisted): unlocks
drag/resize via `grid.setStatic()`, and the `.view.editing` class reveals the per-card
refresh/gear/remove buttons (`.widget-act` slots `.act-1/2/3`). Only the active tab's grid
exists in the DOM; the `.dash-tabs` strip sits above it and the active tab id lives in
localStorage (`nestx-dash`). Layout changes are captured at gridstack `change` time, in edit mode
only (fit-to-content height changes are never saved), into
`pendingLayout` keyed by dashboard id, and only the `POST { dashboards }` is debounced;
`flushLayoutSave()` runs on every render/tab switch so edits survive navigation. Leaving
the dashboard exits edit mode.

## Conventions

- **API guards (server.js `/api` middleware).** Every mutation must carry `X-NestX: 1` (the
  `mutate()` helper in web/src/lib/api.ts adds it; `sendBeacon` can't, use keepalive fetch)
  and a present `Origin` must match `Host`. The Host must be an IP, localhost, a single-label
  name, a local suffix (.lan .local .home .internal .home.arpa) or listed in
  `NESTX_ALLOWED_HOSTS`. NestX has no login by design and is LAN-only; never add features
  that assume it is internet-facing. Every /api error is JSON `{ error }`, and the client
  shows it through `notify(message, tone)`, the inline status strip under the topbar
  (StatusStrip.tsx, no toasts). Date-only upstream fields travel as `YYYY-MM-DD` strings
  (calendar items get `allDay: true`) and the client parses them as local dates.
- **Container.** `docker-entrypoint.sh` (installed as nestx-entrypoint.sh) starts as root only
  to chown the data dir to `PUID:PGID` (default 1000) and join the Docker socket's group,
  then drops privileges with su-exec. The socket mount is opt-in. `TZ` sets calendar days.
- Adding a card = a `TASKS` entry (server: fetch + map) + a widget renderer keyed off the
  task id (client) + a default layout entry. Adding an integration = a `TESTERS` entry +
  a `SERVICES` entry. Per-card options (gear button in the widget head) are whitelisted in
  `CARD_SETTINGS` on the server and read via `cardSetting()` on the client; they save
  instantly, bypassing the save bar. `COMMON_CARD_SETTINGS` (`title`, `hideHeader`) is
  merged into every entry and rendered by the settings dialog itself (`CommonCardSettings`).
- **Card copies.** Every placement has settings of its own: the bare card id sits on one
  tab only, every further placement (same tab or another) is `<cardId>-<uid>` created by
  `placeCard()`, and `migrateCardCopies` splits pre-existing bare ids shared across tabs (`baseCardId()` on both sides resolves the
  type; card ids never contain a dash). Every Body/Count/Settings reads its id from
  `useCardId()` (the `CardIdContext` GridBoard provides around the whole card), never a
  literal; `useEntry()` and `runTask()` take the base id. The task still runs once: tasks
  that used to read card settings (calendar range and release types, watch history music,
  system mounts/interface/containers) now fetch the widest preset and each card filters
  client-side; settings that change the API query itself (TMDB region and trending window,
  Tautulli stats range) are integration options (`INTEGRATION_OPTIONS` on the server, the
  `options` list on a `SERVICES` entry, saved with the Integrations save bar) and are shared
  by every card the service feeds. The server GCs `cfg.cards` entries of copies no tab shows whenever
  dashboards are posted, so creation always posts settings first, placement second. Web
  pages (`iframe-<uid>`) and search bars (`search-<uid>`) are copies managed from
  Settings → Dashboard (`MANAGED_CARDS`), not the + picker.
- Card views compose the shared components, never bespoke markup: `ListRow` (two-line),
  `CompactRow` (one-line), `PosterStrip` (drag strip), the showcase slide, and for the
  System card the graph tile with its `Sparkline` and the ticker marquee — with `Chip` for
  every badge and `ProgressBar` (`invert` for usage) for every bar. A new view mode needs a
  branch in `CardShell`'s body-class chain; the grid re-fits on any card setting change. The structure (slots, which
  cards use which mode, per-card options) is documented in the Card Anatomy artifact:
  https://claude.ai/code/artifact/52ef323b-a363-4e9a-9745-4f397ed7c36a — update it (pass
  that URL as `url` to the Artifact tool) when modes change.
- The whole app is themed through tokens: every theme is one `:root[data-theme="…"]` block
  in `public/style.css` redefining the same token set (grounds, ink, accent, status, twigs);
  `THEME_IDS` (server) and `THEMES` (client, with preview swatches) must list the same ids.
  Status tokens (`--ok`/`--err`) are deliberately vibrant in every theme. Two things are
  theme-independent: progress bars color by progress (`progressColor()` in app.js, hue
  8→142) and the media badge tokens (`--nx-gold`/`--nx-film`/`--nx-tv`/`--nx-music`). The
  background itself is per theme (color | gradient | image | theme, sanitized server-side
  against CSS/URL injection); each theme's own ground is its default.
  New UI must use tokens, never ad-hoc colors — soft tints derive via `color-mix`. The
  nest/egg motif is the app's signature (status "eggs", empty states, twig tokens).
  A published artifact documents all six palettes:
  https://claude.ai/code/artifact/91c30e0c-1574-4112-92e3-00ee0007f78c — update it
  (pass that URL as `url` to the Artifact tool) when themes change.
- Logging is pino (`log` in server.js): debug traces every fetch and task run, warn is an
  expected upstream failure (`fail()`/friendly), error is a network fault or bug. `redactUrl`
  masks credential query params, keys never reach the logs. `LOG_LEVEL`/`LOG_FORMAT` env.
  Fetch timeouts: `FETCH_TIMEOUT_MS` 20s default, testers pass `TEST_TIMEOUT_MS` 8s, and
  `friendlyError` reports the timeout that actually applied.
- Copy is plain and specific ("Connection refused, nothing is listening on that port");
  errors never apologize and always say what to do next. Never use an em dash in
  copy, use a comma instead.
- API keys live in plain text in `config.json` by design (LAN-only app). The permission
  classifier blocks reading the user's service API keys from appdata or probing their live
  services — leave live-key testing to the user in the UI.
