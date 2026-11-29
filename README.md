<picture>
  <source media="(prefers-color-scheme: light)" srcset="logo-light.png">
  <img src="logo.png" alt="Nest X" width="240">
</picture>

# NestX

A self-hosted home dashboard where your services come home to roost. Runs on port **6910**.

<a href="https://buymeacoffee.com/sufx"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Buy me a coffee"></a>

## Dashboard

Cards live on a grid ([gridstack.js](https://github.com/gridstack/gridstack.js)) that is
locked during normal use. Hover the topbar and choose **Edit dashboard** to unlock it: drag
cards by their header, resize from the bottom-right corner, and use the per-card refresh and
settings buttons, which only show while editing. The layout saves automatically; **Done
editing** locks the grid again. On phones the grid stacks into one column without touching
your saved layout.

The dashboard supports multiple **tabs** (Settings → Dashboard; the default tab can be
renamed but not deleted, deleting another tab moves its cards home). Settings → **Cards**
chooses which tabs each card appears on, a card can live on several at once, and the X
button in edit mode removes it from the current tab. A tab can also hold the same card
more than once: the + button offers **Add another** for a card already there, and the copy
starts with the first one's settings. Every card's settings include a custom **title** and
a **Hide header** switch (the header comes back while editing). Data is still fetched once
per source no matter how many cards show it. Settings → Dashboard also manages
**bookmarks**: an uploaded icon plus a URL, placeable on any tab as a small tile that opens
in a new browser tab; **web pages**, any URL embedded live in a card; and **search bars**,
a search box in a card that opens results in a new tab, each with its own engine.

Current cards:

- **Recently added** (Tautulli), what just landed in your libraries and when. Two views in
  its card settings: **Posters**, a strip you grab with the mouse and throw sideways with
  momentum, or **List**, two lines per item with a poster, type chip, and "3h ago" timing.
  Artwork is proxied through NestX, so the browser never sees your Tautulli URL or key.
- **Downloads** (SABnzbd), the queue with per-item progress, size, status, and time left;
  header shows queue depth and current speed. List (two lines) or compact (one line) view.
- **Speed tests** (Speedtest Tracker), recent results with ↓/↑ Mbps, ping, server, and
  when they ran; latest result summarized in the header. List or compact view.
- **Calendar** (Radarr + Sonarr), the next 14 days: a square date badge (month, day,
  weekday), title with a movie/series icon, release info (in cinemas / digital / physical
  or SxxExx), and the exact time.
- **Poster showcase** (Radarr + Sonarr + Tautulli), a rotating full-card poster of
  upcoming releases; while something is playing it can pin the active streams instead,
  cycling between them with the watch progress overlaid. Rotation speed (5–60s) and
  transition (fade / slide / zoom) are per-card settings. Starts hidden, add it from
  Settings → Cards.
- **Indexers** (Prowlarr), one line per indexer with protocol, OK/Failing/Disabled status,
  and the VIP expiry of private trackers (a card setting toggles it); a Test button runs Prowlarr's test-all and pulls the results straight in.
  The Speed tests card has a matching Run test button that triggers a real speed test in
  Speedtest Tracker and shows the result as soon as it finishes.
- **Seerr requests** (Seerr), recent Jellyseerr/Overseerr requests with poster, title,
  a color-coded Approved/Pending/Rejected badge, requester, and request time. Pending
  requests can be approved or rejected right from the card.
- **Watch history** (Tautulli), recent plays. List view: tiny poster, title with a
  Direct Play/Transcode chip, then user, watched-percent, and when it was watched.
  Posters view: the same drag strip as Recently added with the watched time overlaid.
- **Active streams** (Tautulli), one row per stream with progress bar, elapsed/total time,
  username and player, plus badges for play state, Direct Play / Direct Stream / Transcode,
  container (`mkv → mp4` when converting), resolution, subtitle language, LAN/WAN, and
  bandwidth. The header shows total stream count and bandwidth, when the data was last
  fetched, and a refresh-now button.
- **System** (Glances, and optionally Unraid), CPU, load, CPU temperature, memory and swap,
  storage as the array and pools with expandable disks,
  disk I/O and network rates, top containers by CPU and by memory, and uptime. Four views:
  Graphs (tiles with a history sparkline and an adjustable fill), Ticker (a stock-crawl
  of the numbers), List, and Compact. Every metric has its own toggle, storage defaults
  to the Unraid array and cache, and the header carries CPU and RAM chips.

Data is fetched by server-side tasks on a schedule (Settings → **Tasks**, presets from every
15 seconds to every 24 hours). The browser only polls NestX's cached copy, so short
intervals don't hammer your services from every open tab.

Each card has a gear button with its own settings, Active streams offers a **view mode**:
List (badges, player, timing) or Compact (one slim line per stream).

Settings → **Appearance** themes the entire app, dashboard, cards, and settings, with two
palettes: Midnight Slate (default, dark) and First Light (light). The Cards section there
sets, per theme, how transparent the cards are and how much they blur what shows through,
with a live sample card. Themes are token sets in
`web/src/anatomy.css`; adding one is a single CSS block plus matching entries in
`THEME_IDS` (server.js) and `THEMES` (web/src/lib/store.ts).

The background is separate from the theme and shared by every page, dashboard and
settings alike: the theme's own ground by default, or your own color, two-color
gradient, or image URL (Appearance → Background). The image tab can also **pick a picture
for you**: Bing's picture of the day, a Wallhaven wallpaper in a category you choose
(landscapes, space, cities, minimal, anime…), or a random Lorem Picsum photo, replaced
on the Background picture task's schedule (daily by default), stored in the data folder with a credit line and a "New picture now"
button. No API keys needed. The top bar is also customizable there
(theme strip, solid color, or fully transparent, with optional blur) and likewise spans
every page. Stream progress bars are large and color themselves by progress, red-orange
early, amber midway, vibrant green near the end.

## Top bar widgets

Settings → **Widgets** toggles what lives in the top bar on every page:

- **Search bar**, type and press Enter to search in a new tab. Configure the redirect URL
  (terms are appended, or replace `{query}`) and the placeholder text.
- **Weather**, current conditions from [Open-Meteo](https://open-meteo.com), no API key
  needed. Set a location name and °C/°F; fetched on the Tasks schedule (15 min default).
- **Date & time**, a clock in your device's locale format.

## Run it

```bash
docker compose up -d --build
```

Then open `http://<your-server-ip>:6910`.

Or without compose:

```bash
docker build -t nestx .
docker run -d --name nestx -p 6910:6910 -v /path/to/appdata/nestx:/app/data --restart unless-stopped nestx
```

Settings are stored in `/app/data/config.json`, mount it to keep them across updates.
`docker logs nestx` carries leveled logs; add `-e LOG_LEVEL=debug` to trace every upstream
fetch (API keys are masked), `-e LOG_FORMAT=json` for raw JSON lines.
Mounting `/var/run/docker.sock` is optional and only needed by the Docker card.

## Private image for collaborators

Every push to `main` builds the image in GitHub Actions and pushes it to GitHub
Container Registry as `ghcr.io/sufxgit/nestx:latest` (plus a commit-sha tag). The
package is private and linked to this repo, so exactly the people with repo access can
pull it, nobody else.

To pull it as a collaborator:

1. Create a GitHub personal access token (classic) with the `read:packages` scope.
2. `docker login ghcr.io -u <your-github-username>` and paste the token as the password.
3. `docker pull ghcr.io/sufxgit/nestx:latest`

## Install on Unraid

1. Open the Unraid **terminal** (top right in the web UI) and log in to the registry,
   using a GitHub token with `read:packages` as the password:

   ```bash
   docker login ghcr.io -u <your-github-username>
   ```

2. Go to the **Docker** tab, click **Add Container**, and fill in:

   | Field | Value |
   | --- | --- |
   | Name | `nestx` |
   | Repository | `ghcr.io/sufxgit/nestx:latest` |
   | Network type | Bridge |
   | Port | host `6910` → container `6910` |
   | Path | host `/mnt/user/appdata/nestx` → container `/app/data` |
   | Path (optional, for the Docker card) | host `/var/run/docker.sock` → container `/var/run/docker.sock` |
   | WebUI (optional) | `http://[IP]:[PORT:6910]` |

3. Click **Apply**. NestX comes up at `http://<unraid-ip>:6910`; point the integrations
   at your services with LAN IPs and you are done.

Notes for Unraid:

- The registry login lives in `/root/.docker/config.json`, which does not survive a
  reboot. The running container is unaffected, but run `docker login ghcr.io` again
  before updating the container after a reboot.
- To update: **Check for Updates** on the Docker tab (or force update on the container)
  after a new push to `main` has finished building in GitHub Actions.

## Integrations

Settings → Integrations connects NestX to:

| Service | Default port | Test endpoint | Shows |
| --- | --- | --- | --- |
| Seerr (Overseerr/Jellyseerr) | 5055 | `/api/v1/settings/about` | version |
| Prowlarr | 9696 | `/api/v1/system/status` | version |
| Radarr | 7878 | `/api/v3/system/status` | version |
| SABnzbd | 8080 | `/api?mode=queue` | version |
| Sonarr | 8989 | `/api/v3/system/status` | version |
| Speedtest Tracker | 2216 | `/api/healthcheck` + token check | health (its API exposes no version) |
| Tautulli | 8181 | `/api/v2?cmd=get_tautulli_info` | version |
| Unraid | 80 | `/graphql` info query | Unraid and API versions |
| Glances | 61208 | `/api/4/status` or `/api/5/version`, then `cpu` with the login | version (Glances 4 or 5) |
| TMDB | cloud | `/3/configuration` | key validity (v3 key or v4 token) |

Connection tests run from the NestX server, not your browser, so there are no CORS issues ,
but it also means the URLs must be reachable **from the container**. Use LAN IPs
(e.g. `http://192.168.1.10:7878`), not `localhost`.

The Unraid integration (optional) feeds the System card the array as Unraid sees it: the
array and every pool always show their totals, a per-group switch expands the member
disks (parity included), and the parity check shows as its own metric. Create an API key
under Settings → Management Access → API Keys with the Viewer role (Unraid 7.2+, or the
Connect plugin on 6.12 and newer).

Glances needs a little more than a URL: run it as Glances 4 or 5 in web mode (`-w`), give its
container `network_mode: host` so it sees the host's interfaces, mount `/:/rootfs:ro` so it
sees the host's disks and `/var/run/docker.sock` so it can report on containers, and add `[fs] allow=shfs` to
`glances.conf`, without which Unraid's `/mnt/user` is hidden. A username and password are
optional and only needed when Glances runs with `--password`.

Tips in the URL fields:

- Type a bare IP and it becomes `http://ip:defaultport` when you leave the field.
- The copy button next to any URL applies that host to every other service with its default port.

## Notes

- API keys are stored in plain text in `config.json`, same as most dashboard apps, keep NestX on your LAN.
- Self-signed HTTPS certificates are rejected; use `http://` on the LAN or a trusted cert.
