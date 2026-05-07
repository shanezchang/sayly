import asyncio
import json
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from pydantic_settings import BaseSettings, SettingsConfigDict

import db
from llm import ClaudeCliError, compose_idea, stream_generate

log = logging.getLogger("sayly")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    cors_origins: list[str] = ["http://localhost:3000"]


settings = Settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await db.init_db()
    log.info("DB initialized at %s", db.DB_PATH)
    yield


app = FastAPI(title="Sayly API", version="0.5.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─── Request models ──────────────────────────────────────────────────


class GenerateRequest(BaseModel):
    scenario: str
    intent: str | None = None


class ComposeRequest(BaseModel):
    idea: str


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


# ─── Phrasebook (Sayly): kept as streaming, fast enough not to need tasks ────


@app.post("/api/generate")
async def generate(req: GenerateRequest) -> StreamingResponse:
    async def event_stream() -> AsyncIterator[bytes]:
        try:
            async for expr in stream_generate(req.scenario, req.intent):
                line = {"kind": "ok", **expr.model_dump()}
                yield (json.dumps(line, ensure_ascii=False) + "\n").encode("utf-8")
        except ClaudeCliError as e:
            line = {"kind": "err", "message": str(e)}
            yield (json.dumps(line, ensure_ascii=False) + "\n").encode("utf-8")

    return StreamingResponse(event_stream(), media_type="application/x-ndjson")


# ─── Compose: async task pattern, persisted to SQLite ────────────────


async def _run_compose_task(task_id: str, idea: str) -> None:
    """Background coroutine: research + write, persists the full result to DB."""
    log.info("compose task %s started", task_id)
    try:
        await db.set_status(task_id, "running")
        result = await compose_idea(idea)
        await db.set_output(task_id, result.model_dump())
        await db.set_status(task_id, "done")
        log.info(
            "compose task %s done · length=%s · en=%d chars · zh=%d chars",
            task_id,
            result.length_kind,
            len(result.english.body),
            len(result.chinese.body),
        )
    except ClaudeCliError as e:
        log.exception("compose task %s claude error", task_id)
        await db.set_status(task_id, "error", str(e))
    except Exception as e:  # noqa: BLE001
        log.exception("compose task %s unexpected error", task_id)
        await db.set_status(task_id, "error", f"{type(e).__name__}: {e}")


@app.post("/api/compose")
async def compose(req: ComposeRequest) -> dict[str, str]:
    """Create a compose task; returns task_id immediately. Task runs in background."""
    if not req.idea.strip():
        raise HTTPException(status_code=400, detail="idea is empty")
    task_id = await db.create_task("compose", req.model_dump())
    asyncio.create_task(_run_compose_task(task_id, req.idea))
    return {"task_id": task_id}


# ─── Task polling / history ──────────────────────────────────────────


@app.get("/api/tasks/{task_id}")
async def get_task(task_id: str) -> dict[str, Any]:
    task = await db.get_task(task_id)
    if task is None:
        raise HTTPException(status_code=404, detail=f"task {task_id} not found")
    return task


@app.get("/api/tasks")
async def list_tasks(type: str | None = None, limit: int = 20) -> list[dict[str, Any]]:
    return await db.list_tasks(task_type=type, limit=min(max(limit, 1), 100))


@app.delete("/api/tasks/{task_id}")
async def delete_task(task_id: str) -> dict[str, Any]:
    deleted = await db.delete_task(task_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"task {task_id} not found")
    return {"deleted": task_id}
