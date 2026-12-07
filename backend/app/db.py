import json
import sqlite3
import threading
import time
from typing import Any

from . import config

_lock = threading.Lock()
_conn: sqlite3.Connection | None = None

ALIAS_KINDS = ("device", "ip")


def connect() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        _conn = sqlite3.connect(config.DATA_DIR / "manager.db", check_same_thread=False)
        _conn.row_factory = sqlite3.Row
        _conn.executescript(
            """
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS aliases (
                kind TEXT NOT NULL,
                key TEXT NOT NULL,
                name TEXT NOT NULL,
                source TEXT NOT NULL DEFAULT 'manual',
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (kind, key)
            );
            """
        )
    return _conn


def get_setting(key: str, default: Any = None) -> Any:
    with _lock:
        row = connect().execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return json.loads(row["value"]) if row else default


def set_setting(key: str, value: Any) -> None:
    with _lock:
        db = connect()
        db.execute(
            "INSERT INTO settings (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, json.dumps(value)),
        )
        db.commit()


def delete_setting(key: str) -> None:
    with _lock:
        db = connect()
        db.execute("DELETE FROM settings WHERE key = ?", (key,))
        db.commit()


def list_aliases() -> list[dict]:
    with _lock:
        rows = connect().execute(
            "SELECT kind, key, name, source, updated_at FROM aliases ORDER BY name COLLATE NOCASE"
        ).fetchall()
    return [dict(r) for r in rows]


def upsert_aliases(items: list[dict], overwrite_manual: bool = True) -> int:
    now = int(time.time())
    changed = 0
    with _lock:
        db = connect()
        for item in items:
            kind, key, name = item["kind"], item["key"].strip(), item["name"].strip()
            source = item.get("source", "manual")
            if kind not in ALIAS_KINDS or not key or not name:
                continue
            if not overwrite_manual:
                existing = db.execute(
                    "SELECT source FROM aliases WHERE kind = ? AND key = ?", (kind, key)
                ).fetchone()
                if existing and existing["source"] == "manual":
                    continue
            cur = db.execute(
                "INSERT INTO aliases (kind, key, name, source, updated_at) VALUES (?, ?, ?, ?, ?) "
                "ON CONFLICT(kind, key) DO UPDATE SET name = excluded.name, source = excluded.source, "
                "updated_at = excluded.updated_at "
                "WHERE aliases.name != excluded.name OR aliases.source != excluded.source",
                (kind, key, name, source, now),
            )
            changed += cur.rowcount
        db.commit()
    return changed


def delete_alias(kind: str, key: str) -> bool:
    with _lock:
        db = connect()
        cur = db.execute("DELETE FROM aliases WHERE kind = ? AND key = ?", (kind, key))
        db.commit()
    return cur.rowcount > 0
