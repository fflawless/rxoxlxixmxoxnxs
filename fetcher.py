#!/usr/bin/env python3
# language: Python 3.11, file: fetcher.py, target: Linux/Windows
"""Rollomons 24/7 fetcher for chronorev.com."""
from __future__ import annotations
import os
import sys
import time
import json
import re
import signal
import logging
import urllib.request
import urllib.error
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any

import db

BASE_URL       = "https://www.chronorev.com"
UA             = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:154.0) Gecko/20100101 Firefox/154.0"
TIMEOUT        = 15
from config import MAX_ID  # was: int(os.environ.get("ROLLOMONS_MAX_ID", "1000"))
PASS_DELAY     = int(os.environ.get("ROLLOMONS_PASS_DELAY", "1800"))
THUMB_BATCH    = 10
PRICE_SENTINEL = 100_000_000.0
THUMB_DIR      = Path("static/thumbs")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger("fetcher")

def load_cookie_file() -> None:
    for fname in ("cookies.env", "cookies", ".env"):
        p = Path(fname)
        if not p.exists():
            continue
        text = p.read_text(encoding="utf-8-sig").strip()
        if not text:
            continue
        matched = False
        for raw in text.splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k, v = k.strip(), v.strip().strip('"').strip("'")
            if k == "CHRONO_COOKIE" and "CHRONO_COOKIE" not in os.environ:
                os.environ["CHRONO_COOKIE"] = v
                matched = True
            elif k == "CHRONO_CSRF" and "CHRONO_CSRF" not in os.environ:
                os.environ["CHRONO_CSRF"] = v
                matched = True
        if not matched and "CHRONO_COOKIE" not in os.environ and "RBXLocale" in text:
            os.environ["CHRONO_COOKIE"] = text.splitlines()[0].strip()

load_cookie_file()

COOKIE_HEADER = os.environ.get("CHRONO_COOKIE", "").strip()
CSRF_TOKEN    = os.environ.get("CHRONO_CSRF", "").strip()
if not CSRF_TOKEN and COOKIE_HEADER:
    m = re.search(r"rbxcsrf4=([^;\s]+)", COOKIE_HEADER)
    if m:
        CSRF_TOKEN = m.group(1)

_shutdown = False

def _handle_sig(signum, frame):
    global _shutdown
    _shutdown = True
    log.info("signal %d — exiting now", signum)
    sys.exit(0)

class HttpResult:
    def __init__(self, status: int, body: bytes, headers: dict[str, str]):
        self.status = status
        self.body = body
        self.headers = headers

    def json(self) -> Any | None:
        try:
            return json.loads(self.body.decode("utf-8", errors="replace"))
        except Exception:
            return None

    def text(self, limit: int = 500) -> str:
        return self.body[:limit].decode("utf-8", errors="replace")

def capture_csrf(res: HttpResult) -> None:
    global CSRF_TOKEN
    tok = res.headers.get("x-csrf-token", "").strip()
    if not tok:
        sc = res.headers.get("set-cookie", "")
        m = re.search(r"rbxcsrf4=([^;\s]+)", sc)
        if m:
            tok = m.group(1)
    if tok and tok != CSRF_TOKEN:
        CSRF_TOKEN = tok

def build_cookie_header() -> str:
    cookie = COOKIE_HEADER
    if CSRF_TOKEN:
        if "rbxcsrf4=" in cookie:
            cookie = re.sub(r"rbxcsrf4=[^;\s]+", f"rbxcsrf4={CSRF_TOKEN}", cookie)
        else:
            cookie = f"{cookie}; rbxcsrf4={CSRF_TOKEN}" if cookie else f"rbxcsrf4={CSRF_TOKEN}"
    return cookie

def http_request(
    url: str,
    method: str = "GET",
    json_body: Any = None,
    use_auth: bool = False,
    retries: int = 3,
) -> HttpResult | None:
    data = json.dumps(json_body).encode("utf-8") if json_body is not None else None
    headers = {
        "User-Agent": UA,
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "en-US,en;q=0.9",
    }
    if data is not None:
        headers["Content-Type"] = "application/json"
    if use_auth:
        cookie = build_cookie_header()
        if cookie:
            headers["Cookie"] = cookie
        if CSRF_TOKEN:
            headers["x-csrf-token"] = CSRF_TOKEN
        headers["Origin"] = BASE_URL
        headers["Referer"] = f"{BASE_URL}/catalog"

    for attempt in range(retries):
        if _shutdown:
            return None
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                hdrs = {k.lower(): v for k, v in resp.headers.items()}
                res = HttpResult(resp.status, resp.read(), hdrs)
                capture_csrf(res)
                return res
        except urllib.error.HTTPError as e:
            hdrs = {k.lower(): v for k, v in e.headers.items()}
            body = e.read()
            res = HttpResult(e.code, body, hdrs)
            capture_csrf(res)
            if e.code in (400, 404):
                return res
            if e.code == 429:
                time.sleep(float(hdrs.get("retry-after", "3")))
                continue
            if e.code in (401, 403):
                return res
            log.warning("HTTP %d on %s (attempt %d)", e.code, url, attempt + 1)
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            log.warning("net err %s on %s (attempt %d)", e, url, attempt + 1)
        time.sleep(0.6 * (attempt + 1))
    return None

def prime_csrf() -> None:
    res = http_request(f"{BASE_URL}/apisite/catalog/v1/catalog/items/252/details")
    if res and res.status == 200:
        capture_csrf(res)

def clean_price(val: Any) -> float | None:
    if val is None:
        return None
    try:
        f = float(val)
    except (TypeError, ValueError):
        return None
    if f <= 0 or f >= PRICE_SENTINEL:
        return None
    return f

def parse_iso(dt_str: str) -> datetime | None:
    if not dt_str:
        return None
    try:
        return datetime.fromisoformat(dt_str.replace("Z", "+00:00"))
    except ValueError:
        return None

def parse_item_obj(item: dict[str, Any]) -> dict[str, Any] | None:
    if not item.get("id"):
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
    url = f"{BASE_URL}/apisite/catalog/v1/catalog/items/{item_id}/details"
    res = http_request(url)
    if not res or res.status != 200:
        return None
    payload = res.json()
    if not isinstance(payload, dict):
        return None
    item = payload.get("item") if isinstance(payload.get("item"), dict) else payload
    if not isinstance(item, dict):
        return None
    parsed = parse_item_obj(item)
    if parsed:
        parsed["id"] = int(parsed["id"] or item_id)
    return parsed

def load_items_from_db(con) -> dict[int, dict[str, Any]]:
    rows = con.execute("SELECT * FROM items").fetchall()
    out: dict[int, dict[str, Any]] = {}
    for r in rows:
        try:
            restr = json.loads(r["item_restrictions"] or "[]")
        except Exception:
            restr = []
        out[int(r["id"])] = {
            "id": int(r["id"]),
            "asset_id": r["asset_id"],
            "product_id": r["product_id"],
            "name": r["name"],
            "description": r["description"],
            "asset_type": r["asset_type"],
            "creator_name": r["creator_name"],
            "limited": bool(r["limited"]),
            "item_restrictions": restr,
            "price": r["price"],
            "lowest_price": r["lowest_price"],
            "for_sale": bool(r["for_sale"]),
            "sales": int(r["sales"] or 0),
            "thumbnail_url": r["thumbnail_url"],
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }
    return out

def sweep_items(con) -> dict[int, dict[str, Any]]:
    prime_csrf()
    items = load_items_from_db(con)
    misses = 0
    for iid in range(1, MAX_ID + 1):
        if _shutdown:
            break
        item = fetch_item_details(iid)
        if not item:
            misses += 1
            if misses >= 200:
                log.info("stopping sequential sweep at id=%d (%d misses)", iid, misses)
                break
            continue
        misses = 0
        db.upsert_item(con, item)
        items[item["id"]] = item
        time.sleep(0.02)
    con.commit()
    log.info("item sweep complete: %d total items in memory/db", len(items))
    return items

def fetch_resale(item_id: int) -> dict[str, Any] | None:
    res = http_request(f"{BASE_URL}/apisite/economy/v1/assets/{item_id}/resale-data")
    if not res or res.status != 200:
        return None
    payload = res.json()
    if not isinstance(payload, dict):
        return None
    return payload.get("data") if isinstance(payload.get("data"), dict) else payload

def compute_stats(con, item: dict[str, Any], resale: dict[str, Any]) -> dict[str, Any]:
    item_id = int(item["id"])
    now = datetime.now(timezone.utc)
    price_raw = resale.get("priceDataPoints") or []
    vol_raw   = resale.get("volumeDataPoints") or []

    pts = []
    for p in price_raw:
        d = parse_iso(p.get("date", ""))
        try:
            v = float(p.get("value"))
        except (TypeError, ValueError):
            continue
        if d and v > 0:
            pts.append((d, v))
            db.upsert_price_point(con, item_id, p["date"], v)

    vpts = []
    for p in vol_raw:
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
    return stats

def refresh_resale_stats(con, items: dict[int, dict[str, Any]]) -> int:
    count = 0
    limited_items = [it for it in items.values() if it.get("limited")]
    for item in limited_items:
        if _shutdown:
            break
        iid = int(item["id"])
        resale = fetch_resale(iid)
        if not resale:
            continue
        compute_stats(con, item, resale)
        count += 1
        if count % 10 == 0:
            con.commit()
            log.info("resale progress: %d/%d limiteds", count, len(limited_items))
        time.sleep(0.05)
    con.commit()
    log.info("resale pass complete: %d items updated", count)
    return count

THUMB_MODE = "list"
THUMB_FORMAT: Any = "Png"

def download_bytes(url: str) -> bytes | None:
    if "placeholder" in url:
        return None
    headers = {"User-Agent": UA}
    cookie = build_cookie_header()
    if cookie:
        headers["Cookie"] = cookie
    req = urllib.request.Request(url, headers=headers, method="GET")
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(0.5)
        except Exception:
            time.sleep(0.5)
    return None

def make_thumb_payload(batch: list[int], mode: str, fmt: Any) -> Any:
    arr = []
    for idx, tid in enumerate(batch):
        entry: dict[str, Any] = {
            "requestId": str(idx),
            "targetId": tid,
            "type": "Asset",
            "size": "150x150",
        }
        if fmt is not None:
            entry["format"] = fmt
        arr.append(entry)
    return arr if mode == "list" else {"items": arr}

def fetch_thumbnails(con, items: dict[int, dict[str, Any]]) -> int:
    if not COOKIE_HEADER:
        log.info("no CHRONO_COOKIE found in cookies.env — skipping thumbnails")
        return 0

    prime_csrf()
    THUMB_DIR.mkdir(parents=True, exist_ok=True)
    valid_ids = set(items.keys())

    need = []
    for tid in sorted(valid_ids):
        local_file = THUMB_DIR / f"{tid}.png"
        url = items[tid].get("thumbnail_url")
        if not local_file.exists() or not url:
            need.append(tid)

    log.info("thumbnails needed: %d/%d", len(need), len(valid_ids))
    if not need:
        return 0

    saved = 0
    endpoint = f"{BASE_URL}/apisite/thumbnails/v1/batch"

    for i in range(0, len(need), THUMB_BATCH):
        if _shutdown:
            break
        batch = need[i : i + THUMB_BATCH]
        body = make_thumb_payload(batch, THUMB_MODE, THUMB_FORMAT)
        res = http_request(endpoint, method="POST", json_body=body, use_auth=True)

        if res and res.status == 403:
            prime_csrf()
            res = http_request(endpoint, method="POST", json_body=body, use_auth=True)

        if not res or res.status != 200:
            preview = res.text(300) if res else ""
            log.warning("thumbnail batch %d..%d failed (status=%s body=%s)",
                        batch[0], batch[-1], res.status if res else None, preview)
            continue

        payload = res.json() or {}
        data_list = payload.get("data") if isinstance(payload, dict) else payload
        if not isinstance(data_list, list):
            continue

        for entry in data_list:
            if not isinstance(entry, dict):
                continue
            tid = entry.get("targetId")
            img_url = entry.get("imageUrl")
            if tid not in valid_ids or not img_url:
                continue
            if "placeholder" in img_url:
                continue
            raw = download_bytes(img_url)
            if not raw:
                continue
            out_path = THUMB_DIR / f"{tid}.png"
            out_path.write_bytes(raw)
            db.set_thumbnail(con, int(tid), f"/static/thumbs/{tid}.png")
            saved += 1
            time.sleep(0.02)

    con.commit()
    log.info("thumbnail pass complete: %d saved", saved)
    return saved

def run_pass(con, with_thumbs: bool = True) -> None:
    log.info("pass start")
    items = sweep_items(con)
    refresh_resale_stats(con, items)
    if with_thumbs:
        fetch_thumbnails(con, items)
    log.info("pass complete")

def main() -> None:
    once = "--once" in sys.argv
    no_thumbs = "--no-thumbs" in sys.argv
    signal.signal(signal.SIGINT, _handle_sig)
    signal.signal(signal.SIGTERM, _handle_sig)

    con = db.init_db()
    prime_csrf()
    log.info("fetcher online — db=%s once=%s thumbs=%s cookie=%s csrf=%s",
             db.DB_PATH, once, not no_thumbs, bool(COOKIE_HEADER), bool(CSRF_TOKEN))

    while not _shutdown:
        t0 = time.monotonic()
        try:
            run_pass(con, with_thumbs=not no_thumbs)
        except Exception as e:
            log.exception("pass failed: %s", e)
        if once or _shutdown:
            break
        sleep_for = max(60, PASS_DELAY - (time.monotonic() - t0))
        log.info("sleeping %ds", int(sleep_for))
        end = time.monotonic() + sleep_for
        while time.monotonic() < end and not _shutdown:
            time.sleep(1)

    con.close()
    log.info("fetcher stopped")

if __name__ == "__main__":
    main()