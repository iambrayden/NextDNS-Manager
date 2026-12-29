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
        _conn.execute("PRAGMA foreign_keys=ON")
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
            CREATE TABLE IF NOT EXISTS groups (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                color INTEGER NOT NULL DEFAULT 1,
                subnets TEXT NOT NULL DEFAULT '[]',
                position INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS notes (
                profile TEXT NOT NULL,
                list TEXT NOT NULL,
                domain TEXT NOT NULL,
                note TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (profile, list, domain)
            );
            CREATE TABLE IF NOT EXISTS block_context (
                profile TEXT NOT NULL,
                domain TEXT NOT NULL,
                reasons TEXT NOT NULL,
                blocked_at TEXT,
                checked_at INTEGER NOT NULL,
                PRIMARY KEY (profile, domain)
            );
            CREATE TABLE IF NOT EXISTS group_members (
                kind TEXT NOT NULL,
                key TEXT NOT NULL,
                group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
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


def list_groups() -> list[dict]:
    with _lock:
        db = connect()
        groups = [dict(r) for r in db.execute("SELECT * FROM groups ORDER BY position, id").fetchall()]
        members = db.execute("SELECT kind, key, group_id FROM group_members").fetchall()
    for g in groups:
        g["subnets"] = json.loads(g["subnets"])
        g["members"] = [{"kind": m["kind"], "key": m["key"]} for m in members if m["group_id"] == g["id"]]
    return groups


def create_group(name: str, color: int, subnets: list[str]) -> int:
    with _lock:
        db = connect()
        pos = db.execute("SELECT COALESCE(MAX(position), 0) + 1 FROM groups").fetchone()[0]
        cur = db.execute(
            "INSERT INTO groups (name, color, subnets, position) VALUES (?, ?, ?, ?)",
            (name, color, json.dumps(subnets), pos),
        )
        db.commit()
    return cur.lastrowid


def update_group(group_id: int, fields: dict) -> bool:
    sets, values = [], []
    for key in ("name", "color", "position"):
        if key in fields:
            sets.append(f"{key} = ?")
            values.append(fields[key])
    if "subnets" in fields:
        sets.append("subnets = ?")
        values.append(json.dumps(fields["subnets"]))
    if not sets:
        return True
    with _lock:
        db = connect()
        cur = db.execute(f"UPDATE groups SET {', '.join(sets)} WHERE id = ?", (*values, group_id))
        db.commit()
    return cur.rowcount > 0


def delete_group(group_id: int) -> bool:
    with _lock:
        db = connect()
        db.execute("DELETE FROM group_members WHERE group_id = ?", (group_id,))
        cur = db.execute("DELETE FROM groups WHERE id = ?", (group_id,))
        db.commit()
    return cur.rowcount > 0


def set_member(kind: str, key: str, group_id: int | None) -> None:
    with _lock:
        db = connect()
        if group_id is None:
            db.execute("DELETE FROM group_members WHERE kind = ? AND key = ?", (kind, key))
        else:
            db.execute(
                "INSERT INTO group_members (kind, key, group_id) VALUES (?, ?, ?) "
                "ON CONFLICT(kind, key) DO UPDATE SET group_id = excluded.group_id",
                (kind, key, group_id),
            )
        db.commit()


NOTE_LISTS = ("denylist", "allowlist")


def list_notes(profile: str, list_name: str) -> dict[str, dict]:
    with _lock:
        rows = connect().execute(
            "SELECT domain, note, updated_at FROM notes WHERE profile = ? AND list = ?",
            (profile, list_name),
        ).fetchall()
    return {r["domain"]: {"note": r["note"], "updatedAt": r["updated_at"]} for r in rows}


def set_note(profile: str, list_name: str, domain: str, note: str) -> None:
    with _lock:
        db = connect()
        if note:
            db.execute(
                "INSERT INTO notes (profile, list, domain, note, updated_at) VALUES (?, ?, ?, ?, ?) "
                "ON CONFLICT(profile, list, domain) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at",
                (profile, list_name, domain, note, int(time.time())),
            )
        else:
            db.execute("DELETE FROM notes WHERE profile = ? AND list = ? AND domain = ?", (profile, list_name, domain))
        db.commit()


def list_block_context(profile: str) -> dict[str, dict]:
    with _lock:
        rows = connect().execute(
            "SELECT domain, reasons, blocked_at, checked_at FROM block_context WHERE profile = ?", (profile,)
        ).fetchall()
    return {
        r["domain"]: {"reasons": json.loads(r["reasons"]), "blockedAt": r["blocked_at"], "checkedAt": r["checked_at"]}
        for r in rows
    }


def set_block_context(profile: str, domain: str, reasons: list[str] | None, blocked_at: str | None) -> None:
    with _lock:
        db = connect()
        if reasons is None:
            db.execute("DELETE FROM block_context WHERE profile = ? AND domain = ?", (profile, domain))
        else:
            db.execute(
                "INSERT INTO block_context (profile, domain, reasons, blocked_at, checked_at) VALUES (?, ?, ?, ?, ?) "
                "ON CONFLICT(profile, domain) DO UPDATE SET reasons = excluded.reasons, "
                "blocked_at = excluded.blocked_at, checked_at = excluded.checked_at",
                (profile, domain, json.dumps(reasons), blocked_at, int(time.time())),
            )
        db.commit()
