# Sayly Backend

FastAPI + 本地 Claude Code CLI。生成贴近真实使用场景的英语表达。

## LLM 调用方式

后端不调用 Anthropic API，**直接通过 subprocess 调用本地 `claude` CLI**——
走你已经登录的 Claude Code 订阅，没有额外的 API token 成本。

要点：
- 必须先 `claude login`（用 Claude Pro / Max 订阅登录）
- 不需要 `ANTHROPIC_API_KEY`
- 用 `--print` + `--output-format json` + `--json-schema` 拿到经 schema 校验的结构化输出
- 用 `--system-prompt` 完全替换默认 system prompt（不会带入 CLAUDE.md / skills / 自动记忆）

## 启动

```bash
cp .env.example .env
uv sync
uv run uvicorn main:app --reload --port 8000
```

- API: http://localhost:8000
- Interactive docs: http://localhost:8000/docs

## 文件

- `main.py` — FastAPI 路由 + CORS
- `llm.py` — claude CLI 调用 + Pydantic schema + 提示词模板
