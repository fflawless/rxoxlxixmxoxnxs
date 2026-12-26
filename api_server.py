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
from config import MAX_ID  # was: int(os.environ.get("ROLLOMONS_MAX_ID", "350"))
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
    try:
        _lp = None
        for _k in ("lowestPrice", "lowest_price", "bestPrice", "lowestResalePrice", "lowestSellerPrice"):
            _v = resale.get(_k)
            if _v is not None:
                try:
                    _f = float(_v)
                    if 0 < _f < 100_000_000:
                        _lp = _f
                        break
                except Exception:
                    pass
        if _lp is not None:
            con.execute("UPDATE items SET lowest_price = COALESCE(lowest_price, ?) WHERE id = ?", (_lp, item_id))
    except Exception:
        pass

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




PLAYER_THUMB_DIR = ROOT / "static" / "player_thumbs"
_player_cache = {}
_PLAYER_CACHE_TTL = 30.0
_player_locks = {}
_player_lock_guard = threading.Lock()

def _player_lock(uid):
    with _player_lock_guard:
        lk = _player_locks.get(uid)
        if lk is None:
            lk = threading.Lock()
            _player_locks[uid] = lk
        return lk

def fetch_user_details(user_id: int):
    payload = chrono_json(f"{BASE_URL}/apisite/users/v1/users/{user_id}")
    if isinstance(payload, dict) and payload.get("id"):
        return payload
    return None

def fetch_user_inventory(user_id: int):
    items = []
    cursor = ""
    for _ in range(50):
        url = f"{BASE_URL}/apisite/inventory/v1/users/{user_id}/assets/collectibles"
        if cursor:
            url += f"?cursor={cursor}"
        payload = chrono_json(url)
        if not isinstance(payload, dict):
            break
        data = payload.get("data") or []
        if not isinstance(data, list):
            break
        items.extend(data)
        cursor = payload.get("nextPageCursor") or ""
        if not cursor:
            break
    return items

def fetch_user_avatar_url(user_id: int):
    url = f"{BASE_URL}/apisite/thumbnails/v1/users/avatar?userIds={user_id}&size=420x420&format=Png&isCircular=false"
    payload = chrono_json(url)
    if isinstance(payload, dict):
        for entry in payload.get("data") or []:
            if isinstance(entry, dict) and entry.get("imageUrl"):
                return entry["imageUrl"]
    url2 = f"{BASE_URL}/apisite/thumbnails/v1/users/avatar-headshot?userIds={user_id}&size=420x420&format=Png&isCircular=false"
    payload2 = chrono_json(url2)
    if isinstance(payload2, dict):
        for entry in payload2.get("data") or []:
            if isinstance(entry, dict) and entry.get("imageUrl"):
                return entry["imageUrl"]
    return None

def download_player_thumb(user_id: int, img_url: str):
    if not img_url:
        return None
    PLAYER_THUMB_DIR.mkdir(parents=True, exist_ok=True)
    out = PLAYER_THUMB_DIR / f"{user_id}.png"
    if out.exists() and out.stat().st_size > 500:
        return f"/static/player_thumbs/{user_id}.png"
    headers = {"User-Agent": UA}
    ck = build_cookie()
    if ck:
        headers["Cookie"] = ck
    try:
        req = urllib.request.Request(img_url, headers=headers)
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            raw = r.read()
        if raw:
            out.write_bytes(raw)
            return f"/static/player_thumbs/{user_id}.png"
    except Exception:
        pass
    return None

def fetch_user_thumb(user_id: int):
    local = PLAYER_THUMB_DIR / f"{user_id}.png"
    if local.exists() and local.stat().st_size > 500:
        return f"/static/player_thumbs/{user_id}.png"
    img_url = fetch_user_avatar_url(user_id)
    if img_url:
        lp = download_player_thumb(user_id, img_url)
        if lp:
            return lp
    if COOKIE_HEADER:
        try:
            url = f"{BASE_URL}/apisite/thumbnails/v1/batch"
            body = [{"requestId": "0", "targetId": user_id, "type": "User", "size": "420x420", "format": "Png"}]
            payload = chrono_json(url, method="POST", body=body, auth=True)
            if isinstance(payload, dict):
                for entry in payload.get("data") or []:
                    if isinstance(entry, dict) and entry.get("imageUrl"):
                        lp = download_player_thumb(user_id, entry["imageUrl"])
                        if lp:
                            return lp
        except Exception:
            pass
    return None

def get_player(user_id: int):
    now = time.time()
    cached = _player_cache.get(user_id)
    if cached and now - cached[0] < _PLAYER_CACHE_TTL:
        return cached[1]
    with _player_lock(user_id):
        cached = _player_cache.get(user_id)
        if cached and now - cached[0] < _PLAYER_CACHE_TTL:
            return cached[1]

        details = None
        inv_raw = []
        with ThreadPoolExecutor(max_workers=2) as ex:
            fut_d = ex.submit(fetch_user_details, user_id)
            fut_i = ex.submit(fetch_user_inventory, user_id)
            try:
                details = fut_d.result(timeout=20)
            except Exception:
                details = None
            try:
                inv_raw = fut_i.result(timeout=20)
            except Exception:
                inv_raw = []
        if not details:
            return None

        grouped = {}
        for it in inv_raw:
            if not isinstance(it, dict):
                continue
            aid = it.get("assetId")
            if not aid:
                continue
            try:
                aid = int(aid)
            except Exception:
                continue
            if aid not in grouped:
                grouped[aid] = {
                    "assetId": aid,
                    "name": it.get("name") or f"Asset #{aid}",
                    "serialNumber": it.get("serialNumber"),
                    "assetTypeId": it.get("assetTypeId"),
                    "isLimited": bool(it.get("isLimited")),
                    "isLimitedUnique": bool(it.get("isLimitedUnique")),
                    "quantity": 0,
                    "recentAveragePrice": it.get("recentAveragePrice") or 0,
                }
            grouped[aid]["quantity"] += 1
            if grouped[aid]["serialNumber"] is None and it.get("serialNumber") is not None:
                grouped[aid]["serialNumber"] = it.get("serialNumber")

        rows = {}
        if grouped:
            placeholders = ",".join("?" for _ in grouped)
            for r in db_rows(
                f"SELECT i.id, i.name, i.lowest_price, i.thumbnail_url, s.rap, s.value, s.stock, i.item_restrictions "
                f"FROM items i LEFT JOIN item_stats s ON s.item_id=i.id WHERE i.id IN ({placeholders})",
                tuple(grouped.keys()),
            ):
                rows[int(r["id"])] = r

        inv_out = []
        total_value = 0.0
        total_rap = 0.0
        collectibles = 0
        missing_thumb_ids = []

        for aid, g in grouped.items():
            row = rows.get(aid)
            rap = None
            value = None
            thumb = f"/static/thumbs/{aid}.png"
            if row:
                rap = row["rap"]
                value = row["value"]
            if rap is None or rap == 0:
                rap = g.get("recentAveragePrice") or 0
            if value is None:
                value = "Not Assigned"
            try:
                rv = float(rap) if rap not in (None, "") else 0.0
            except Exception:
                rv = 0.0
            if not (THUMB_DIR / f"{aid}.png").exists():
                if not (row and row["thumbnail_url"]):
                    missing_thumb_ids.append(aid)
            try:
                qty = int(g["quantity"] or 1)
            except Exception:
                qty = 1
            if g["isLimited"]:
                collectibles += 1
            total_rap += rv * qty
            if isinstance(value, (int, float)):
                total_value += float(value) * qty
            inv_out.append({
                "assetId": aid,
                "name": g["name"],
                "serialNumber": g["serialNumber"],
                "assetTypeId": g["assetTypeId"],
                "isLimited": g["isLimited"],
                "isLimitedUnique": g["isLimitedUnique"],
                "quantity": qty,
                "rap": rv,
                "value": value,
                "thumbnailUrl": thumb,
            })

        inv_out.sort(key=lambda x: (x["rap"] if isinstance(x["rap"], (int, float)) else 0), reverse=True)

        if missing_thumb_ids:
            def _bg_thumbs(ids=list(missing_thumb_ids)):
                try:
                    fetch_thumb_batch(ids)
                except Exception:
                    pass
            threading.Thread(target=_bg_thumbs, daemon=True).start()

        avatar_url = fetch_user_thumb(user_id)

        con = db.init_db()
        try:
            con.execute("CREATE TABLE IF NOT EXISTS player_snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, player_id INTEGER NOT NULL, total_value REAL, total_rap REAL, collectibles INTEGER, captured_at INTEGER NOT NULL)")
            con.execute("CREATE INDEX IF NOT EXISTS idx_player_snapshots_player ON player_snapshots(player_id, captured_at)")
            last = con.execute("SELECT captured_at FROM player_snapshots WHERE player_id = ? ORDER BY captured_at DESC LIMIT 1", (user_id,)).fetchone()
            if not last or now - (last[0] or 0) >= 60:
                con.execute("INSERT INTO player_snapshots(player_id, total_value, total_rap, collectibles, captured_at) VALUES (?,?,?,?,?)",
                            (user_id, total_value, total_rap, collectibles, int(now)))
                con.commit()
            hist_rows = con.execute("SELECT total_value, total_rap, collectibles, captured_at FROM player_snapshots WHERE player_id = ? ORDER BY captured_at ASC", (user_id,)).fetchall()
        finally:
            con.close()
        history = [{"timestamp": int(r["captured_at"]) * 1000, "value": r["total_value"] or 0, "rap": r["total_rap"] or 0, "count": r["collectibles"] or 0} for r in hist_rows]

        user_rap = details.get("inventoryRap")
        if user_rap is None:
            user_rap = total_rap

        result = {
            "player": {
                "id": int(details.get("id") or user_id),
                "name": details.get("name") or f"User {user_id}",
                "displayName": details.get("displayName") or details.get("name") or f"User {user_id}",
                "created": details.get("created"),
                "description": details.get("description"),
                "isBanned": bool(details.get("isBanned")),
                "hasVerifiedBadge": bool(details.get("hasVerifiedBadge")),
                "hasStaffBadge": bool(details.get("hasStaffBadge")),
                "hasStarCreatorBadge": bool(details.get("hasStarCreatorBadge")),
                "isStaff": bool(details.get("isStaff")),
                "supporterTier": details.get("supporterTier"),
                "inventoryRap": user_rap,
                "totalRap": total_rap,
                "totalValue": total_value,
                "collectibles": collectibles,
                "avatarUrl": avatar_url,
            },
            "inventory": inv_out,
            "history": history,
        }
        _player_cache[user_id] = (now, result)
        return result


class Handler(BaseHTTPRequestHandler):

    def send_not_found(self):
        f = ROOT / "404.html"
        if f.exists() and f.is_file():
            self.send_bytes(404, f.read_bytes(), "text/html; charset=utf-8")
        else:
            self.send_bytes(404, b"<h1>404 Not Found</h1>", "text/html; charset=utf-8")

    def send_error(self, code, message=None, explain=None):
        if code == 404:
            self.send_not_found()
            return
        super().send_error(code, message, explain)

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
            self.send_not_found()
            return
        self.send_bytes(200, path.read_bytes(), self.guess_type(path))

    def do_GET(self):
        raw_path = unquote(urlparse(self.path).path)

        m_player_api = re.match(r"^/api/player/(\d+)/?$", raw_path)
        if m_player_api:
            player = get_player(int(m_player_api.group(1)))
            if not player:
                self.send_json(404, {"error": "Player not found"})
            else:
                self.send_json(200, player)
            return

        if re.match(r"^/player/\d+/?$", raw_path):
            self.serve_file(ROOT / "player-page.html")
            return

        m_pthumb = re.match(r"^/static/player_thumbs/(\d+)\.png$", raw_path)
        if m_pthumb:
            pid = int(m_pthumb.group(1))
            local = PLAYER_THUMB_DIR / f"{pid}.png"
            if not (local.exists() and local.stat().st_size > 500):
                try:
                    fetch_user_thumb(pid)
                except Exception:
                    pass
            if local.exists() and local.stat().st_size > 500:
                self.serve_file(local)
            else:
                self.send_error(404, "Player thumbnail not found")
            return


        # Trigger sync manually
        
        m_players_search = re.match(r"^/api/players/search/?$", raw_path)
        if m_players_search:
            q = parse_qs(urlparse(self.path).query).get("q", [""])[0].strip()
            players = []
            if q:
                if q.isdigit():
                    uid = int(q)
                    p = get_player(uid)
                    if p and p.get("player"):
                        players.append(p["player"])
                else:
                    # try ChronoRev user search endpoint
                    for ep in (
                        f"{BASE_URL}/apisite/users/v1/users/search?keyword={urllib.parse.quote(q)}&limit=10",
                        f"{BASE_URL}/apisite/users/v1/users/search?username={urllib.parse.quote(q)}&limit=10",
                    ):
                        payload = chrono_json(ep)
                        if isinstance(payload, dict):
                            for u in (payload.get("data") or payload.get("users") or []):
                                if isinstance(u, dict) and u.get("id"):
                                    players.append({
                                        "id": u.get("id"),
                                        "name": u.get("name") or u.get("username") or "",
                                        "displayName": u.get("displayName") or u.get("name") or "",
                                        "avatarUrl": f"/static/player_thumbs/{u.get('id')}.png",
                                    })
                            if players:
                                break
            self.send_json(200, {"players": players[:20]})
            return

        m_players_featured = re.match(r"^/api/players/featured/?$", raw_path)
        if m_players_featured:
            rows = db_rows(
                "SELECT player_id, total_value, total_rap, collectibles, captured_at "
                "FROM player_snapshots ps "
                "WHERE captured_at = (SELECT MAX(captured_at) FROM player_snapshots WHERE player_id = ps.player_id) "
                "ORDER BY total_value DESC LIMIT 12"
            )
            players = []
            for r in rows:
                uid = int(r["player_id"])
                players.append({
                    "id": uid,
                    "name": f"Player {uid}",
                    "displayName": f"Player {uid}",
                    "totalValue": r["total_value"],
                    "inventoryRap": r["total_rap"],
                    "collectibles": r["collectibles"],
                    "avatarUrl": f"/static/player_thumbs/{uid}.png",
                })
            self.send_json(200, {"players": players})
            return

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



def refresh_all_limited_once() -> int:
    rows = db_rows("SELECT id FROM items WHERE limited = 1")
    count = 0
    for r in rows:
        iid = int(r["id"])
        live = fetch_item_details(iid)
        if not live or not live.get("limited"):
            continue
        con = db.init_db()
        try:
            db.upsert_item(con, live)
            resale = fetch_resale(iid)
            if resale:
                save_resale_stats(con, live, resale)
            con.commit()
            count += 1
        finally:
            con.close()
    return count


def _live_refresh_loop() -> None:
    while True:
        try:
            refresh_all_limited_once()
        except Exception:
            pass
        time.sleep(20)

def main():
    con = db.init_db()
    count = con.execute("SELECT COUNT(*) FROM items").fetchone()[0]
    con.close()
    print(f"Rollomons server on http://{HOST}:{PORT} — DB items: {count}")
    if count == 0:
        print("[api] empty DB detected, auto-seeding from Chrono API in background...")
        threading.Thread(target=sync_from_api, daemon=True).start()
    threading.Thread(target=_live_refresh_loop, daemon=True).start()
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