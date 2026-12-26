#!/usr/bin/env python3
# language: Python 3.11, file: db.py, target: Linux/Windows
"""Rollomons SQLite schema initializer and shared DB helpers."""
from __future__ import annotations
import os
import sqlite3
import json
import time
from typing import Any

DB_PATH = os.environ.get("ROLLOMONS_DB", "rollomons.db")

SCHEMA = """
CREATE TABLE IF NOT EXISTS items (
    id                INTEGER PRIMARY KEY,
    asset_id          INTEGER,
    product_id        INTEGER,
    name              TEXT,
    description       TEXT,
    asset_type        INTEGER,
    creator_name      TEXT,
    limited           INTEGER DEFAULT 0,
    item_restrictions TEXT DEFAULT '[]',
    price             REAL,
    lowest_price      REAL,
    for_sale          INTEGER DEFAULT 0,
    sales             INTEGER DEFAULT 0,
    thumbnail_url     TEXT,
    created_at        TEXT,
    updated_at        TEXT
);

CREATE TABLE IF NOT EXISTS resale_snapshots (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id      INTEGER NOT NULL,
    rap          REAL,
    lowest_price REAL,
    sales        INTEGER,
    stock        INTEGER,
    captured_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS price_points (
    item_id INTEGER NOT NULL,
    date    TEXT NOT NULL,
    value   REAL NOT NULL,
    PRIMARY KEY (item_id, date)
);

CREATE TABLE IF NOT EXISTS volume_points (
    item_id INTEGER NOT NULL,
    date    TEXT NOT NULL,
    value   REAL NOT NULL,
    PRIMARY KEY (item_id, date)
);

CREATE TABLE IF NOT EXISTS item_stats (
    item_id      INTEGER PRIMARY KEY,
    rap          REAL,
    value        REAL,
    projected    REAL,
    hype         REAL,
    rare         INTEGER DEFAULT 0,
    stock        INTEGER DEFAULT 0,
    volume_24h   REAL DEFAULT 0,
    sales        INTEGER DEFAULT 0,
    updated_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_items_limited     ON items(limited);
CREATE INDEX IF NOT EXISTS idx_stats_updated     ON item_stats(updated_at);
CREATE INDEX IF NOT EXISTS idx_snapshots_item_ts ON resale_snapshots(item_id, captured_at);

CREATE TABLE IF NOT EXISTS player_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id INTEGER NOT NULL,
    total_value REAL,
    total_rap REAL,
    collectibles INTEGER,
    captured_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_player_snapshots_player ON player_snapshots(player_id, captured_at);
"""

def connect(path: str = DB_PATH) -> sqlite3.Connection:
    con = sqlite3.connect(path, timeout=30)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA synchronous=NORMAL")
    return con

def init_db(path: str = DB_PATH) -> sqlite3.Connection:
    con = connect(path)
    con.executescript(SCHEMA)
    con.commit()
    return con

def upsert_item(con: sqlite3.Connection, item: dict[str, Any]) -> None:
    con.execute(
        """
        INSERT INTO items (
            id, asset_id, product_id, name, description, asset_type,
            creator_name, limited, item_restrictions, price, lowest_price,
            for_sale, sales, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET
            asset_id=excluded.asset_id,
            product_id=excluded.product_id,
            name=excluded.name,
            description=excluded.description,
            asset_type=excluded.asset_type,
            creator_name=excluded.creator_name,
            limited=excluded.limited,
            item_restrictions=excluded.item_restrictions,
            price=COALESCE(excluded.price, items.price),
            lowest_price=COALESCE(excluded.lowest_price, items.lowest_price),
            for_sale=excluded.for_sale,
            sales=excluded.sales,
            created_at=COALESCE(excluded.created_at, items.created_at),
            updated_at=excluded.updated_at
        """,
        (
            int(item["id"]),
            item.get("asset_id"),
            item.get("product_id"),
            item.get("name"),
            item.get("description"),
            item.get("asset_type"),
            item.get("creator_name"),
            1 if item.get("limited") else 0,
            json.dumps(item.get("item_restrictions") or []),
            item.get("price"),
            item.get("lowest_price"),
            1 if item.get("for_sale") else 0,
            int(item.get("sales") or 0),
            item.get("created_at"),
            item.get("updated_at"),
        ),
    )

def set_thumbnail(con: sqlite3.Connection, item_id: int, url: str) -> None:
    con.execute("UPDATE items SET thumbnail_url=? WHERE id=?", (url, item_id))

def upsert_price_point(con: sqlite3.Connection, item_id: int, date: str, value: float) -> None:
    con.execute(
        "INSERT OR REPLACE INTO price_points(item_id, date, value) VALUES (?,?,?)",
        (item_id, date, float(value)),
    )

def upsert_volume_point(con: sqlite3.Connection, item_id: int, date: str, value: float) -> None:
    con.execute(
        "INSERT OR REPLACE INTO volume_points(item_id, date, value) VALUES (?,?,?)",
        (item_id, date, float(value)),
    )

def insert_snapshot(
    con: sqlite3.Connection,
    item_id: int,
    rap: float | None,
    lowest_price: float | None,
    sales: int,
    stock: int,
) -> None:
    con.execute(
        """INSERT INTO resale_snapshots(item_id, rap, lowest_price, sales, stock, captured_at)
           VALUES (?,?,?,?,?,?)""",
        (item_id, rap, lowest_price, sales, stock, int(time.time())),
    )

def upsert_stats(con: sqlite3.Connection, item_id: int, stats: dict[str, Any]) -> None:
    con.execute(
        """
        INSERT INTO item_stats (
            item_id, rap, value, projected, hype, rare, stock, volume_24h, sales, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(item_id) DO UPDATE SET
            rap=excluded.rap,
            value=excluded.value,
            projected=excluded.projected,
            hype=excluded.hype,
            rare=excluded.rare,
            stock=excluded.stock,
            volume_24h=excluded.volume_24h,
            sales=excluded.sales,
            updated_at=excluded.updated_at
        """,
        (
            item_id,
            stats.get("rap"),
            stats.get("value"),
            stats.get("projected"),
            stats.get("hype"),
            int(stats.get("rare") or 0),
            int(stats.get("stock") or 0),
            float(stats.get("volume_24h") or 0.0),
            int(stats.get("sales") or 0),
            int(time.time()),
        ),
    )

if __name__ == "__main__":
    con = init_db()
    con.close()
    print(f"initialized {DB_PATH}")