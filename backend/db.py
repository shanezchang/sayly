"""Async SQLite-backed task store.

Tasks have lifecycle: pending → running → done | error. Each task accumulates
output items (variants for compose, expressions for sayly etc.) into a JSON
array column as the background task streams them.
"""
import json
import time
import uuid
from pathlib import Path
from typing import Any

import aiosqlite

DB_PATH = Path(__file__).parent / "sayly.db"


# ─── Schema setup ────────────────────────────────────────────────────


SCHEMA = """
CREATE TABLE IF NOT EXISTS tasks (
    id          TEXT PRIMARY KEY,
    type        TEXT NOT NULL,
    input       TEXT NOT NULL,
    output      TEXT NOT NULL DEFAULT '[]',
    status      TEXT NOT NULL CHECK(status IN ('pending','running','done','error')),
    error       TEXT,
    created_at  REAL NOT NULL,
    updated_at  REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_type_created
    ON tasks(type, created_at DESC);
"""


async def init_db() -> None:
    async with aiosqlite.connect(DB_PATH) as db:
        await db.executescript(SCHEMA)
        # Mark orphaned tasks as errored — running tasks can't survive a server
        # restart since they live in-process.
        await db.execute(
            "UPDATE tasks "
            "SET status = 'error', error = 'orphaned by server restart', updated_at = ? "
            "WHERE status IN ('pending', 'running')",
            (time.time(),),
        )
        await db.commit()


# ─── CRUD ────────────────────────────────────────────────────────────


async def create_task(task_type: str, input_data: dict) -> str:
    task_id = str(uuid.uuid4())
    now = time.time()
    async with aiosqlite.connect(DB_PATH) as conn:
        await conn.execute(
            "INSERT INTO tasks (id, type, input, status, created_at, updated_at) "
            "VALUES (?, ?, ?, 'pending', ?, ?)",
            (task_id, task_type, json.dumps(input_data, ensure_ascii=False), now, now),
        )
        await conn.commit()
    return task_id


async def set_status(task_id: str, status: str, error: str | None = None) -> None:
    async with aiosqlite.connect(DB_PATH) as conn:
        await conn.execute(
            "UPDATE tasks SET status = ?, error = ?, updated_at = ? WHERE id = ?",
            (status, error, time.time(), task_id),
        )
        await conn.commit()


async def set_output(task_id: str, value: Any) -> None:
    """Replace the entire output column with a JSON-serializable value.

    Use this when the result is one cohesive object (e.g. compose) rather than
    incrementally streamed items. Stores the value as a single-element array
    `[value]` to keep the column shape (always JSON array) consistent across
    task types — frontend always reads `output[0]` for object-shaped results.
    """
    async with aiosqlite.connect(DB_PATH) as conn:
        await conn.execute(
            "UPDATE tasks SET output = ?, updated_at = ? WHERE id = ?",
            (json.dumps([value], ensure_ascii=False), time.time(), task_id),
        )
        await conn.commit()


async def append_output(task_id: str, item: dict) -> None:
    """Append an item to the output JSON array. Read-modify-write in Python
    rather than SQLite's json_insert because the latter doesn't escape newline/
    control characters when re-serializing — values with embedded newlines
    (Twitter threads, multi-line LinkedIn posts) round-trip as invalid JSON."""
    async with aiosqlite.connect(DB_PATH) as conn:
        async with conn.execute(
            "SELECT output FROM tasks WHERE id = ?", (task_id,)
        ) as cur:
            row = await cur.fetchone()
            if row is None:
                return
            current = json.loads(row[0])
        current.append(item)
        await conn.execute(
            "UPDATE tasks SET output = ?, updated_at = ? WHERE id = ?",
            (json.dumps(current, ensure_ascii=False), time.time(), task_id),
        )
        await conn.commit()


async def get_task(task_id: str) -> dict[str, Any] | None:
    async with aiosqlite.connect(DB_PATH) as conn:
        conn.row_factory = aiosqlite.Row
        cur = await conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,))
        row = await cur.fetchone()
        return _row_to_dict(row) if row is not None else None


async def list_tasks(
    task_type: str | None = None,
    limit: int = 20,
) -> list[dict[str, Any]]:
    async with aiosqlite.connect(DB_PATH) as conn:
        conn.row_factory = aiosqlite.Row
        if task_type is not None:
            cur = await conn.execute(
                "SELECT * FROM tasks WHERE type = ? ORDER BY created_at DESC LIMIT ?",
                (task_type, limit),
            )
        else:
            cur = await conn.execute(
                "SELECT * FROM tasks ORDER BY created_at DESC LIMIT ?",
                (limit,),
            )
        rows = await cur.fetchall()
        return [_row_to_dict(row) for row in rows]


async def delete_task(task_id: str) -> bool:
    async with aiosqlite.connect(DB_PATH) as conn:
        cur = await conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
        await conn.commit()
        return cur.rowcount > 0


def _row_to_dict(row: aiosqlite.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "type": row["type"],
        "input": json.loads(row["input"]),
        "output": json.loads(row["output"]),
        "status": row["status"],
        "error": row["error"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }
