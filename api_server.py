#!/usr/bin/env python3
# language: Python 3.11, file: api_server.py, target: Linux/Windows
"""Rollomons API + static server with SQLite cache, live Chrono API fallback, and local thumbnail saving."""
from __future__ import annotations
import json
import os
import re
import sqlite3
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

import db

ROOT = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("ROLLOMONS_DB", str(ROOT / "rollomons.db")))
THUMB_DIR = ROOT / "static" / "thumbs"
HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "3000"))

BASE_URL = "https://www.chronorev.com"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:154.0) Gecko/20100101 Firefox/154.0"
MAX_ID = int(os.environ.get("ROLLOMONS_MAX_ID", "350"))
PRICE_SENTINEL = 100_000_000.0
TIMEOUT = 15

# ─── load cookies.env ──────────────────────────────────────────────────────
def _load_cookies() -> tuple[str, str]:
    cookie, csrf = "", ""
    for fname in ("cookies.env", "cookies", ".env"):
        p = ROOT / fname
        if not p.exists():
            continue
        text = p.read_text(encoding="utf-8-sig").strip()
        for raw in text.splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k, v = k.strip(), v.strip().strip('"').strip("'")
            if k == "CHRONO_COOKIE":
                cookie = v
            elif k == "CHRONO_CSRF":
                csrf = v
        if cookie:
            break
    if not csrf and cookie:
        m = re.search(r"rbxcsrf4=([^;\s]+)", cookie)
        if m:
            csrf = m.group(1)
    return cookie, csrf

COOKIE_HEADER, CSRF_TOKEN = _load_cookies()
_sync_lock = threading.Lock()
_syncing = False

def capture_csrf(headers: dict[str, str]) -> None:
    global CSRF_TOKEN
    tok = headers.get("x-csrf-token", "").strip()
    if not tok:
        sc = headers.get("set-cookie", "")
        m = re.search(r"rbxcsrf4=([^;\s]+)", sc)
        if m:
            tok = m.group(1)
    if tok:
        CSRF_TOKEN = tok

def build_cookie() -> str:
    c = COOKIE_HEADER
    if CSRF_TOKEN:
        if "rbxcsrf4=" in c:
            c = re.sub(r"rbxcsrf4=[^;\s]+", f"rbxcsrf4={CSRF_TOKEN}", c)
        elif c:
            c = f"{c}; rbxcsrf4={CSRF_TOKEN}"
        else:
            c = f"rbxcsrf4={CSRF_TOKEN}"
    return c

def chrono_req(url: str, method: str = "GET", body: Any = None, auth: bool = False) -> tuple[int, bytes, dict[str, str]]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"User-Agent": UA, "Accept": "application/json, text/plain, */*"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    if auth:
        ck = build_cookie()
        if ck:
            headers["Cookie"] = ck
        if CSRF_TOKEN:
            headers["x-csrf-token"] = CSRF_TOKEN
        headers["Origin"] = BASE_URL
        headers["Referer"] = f"{BASE_URL}/catalog"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            hdrs = {k.lower(): v for k, v in r.headers.items()}
            capture_csrf(hdrs)
            return r.status, r.read(), hdrs
    except urllib.error.HTTPError as e:
        hdrs = {k.lower(): v for k, v in e.headers.items()}
        capture_csrf(hdrs)
        return e.code, e.read(), hdrs
    except Exception:
        return 0, b"", {}

def chrono_json(url: str, method: str = "GET", body: Any = None, auth: bool = False) -> Any:
    st, raw, _ = chrono_req(url, method, body, auth)
    if st != 200:
        return None
    try:
        return json.loads(raw.decode("utf-8", errors="replace"))
    except Exception:
        return None

def clean_price(v: Any) -> float | None:
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if f <= 0 or f >= PRICE_SENTINEL:
        return None
    return f

def parse_iso(s: str) -> datetime | None:
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None

def parse_item_obj(item: dict[str, Any]) -> dict[str, Any] | None:
    if not item or not item.get("id"):
        return None
    for_sale = bool(item.get("forSale") or item.get("isForSale") or item.get("isOnSale"))
    raw_lowest = item.get("lowestPrice")
    lowest = clean_price(raw_lowest)
    if not for_sale and raw_lowest and float(raw_lowest) >= PRICE_SENTINEL:
        lowest = None
    restrictions = item.get("itemRestrictions")
    if not isinstance(restrictions, list):
        restrictions = []
    limited = bool(
        item.get("limited")
        or item.get("isLimited")
        or item.get("isLimitedUnique")
        or restrictions
    )
    return {
        "id": int(item["id"]),
        "asset_id": item.get("assetId"),
        "product_id": item.get("productId"),
        "name": item.get("name"),
        "description": item.get("description"),
        "asset_type": item.get("assetType"),
        "creator_name": item.get("creatorName"),
        "limited": limited,
        "item_restrictions": restrictions,
        "price": clean_price(item.get("price")),
        "lowest_price": lowest,
        "for_sale": for_sale,
        "sales": int(item.get("sales") or item.get("saleCount") or 0),
        "created_at": item.get("created"),
        "updated_at": item.get("updated"),
    }

def fetch_item_details(item_id: int) -> dict[str, Any] | None:
    payload = chrono_json(f"{BASE_URL}/apisite/catalog/v1/catalog/items/{item_id}/details")
    if not isinstance(payload, dict):
        return None
    item = payload.get("item") if isinstance(payload.get("item"), dict) else payload
    parsed = parse_item_obj(item)
    if parsed:
        parsed["id"] = int(parsed["id"] or item_id)
    return parsed

def fetch_resale(item_id: int) -> dict[str, Any] | None:
    payload = chrono_json(f"{BASE_URL}/apisite/economy/v1/assets/{item_id}/resale-data")
    if not isinstance(payload, dict):
        return None
    return payload.get("data") if isinstance(payload.get("data"), dict) else payload

def download_thumb(item_id: int, img_url: str) -> bool:
    if not img_url or "placeholder" in img_url:
        return False
    THUMB_DIR.mkdir(parents=True, exist_ok=True)
    out = THUMB_DIR / f"{item_id}.png"
    if out.exists() and out.stat().st_size > 500:
        return True
    headers = {"User-Agent": UA}
    ck = build_cookie()
    if ck:
        headers["Cookie"] = ck
    req = urllib.request.Request(img_url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            raw = r.read()
            if raw:
                out.write_bytes(raw)
                return True
    except Exception:
        pass
    return False

def save_resale_stats(con: sqlite3.Connection, item: dict[str, Any], resale: dict[str, Any]) -> None:
    item_id = int(item["id"])
    now = datetime.now(timezone.utc)
    pts = []
    for p in resale.get("priceDataPoints") or []:
        d = parse_iso(p.get("date", ""))
        try:
            v = float(p.get("value"))
        except (TypeError, ValueError):
            continue
        if d and v > 0:
            pts.append((d, v))
            db.upsert_price_point(con, item_id, p["date"], v)
    vpts = []
    for p in resale.get("volumeDataPoints") or []:
        d = parse_iso(p.get("date", ""))
        try:
            v = float(p.get("value"))
        except (TypeError, ValueError):
            continue
        if d and v >= 0:
            vpts.append((d, v))
            db.upsert_volume_point(con, item_id, p["date"], v)
    pts.sort(key=lambda x: x[0])
    vpts.sort(key=lambda x: x[0])

    rap = clean_price(resale.get("recentAveragePrice"))
    if rap is None and pts:
        recent = [v for d, v in pts if now - d <= timedelta(days=7)]
        if not recent:
            recent = [v for _, v in pts[-5:]]
        rap = sum(recent) / len(recent) if recent else None

    vol_24h = sum(v for d, v in vpts if now - d <= timedelta(days=1))
    stock_val = resale.get("assetStock")
    if stock_val is None:
        stock_val = resale.get("numberRemaining")
    try:
        stock = int(stock_val or 0)
    except (TypeError, ValueError):
        stock = 0
    sales = int(resale.get("sales") or item.get("sales") or 0)

    stats = {
        "rap": rap,
        "value": "Not Assigned",
        "projected": 0,
        "hype": 0,
        "rare": 0,
        "stock": stock,
        "volume_24h": vol_24h,
        "sales": sales,
    }
    db.insert_snapshot(con, item_id, rap, item.get("lowest_price"), sales, stock)
    db.upsert_stats(con, item_id, stats)

def fetch_thumb_batch(ids: list[int]) -> None:
    if not COOKIE_HEADER or not ids:
        return
    chrono_json(f"{BASE_URL}/apisite/catalog/v1/catalog/items/252/details")  # prime csrf
    url = f"{BASE_URL}/apisite/thumbnails/v1/batch"
    for i in range(0, len(ids), 10):
        batch = ids[i : i + 10]
        body = [
            {"requestId": str(idx), "targetId": tid, "type": "Asset", "size": "150x150", "format": "Png"}
            for idx, tid in enumerate(batch)
        ]
        payload = chrono_json(url, method="POST", body=body, auth=True)
        if not isinstance(payload, dict):
            continue
        for entry in payload.get("data") or []:
            tid = entry.get("targetId")
            img_url = entry.get("imageUrl")
            if tid in batch and img_url and download_thumb(int(tid), img_url):
                try:
                    con = db.init_db()
                    db.set_thumbnail(con, int(tid), f"/static/thumbs/{tid}.png")
                    con.commit()
                    con.close()
                except Exception:
                    pass

def sync_from_api(max_id: int = MAX_ID) -> int:
    """Fetch catalog metadata, limited RAP, and save thumbnails to static/thumbs."""
    global _syncing
    with _sync_lock:
        if _syncing:
            return 0
        _syncing = True
    try:
        con = db.init_db()
        found: dict[int, dict[str, Any]] = {}
        def worker(iid: int):
            return fetch_item_details(iid)
        with ThreadPoolExecutor(max_workers=8) as ex:
            futs = [ex.submit(worker, i) for i in range(1, max_id + 1)]
            for fut in as_completed(futs):
                try:
                    item = fut.result()
                except Exception:
                    item = None
                if item:
                    db.upsert_item(con, item)
                    found[item["id"]] = item
        con.commit()

        limited_items = [it for it in found.values() if it.get("limited")]
        for item in limited_items:
            resale = fetch_resale(int(item["id"]))
            if resale:
                save_resale_stats(con, item, resale)
        con.commit()

        # fetch thumbnails for all items
        all_ids = sorted(found.keys())
        fetch_thumb_batch(all_ids)
        con.close()
        print(f"[api] auto-sync complete: {len(found)} items, {len(limited_items)} limited")
        return len(found)
    finally:
        _syncing = False

def ensure_seeded() -> None:
    try:
        con = db.init_db()
        count = con.execute("SELECT COUNT(*) FROM items").fetchone()[0]
        con.close()
    except Exception:
        count = 0
    if count == 0:
        print("[api] DB empty — syncing from Chrono API...")
        threading.Thread(target=sync_from_api, daemon=True).start()

# ─── formatting & queries ──────────────────────────────────────────────────
ITEM_QUERY = """
SELECT i.*,
       i.sales AS item_sales,
       s.rap, s.value, s.projected, s.hype, s.rare, s.stock, s.sales, s.volume_24h
FROM items i
LEFT JOIN item_stats s ON s.item_id = i.id
"""

def format_item(row: sqlite3.Row) -> dict:
    try:
        restrictions = json.loads(row["item_restrictions"] or "[]")
    except Exception:
        restrictions = []

    price = row["price"]
    lowest = row["lowest_price"]
    if lowest is not None and float(lowest) >= PRICE_SENTINEL:
        lowest = None
    if price is not None and float(price) >= PRICE_SENTINEL:
        price = None
    for_sale = bool(row["for_sale"])
    if price == 0:
        price_status = "Free"
    else:
        price_status = None

    local_thumb = THUMB_DIR / f"{row['id']}.png"
    if local_thumb.exists() and local_thumb.stat().st_size > 500:
        thumb = f"/static/thumbs/{row['id']}.png"
    else:
        thumb = row["thumbnail_url"] or None
        if thumb and thumb.startswith("/static/thumbs/"):
            thumb = None

    stock = row["stock"]
    sales = row["sales"] if row["sales"] is not None else (row["item_sales"] or 0)

    return {
        "id": int(row["id"]),
        "assetType": row["asset_type"],
        "name": row["name"],
        "description": row["description"],
        "genres": ["All"],
        "creatorType": "User",
        "creatorTargetId": 1,
        "creatorName": row["creator_name"] or "ROBLOX",
        "offsaleDeadline": None,
        "itemRestrictions": restrictions,
        "itemType": "Asset",
        "saleCount": int(sales),
        "totalCopies": int(stock) if stock else int(sales),
        "serialCount": int(stock) if stock else int(sales),
        "favoriteCount": 0,
        "isForSale": for_sale,
        "isOnSale": for_sale,
        "price": price,
        "lowestPrice": lowest,
        "priceStatus": price_status,
        "unitsAvailableForConsumption": int(stock) if stock and stock > 0 else None,
        "limited": bool(row["limited"]),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "thumbnailUrl": thumb,
        "rap": row["rap"],
        "recentAveragePrice": row["rap"],
        "rapAfterSale": row["rap"],
        "value": row["value"] if row["value"] is not None else "Not Assigned",
        "estimatedValue": row["value"],
        "projected": row["projected"] or 0,
        "hype": row["hype"] or 0,
        "rare": row["rare"] or 0,
        "stock": stock,
        "sales": int(sales),
    }

def db_rows(query: str, params: tuple = ()) -> list[sqlite3.Row]:
    con = sqlite3.connect(DB_PATH, timeout=10)
    con.row_factory = sqlite3.Row
    try:
        return con.execute(query, params).fetchall()
    finally:
        con.close()


def attach_chart_data(item_id: int, item: dict) -> dict:
    pp = db_rows("SELECT date, value FROM price_points WHERE item_id = ? ORDER BY date ASC", (item_id,))
    vp = db_rows("SELECT date, value FROM volume_points WHERE item_id = ? ORDER BY date ASC", (item_id,))
    rs = db_rows("SELECT captured_at, rap FROM resale_snapshots WHERE item_id = ? ORDER BY captured_at ASC", (item_id,))
    bp = db_rows("SELECT captured_at, lowest_price FROM resale_snapshots WHERE item_id = ? AND lowest_price IS NOT NULL ORDER BY captured_at ASC", (item_id,))
    item["priceDataPoints"] = [{"date": r["date"], "value": r["value"]} for r in pp]
    item["volumeDataPoints"] = [{"date": r["date"], "value": r["value"]} for r in vp]
    item["rapDataPoints"] = [
        {"date": datetime.fromtimestamp(r["captured_at"], tz=timezone.utc).isoformat(), "value": r["rap"]}
        for r in rs if r["rap"] is not None
    ]
    item["bestPriceDataPoints"] = [
        {"date": datetime.fromtimestamp(r["captured_at"], tz=timezone.utc).isoformat(), "value": r["lowest_price"]}
        for r in bp if r["lowest_price"] is not None
    ]
    return item


def get_item(item_id: int) -> dict | None:
    live = fetch_item_details(item_id)
    if not live or not live.get("limited"):
        return None
    con = db.init_db()
    try:
        db.upsert_item(con, live)
        resale = fetch_resale(item_id)
        if resale:
            save_resale_stats(con, live, resale)
        con.commit()
    finally:
        con.close()
    try:
        fetch_thumb_batch([item_id])
    except Exception:
        pass
    rows = db_rows(ITEM_QUERY + " WHERE i.id = ? AND i.limited = 1", (item_id,))
    if not rows:
        return None
    item = format_item(rows[0])
    return attach_chart_data(item_id, item)


def get_limited_snapshot() -> dict:
    rows = db_rows(ITEM_QUERY + " WHERE i.limited = 1 ORDER BY s.rap DESC, i.id ASC")
    items = [format_item(r) for r in rows]
    return {
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "apis": {
            "hexium_limited_items": {
                "source": "/api/catalog",
                "search_total": len(items),
                "total_fetched": len(items),
                "total_available": len(items),
                "items": items,
            }
        },
    }

class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def send_json(self, status: int, payload: dict):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def send_bytes(self, status: int, body: bytes, ctype: str):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        if ctype == "image/png":
            self.send_header("Cache-Control", "public, max-age=3600")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def guess_type(self, path: Path) -> str:
        ext = path.suffix.lower()
        return {
            ".html": "text/html; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".json": "application/json; charset=utf-8",
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".svg": "image/svg+xml",
            ".ico": "image/x-icon",
            ".woff2": "font/woff2",
        }.get(ext, "application/octet-stream")

    def serve_file(self, path: Path):
        if not path.exists() or not path.is_file():
            self.send_error(404, "Not found")
            return
        self.send_bytes(200, path.read_bytes(), self.guess_type(path))

    def do_GET(self):
        raw_path = unquote(urlparse(self.path).path)

        # Trigger sync manually
        if raw_path == "/api/sync":
            threading.Thread(target=sync_from_api, daemon=True).start()
            self.send_json(200, {"status": "sync started"})
            return

        # Single item API
        m = re.match(r"^/api/item/(\d+)/?$", raw_path)
        if m:
            item = get_item(int(m.group(1)))
            if not item:
                self.send_json(404, {"error": "Item not found"})
            else:
                self.send_json(200, {"item": item})
            return

        # Snapshot JS (both paths serve live SQLite snapshot)
        if raw_path in ("/data/limited_items.js", "/js/limited_items.js"):
            ensure_seeded()
            snap = get_limited_snapshot()
            body = ("window.HEXIUM_LIMITED_ITEM_SNAPSHOT = " +
                    json.dumps(snap, ensure_ascii=False) + ";").encode("utf-8")
            self.send_bytes(200, body, "application/javascript; charset=utf-8")
            return

        # Snapshot JSON
        if raw_path == "/data/limited_items.json":
            ensure_seeded()
            self.send_json(200, get_limited_snapshot())
            return

        # Item page route /item/<id>/ — instant limited-only check, zero schema flash
        m_page = re.match(r"^/item/(\d+)/?$", raw_path)
        if m_page:
            iid = int(m_page.group(1))
            rows = db_rows("SELECT id, limited FROM items WHERE id = ?", (iid,))
            if rows and rows[0]["limited"] == 1:
                self.serve_file(ROOT / "item-page.html")
            else:
                self.send_bytes(404, (ROOT / "404.html").read_bytes(), "text/html; charset=utf-8")
            return

        # Local thumbnail serving (auto-download if missing)
        m_thumb = re.match(r"^/static/thumbs/(\d+)\.png$", raw_path)
        if m_thumb:
            tid = int(m_thumb.group(1))
            local = THUMB_DIR / f"{tid}.png"
            if local.exists() and local.stat().st_size > 500:
                self.serve_file(local)
                return
            try:
                fetch_thumb_batch([tid])
            except Exception:
                pass
            if local.exists() and local.stat().st_size > 500:
                self.serve_file(local)
                return
            self.send_error(404, "Thumbnail not found")
            return

        # Root redirect
        if raw_path in ("", "/"):
            index = ROOT / "index.html"
            if index.exists() and index.stat().st_size > 0:
                self.serve_file(index)
            else:
                self.send_response(302)
                self.send_header("Location", "/catalog/")
                self.end_headers()
            return

        # Static files
        clean = raw_path.lstrip("/")
        target = (ROOT / clean).resolve()
        if not str(target).startswith(str(ROOT.resolve())):
            self.send_error(403, "Forbidden")
            return
        if target.is_dir():
            target = target / "index.html"
        self.serve_file(target)

def main():
    con = db.init_db()
    count = con.execute("SELECT COUNT(*) FROM items").fetchone()[0]
    con.close()
    print(f"Rollomons server on http://{HOST}:{PORT} — DB items: {count}")
    if count == 0:
        print("[api] empty DB detected, auto-seeding from Chrono API in background...")
        threading.Thread(target=sync_from_api, daemon=True).start()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.serve_forever()


# ─── Universal robust snapshot formatting ─────────────────────────────────
def format_item(row):
    try:
        d = dict(row)
    except Exception:
        return {}
    iid = int(d.get("id") or d.get("item_id") or 0)
    restrictions = []
    raw_r = d.get("item_restrictions") or "[]"
    if isinstance(raw_r, list):
        restrictions = raw_r
    else:
        try:
            restrictions = json.loads(raw_r)
        except Exception:
            restrictions = []

    def clean(v):
        if v is None:
            return None
        try:
            n = float(v)
        except Exception:
            return None
        return n if 0 < n < 100_000_000 else None

    price = clean(d.get("price"))
    lowest = clean(d.get("lowest_price"))
    for_sale = bool(d.get("for_sale"))
    price_status = "Free" if price == 0 else None

    local = THUMB_DIR / f"{iid}.png"
    thumb = f"/static/thumbs/{iid}.png" if local.exists() and local.stat().st_size > 500 else (d.get("thumbnail_url") or f"/static/thumbs/{iid}.png")

    rap = d.get("rap")
    if rap is None:
        rap = d.get("recentAveragePrice")
    value = d.get("value")
    if value is None:
        value = "Not Assigned"
    stock = d.get("stock")
    if stock is None:
        stock = d.get("units_available")
    sales = d.get("sales")
    if sales is None:
        sales = d.get("item_sales") or 0

    return {
        "id": iid,
        "assetType": d.get("asset_type"),
        "name": d.get("name") or f"Asset #{iid}",
        "description": d.get("description") or "",
        "genres": ["All"],
        "creatorType": "User",
        "creatorTargetId": 1,
        "creatorName": d.get("creator_name") or "ROBLOX",
        "offsaleDeadline": None,
        "itemRestrictions": restrictions,
        "itemType": "Asset",
        "saleCount": int(sales or 0),
        "totalCopies": int(stock or sales or 0),
        "serialCount": int(stock or sales or 0),
        "favoriteCount": 0,
        "isForSale": for_sale,
        "isOnSale": for_sale,
        "price": price,
        "lowestPrice": lowest,
        "priceStatus": price_status,
        "unitsAvailableForConsumption": int(stock) if stock and int(stock) > 0 else None,
        "limited": bool(d.get("limited")),
        "createdAt": d.get("created_at"),
        "updatedAt": d.get("updated_at"),
        "thumbnailUrl": thumb,
        "rap": rap,
        "recentAveragePrice": rap,
        "rapAfterSale": rap,
        "value": value,
        "estimatedValue": value if isinstance(value, (int, float)) else None,
        "projected": d.get("projected") or 0,
        "hype": d.get("hype") or 0,
        "rare": d.get("rare") or 0,
        "stock": stock,
        "sales": int(sales or 0),
    }

def get_limited_snapshot():
    rows = db_rows(ITEM_QUERY + " WHERE i.limited = 1 ORDER BY COALESCE(s.rap, 0) DESC, i.id ASC")
    items = []
    for r in rows:
        try:
            it = format_item(r)
            if it and it.get("id"):
                items.append(it)
        except Exception:
            continue
    return {
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "apis": {
            "hexium_limited_items": {
                "source": "/api/catalog",
                "search_total": len(items),
                "total_fetched": len(items),
                "total_available": len(items),
                "items": items,
            }
        },
    }

if __name__ == "__main__":
    main()