# rollomons

Fan-made limited-item statistics archive for ChronoRev.

## Quick start

    export CHRONO_COOKIE='RBXLocale=en_us; .ROBLOSECURITY=...; .NIMBUSSECURITY=...'
    # or put the same line in cookies.env
    python3 api_server.py             # http://127.0.0.1:3000
    python3 fetcher.py                # optional 24/7 poller

The first request to `/data/limited_items.js` auto-seeds the SQLite DB from
ChronoRev (items 1-1000, limiteds + RAP + thumbnails). Thumbnails are cached
in `static/thumbs/`.

## Endpoints

- `GET /api/item/<id>/` — limited-only item JSON with live Chrono data, resale
  history, RAP/volume/price points, chart data, local thumbnail path.
- `GET /data/limited_items.js` / `.json` — current limiteds snapshot (served
  live from `rollomons.db`).
- `GET /api/sync` — trigger a manual sync from ChronoRev.
- `GET /static/thumbs/<id>.png` — cached thumbnail (auto-downloads if missing).

## Pages

- `/` — home
- `/catalog/` — limiteds grid
- `/itemtable/` — sortable/filterable table
- `/item/<id>/` — item detail page with charts
- `/players/`, `/leaderboard/`, `/badges/` — stubs

## Data

- `rollomons.db` — SQLite (ignored by git; auto-created)
- `static/thumbs/` — cached PNGs (ignored by git)
- `cookies.env` — your ChronoRev cookies (ignored by git)

Not affiliated with or endorsed by Roblox Corporation or ChronoRev.
