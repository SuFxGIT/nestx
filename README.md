<div align="center">

<picture>
  <source media="(prefers-color-scheme: light)" srcset="logo-light.png">
  <img src="logo.png" alt="NestX" width="260">
</picture>

**A self-hosted home dashboard where your services come home to roost.**

<a href="https://buymeacoffee.com/sufx"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Buy me a coffee" height="40"></a>

[![Image](https://img.shields.io/badge/ghcr.io-sufxgit%2Fnestx-2496ED?logo=docker&logoColor=white)](https://github.com/SuFxGIT/nestx/pkgs/container/nestx)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

<img src="docs/screenshots/dashboard.png" alt="NestX dashboard" width="100%">

</div>

> [!WARNING]
> NestX has **no login**, and none is planned. Anyone who can open the page can see your
> dashboards, change every setting and use its actions. Keep it on your home network and
> **never expose it to the internet**. To reach it away from home, use a VPN such as
> WireGuard or Tailscale.

## Contents

- [Features](#features)
- [Supported services](#supported-services)
- [Install](#install)
- [Options](#options)
- [Setup tips](#setup-tips)
- [Screenshots](#screenshots)
- [Updating and backups](#updating-and-backups)
- [Development](#development)

## Features

- **Live cards** for streams, downloads, calendar, requests, watch history, indexers,
  speed tests and system stats.
- **Drag and resize** cards on a grid, across as many dashboard tabs as you like.
- **Actions from the card**: approve requests, pause downloads, run speed tests,
  start or stop containers.
- **Top bar widgets**: search, weather (no API key needed) and a clock.
- **Themes and backgrounds**: dark and light themes, your own color, gradient or image,
  or a new picture every day from Bing, Wallhaven or Lorem Picsum.
- **Bookmarks, web pages and search bars** as cards.
- **Light on your services**: data is fetched on a schedule by the server and cached, so
  open tabs never hammer your apps. API keys never reach the browser.
- **Works on phones**, the grid stacks into one column.

## Supported services

| Service | What it shows |
| --- | --- |
| Tautulli | Active streams, recently added, watch history, top users and libraries |
| Radarr, Sonarr | Upcoming releases on the calendar and the poster showcase |
| SABnzbd | Download queue, speed and time left |
| Seerr (Overseerr, Jellyseerr) | Requests, with approve and decline |
| Prowlarr | Indexer status and VIP expiry |
| Speedtest Tracker | Recent speed tests, with a run test button |
| Glances | CPU, memory, temperatures, disks, network and containers |
| Unraid | Array, pools and parity status |
| TMDB | Trending and upcoming titles |
| Docker | Your containers, with start, stop and restart |

## Install

NestX runs as one container on port **6910**. Pick one of the options below, then open
`http://<your-server-ip>:6910` and connect your services in **Settings → Integrations**.

### Docker Compose

Create a `docker-compose.yml`:

```yaml
services:
  nestx:
    image: ghcr.io/sufxgit/nestx:latest
    container_name: nestx
    ports:
      - "6910:6910"
    environment:
      - TZ=Europe/London   # your time zone
      - PUID=1000
      - PGID=1000
    volumes:
      - ./data:/app/data
      # Optional, for the Docker card. Gives NestX full control of your containers.
      # - /var/run/docker.sock:/var/run/docker.sock
    restart: unless-stopped
```

Then start it:

```bash
docker compose up -d
```

### Docker run

```bash
docker run -d --name nestx -p 6910:6910 -e TZ=Europe/London -v /path/to/nestx:/app/data --restart unless-stopped ghcr.io/sufxgit/nestx:latest
```

### Unraid

In the **Docker** tab, click **Add Container** and fill in:

| Field | Value |
| --- | --- |
| Name | `nestx` |
| Repository | `ghcr.io/sufxgit/nestx:latest` |
| Network type | Bridge |
| Port | `6910` → `6910` |
| Path | `/mnt/user/appdata/nestx` → `/app/data` |
| Variables | `PUID` = `99`, `PGID` = `100`, `TZ` = your time zone |
| Path (optional, Docker card) | `/var/run/docker.sock` → `/var/run/docker.sock` |
| WebUI | `http://[IP]:[PORT:6910]` |

Click **Apply**.

### Windows (Docker Desktop)

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and keep the
   default WSL 2 engine. Start it and wait until it says the engine is running.
2. Make a folder for NestX, for example `C:\nestx`, and save this as
   `C:\nestx\docker-compose.yml`:

   ```yaml
   services:
     nestx:
       image: ghcr.io/sufxgit/nestx:latest
       container_name: nestx
       ports:
         - "6910:6910"
       environment:
         - TZ=Europe/London   # your time zone, as a tz database name
       volumes:
         - ./data:/app/data
         # Optional, for the Docker card. Gives NestX full control of your containers.
         # - /var/run/docker.sock:/var/run/docker.sock
       restart: unless-stopped
   ```

3. Open PowerShell in that folder and start it:

   ```powershell
   cd C:\nestx
   docker compose up -d
   ```

4. Open `http://localhost:6910`.

Or with a single command instead of a compose file:

```powershell
docker run -d --name nestx -p 6910:6910 -e TZ=Europe/London -v C:\nestx\data:/app/data --restart unless-stopped ghcr.io/sufxgit/nestx:latest
```

Notes for Windows:

- **Time zone.** `TZ` takes a tz database name like `Europe/Berlin` or `America/New_York`,
  not a Windows name like `W. Europe Standard Time`. See the
  [list of tz database names](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones).
- **PUID and PGID** can be left out. They only matter on Linux hosts.
- **Services on the same PC.** Inside the container, `localhost` is NestX itself. To reach an
  app running on this PC, use `http://host.docker.internal:<port>`.
- **Other devices.** To open NestX from a phone or another computer, use this PC's LAN
  address, `http://<pc-ip>:6910`. If Windows Firewall blocks it, allow the port from an
  administrator PowerShell, on private networks only:

  ```powershell
  New-NetFirewallRule -DisplayName "NestX" -Direction Inbound -Protocol TCP -LocalPort 6910 -Action Allow -Profile Private
  ```

- **Start with Windows.** Turn on **Start Docker Desktop when you sign in to your computer**
  in Docker Desktop's settings. With `restart: unless-stopped`, NestX starts with it.

The image is built for amd64 and arm64.

## Options

All options are environment variables, and all are optional.

| Variable | Default | What it does |
| --- | --- | --- |
| `TZ` | `UTC` | Your time zone, e.g. `Europe/Berlin`. The calendar follows it. |
| `PUID`, `PGID` | `1000`, `1000` | The user and group NestX runs as. On Unraid use `99` and `100`. |
| `NESTX_ALLOWED_HOSTS` | empty | Extra host names allowed to reach NestX, comma separated. See below. |
| `LOG_LEVEL` | `info` | Set to `debug` to log every request to your services (keys are masked). |
| `LOG_FORMAT` | readable | Set to `json` for JSON log lines. |

**Host names.** NestX answers to IP addresses, `localhost`, one-word names like `nestx`,
and local domains ending in `.lan`, `.local`, `.home`, `.internal` or `.home.arpa`. If you
open it through any other name, for example a local reverse proxy at `dash.example.com`,
add that name to `NESTX_ALLOWED_HOSTS`.

**Docker card.** Mounting `/var/run/docker.sock` is optional and only needed by the Docker
card. It gives NestX full control of the containers on that host, so only mount it if you
want that card.

## Setup tips

- **Use LAN addresses.** Connection tests run from the NestX container, not your browser,
  so use addresses the container can reach, like `http://192.168.1.10:7878`, not `localhost`.
- **Quick entry.** Type a bare IP in a URL field and it becomes `http://ip:defaultport`.
  The copy button next to a URL applies that host to every other service.
- **HTTPS.** Self-signed certificates are rejected. Use `http://` on your LAN or a trusted
  certificate.
- **Glances.** Run Glances 4 or 5 in web mode (`-w`) with `network_mode: host`, mount
  `/:/rootfs:ro` for disks and `/var/run/docker.sock` for containers, and add
  `[fs] allow=shfs` to `glances.conf` on Unraid. A username and password are only needed
  when Glances runs with `--password`.
- **Unraid.** Create an API key with the **Viewer** role under Settings → Management Access →
  API Keys (Unraid 7.2 and newer, or the Connect plugin on 6.12 and newer).
- **Refresh rates.** Set how often each source is fetched in **Settings → Tasks**, from
  every 15 seconds to once a day.

## Screenshots

| Light theme | Edit mode |
| --- | --- |
| <img src="docs/screenshots/dashboard-light.png" alt="Light theme"> | <img src="docs/screenshots/edit-mode.png" alt="Edit mode"> |

| Settings | Phone |
| --- | --- |
| <img src="docs/screenshots/settings.png" alt="Settings"> | <img src="docs/screenshots/mobile.png" alt="Phone" width="260"> |

## Updating and backups

- **Update:** pull the new image and recreate the container (`docker compose pull && docker compose up -d`,
  or **Check for Updates** on Unraid).
- **Backup:** everything lives in the data folder. `config.json` holds your settings, and the
  previous version is kept as `config.json.bak`.
- **Reset:** stop the container and delete `config.json`.

API keys are stored in plain text in `config.json`. They never reach the browser, but anyone
who can read the data folder can read them.

## Development

```bash
npm install
cd web && npm ci && npm run build && cd ..
node server.js
```

The server runs on port 6910 and serves the built frontend from `web/dist`. `PORT` and
`DATA_DIR` change the port and the data folder. For architecture notes, see
[CLAUDE.md](CLAUDE.md).

## Support

If NestX is useful to you, you can
[buy me a coffee](https://buymeacoffee.com/sufx). Bug reports and ideas are welcome in
[Issues](https://github.com/SuFxGIT/nestx/issues).

## License

MIT, see [LICENSE](LICENSE).
