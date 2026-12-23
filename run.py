#!/usr/bin/env python3
# language: Python 3.11, file: run.py, target: Linux/Windows
"""
Single-process Rollomons launcher:
  - HTTP server on HOST:PORT (api_server.Handler)
  - Startup full sync of 1..MAX_ID in background (parallel)
  - 20s watcher: resale refresh, Chrono search discovery,
    rotating full sweep fallback, window scan near max ID, thumbnails.
"""
from __future__ import annotations
import os
import time
import signal
import logging
import threading
from http.server import ThreadingHTTPServer

os.environ.setdefault("ROLLOMONS_MAX_ID", "2000")
import api_server as srv

HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "3000"))
WATCH_CYCLE = int(os.environ.get("WATCH_CYCLE", "20"))
RESALE_BATCH = int(os.environ.get("RESALE_BATCH", "30"))
MAX_ID = int(os.environ.get("ROLLOMONS_MAX_ID", "2000"))
SCAN_CHUNK = int(os.environ.get("SCAN_CHUNK", "50"))
SEARCH_EVERY = int(os.environ.get("SEARCH_EVERY", "3"))

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger("run")
_stop = threading.Event()

def _sig(signum, frame):
    log.info("signal %d — shutting down", signum)
    _stop.set()

def db_max_id() -> int:
    rows = srv.db_rows("SELECT COALESCE(MAX(id), 0) AS m FROM items")
    return int(rows[0]["m"]) if rows else 0

def db_ids() -> set[int]:
    rows = srv.db_rows("SELECT id FROM items")
    return {int(r["id"]) for r in rows}

def db_limited_ids() -> list[int]:
    rows = srv.db_rows("SELECT id FROM items WHERE limited = 1 ORDER BY id ASC")
    return [int(r["id"]) for r in rows]

def fetch_resale_for(iid: int, item: dict | None = None) -> None:
    if item is None:
        item = srv.fetch_item_details(iid)
    if not item or not item.get("limited"):
        return
    resale = srv.fetch_resale(iid)
    if not resale:
        return
    con = srv.db.init_db()
    try:
        srv.save_resale_stats(con, item, resale)
        con.commit()
    finally:
        con.close()

def process_id(iid: int, known: set[int], pending_thumbs: set[int]) -> bool:
    item = srv.fetch_item_details(iid)
    if not item:
        return False
    con = srv.db.init_db()
    try:
        srv.db.upsert_item(con, item)
        con.commit()
    finally:
        con.close()
    known.add(iid)
    if item.get("limited"):
        if item.get("lowest_price") is None:
            try:
                resale = srv.fetch_resale(iid)
                if resale:
                    lp = None
                    for k in ("lowestPrice", "lowest_price", "bestPrice", "lowestResalePrice", "lowestSellerPrice"):
                        v = resale.get(k)
                        if v is not None:
                            try:
                                fv = float(v)
                                if 0 < fv < 100_000_000:
                                    lp = fv
                                    break
                            except Exception:
                                pass
                    if lp is not None:
                        con = srv.db.init_db()
                        try:
                            con.execute("UPDATE items SET lowest_price=COALESCE(lowest_price, ?) WHERE id=?", (lp, iid))
                            con.commit()
                        finally:
                            con.close()
            except Exception:
                pass
        fetch_resale_for(iid, item)
        pending_thumbs.add(iid)
    return True

def search_limited_ids(max_pages: int = 200) -> set[int]:
    ids: set[int] = set()
    cursor = ""
    for _ in range(max_pages):
        params = "category=Collectibles&limit=30&sortOrder=Asc"
        if cursor:
            params += "&cursor=" + cursor
        url = f"{srv.BASE_URL}/apisite/catalog/v1/search/items?{params}"
        payload = srv.chrono_json(url)
        if not payload:
            params2 = "category=0&limit=30&sortType=0&creatorType=1&currency=3"
            if cursor:
                params2 += "&cursor=" + cursor
            url2 = f"{srv.BASE_URL}/apisite/catalog/v1/search/items?{params2}"
            payload = srv.chrono_json(url2)
        if not payload or not isinstance(payload, dict):
            break
        data = payload.get("data") or payload.get("items") or []
        if not isinstance(data, list) or not data:
            break
        for it in data:
            if not isinstance(it, dict):
                continue
            iid = it.get("id")
            if not iid and isinstance(it.get("item"), dict):
                iid = it["item"].get("id")
            if iid:
                try:
                    ids.add(int(iid))
                except Exception:
                    pass
        cursor = payload.get("nextPageCursor") or payload.get("nextPage") or payload.get("cursor") or ""
        if not cursor:
            break
    return ids

def initial_sync_thread():
    try:
        log.info("initial full sync 1..%d starting", MAX_ID)
        srv.sync_from_api(max_id=MAX_ID)
        log.info("initial full sync done")
    except Exception as e:
        log.exception("initial sync error: %s", e)

def watcher_loop():
    known = db_ids()
    pending_thumbs: set[int] = set()
    scan_cursor = 1
    cycle = 0
    search_warned = False
    log.info("watcher online — cycle=%ds max_id=%d known=%d limiteds=%d",
             WATCH_CYCLE, MAX_ID, len(known), len(db_limited_ids()))

    while not _stop.is_set():
        cycle += 1
        try:
            lim_ids = db_limited_ids()
            if lim_ids:
                start = (cycle * RESALE_BATCH) % len(lim_ids)
                for k in range(min(RESALE_BATCH, len(lim_ids))):
                    if _stop.is_set():
                        break
                    iid = lim_ids[(start + k) % len(lim_ids)]
                    fetch_resale_for(iid)
                    time.sleep(0.03)

            if cycle % SEARCH_EVERY == 0:
                try:
                    found = search_limited_ids()
                    if found:
                        new_ids = sorted(found - known)
                        if new_ids:
                            log.info("search found %d new ids: %s", len(new_ids), new_ids[:20])
                        for iid in new_ids[:200]:
                            if _stop.is_set():
                                break
                            process_id(iid, known, pending_thumbs)
                            time.sleep(0.03)
                    elif not search_warned:
                        log.info("search endpoint unavailable; using ID sweep")
                        search_warned = True
                except Exception as e:
                    log.warning("search error: %s", e)

            end = min(MAX_ID, scan_cursor + SCAN_CHUNK - 1)
            for iid in range(scan_cursor, end + 1):
                if _stop.is_set():
                    break
                if iid not in known:
                    process_id(iid, known, pending_thumbs)
                    time.sleep(0.02)
            scan_cursor = end + 1
            if scan_cursor > MAX_ID:
                scan_cursor = 1

            hi = max(db_max_id(), max(known) if known else 0)
            for iid in range(max(1, hi - 5), hi + 30):
                if _stop.is_set():
                    break
                if iid not in known:
                    process_id(iid, known, pending_thumbs)
                    time.sleep(0.02)

            if pending_thumbs:
                try:
                    srv.fetch_thumb_batch(sorted(pending_thumbs))
                except Exception as e:
                    log.warning("thumb batch error: %s", e)
                pending_thumbs.clear()
        except Exception as e:
            log.exception("watcher cycle error: %s", e)

        end_t = time.monotonic() + WATCH_CYCLE
        while time.monotonic() < end_t and not _stop.is_set():
            time.sleep(0.5)

def main():
    signal.signal(signal.SIGINT, _sig)
    signal.signal(signal.SIGTERM, _sig)
    con = srv.db.init_db()
    con.close()
    threading.Thread(target=initial_sync_thread, daemon=True).start()
    threading.Thread(target=watcher_loop, daemon=True).start()
    server = ThreadingHTTPServer((HOST, PORT), srv.Handler)
    log.info("HTTP server on http://%s:%d", HOST, PORT)
    try:
        server.serve_forever()
    finally:
        _stop.set()
        try:
            server.shutdown()
        except Exception:
            pass
        log.info("bye")

if __name__ == "__main__":
    main()
