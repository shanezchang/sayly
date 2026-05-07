# Sayly

Scenario → natural English. Tell Sayly what situation you're in, get back the English a native speaker would actually use, with brief usage notes in Chinese.

## Stack

- **Frontend** (`frontend/`) — Next.js 16 + TypeScript + Tailwind 4
- **Backend** (`backend/`) — FastAPI + uv + 本地 `claude` CLI (subprocess)

后端通过 subprocess 调用本地 Claude Code CLI，走你的 Claude Pro/Max 订阅，**不需要 `ANTHROPIC_API_KEY`，没有额外 API 成本**。前提是已经 `claude login`。

## Getting started

确保 `claude` CLI 已登录订阅（`claude auth` 查看状态）。

Backend:

```bash
cd backend
cp .env.example .env
uv sync
uv run uvicorn main:app --reload --port 8000
```

Frontend (new terminal):

```bash
cd frontend
cp .env.local.example .env.local
pnpm dev
```

Open http://localhost:3000.

## Project layout

```
sayly/
├── backend/
│   ├── main.py        FastAPI app + routes
│   ├── llm.py         claude CLI subprocess + prompt + structured-output schema
│   ├── pyproject.toml uv-managed dependencies
│   └── .env           CORS_ORIGINS (gitignored)
└── frontend/
    └── src/
        ├── app/page.tsx   Single-page form + result view
        └── lib/api.ts     Typed fetch wrapper for the backend
```

The prompt template in `backend/llm.py` is the heart of the product — that's where you shape Sayly's voice and pedagogy.
