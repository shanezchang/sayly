# Sayly 开发须知

产品:给一个场景(中文或英文),返回 native 会用的英语表达 + 中文用法注释。产品 DNA 在 `backend/llm.py` 的 SYSTEM_PROMPT。

## LLM 调用:本地 claude CLI subprocess(架构核心,别轻易改)

走 Shane 的 Claude Pro/Max 订阅,零 API 成本。**不能用 `--bare`**(强制 ANTHROPIC_API_KEY,违背订阅复用)、不能换 Agent SDK(同样只认 API key)。

关键 flag 组合(每个都有实测理由):

| Flag | 为什么 |
|---|---|
| `--strict-mcp-config`(且不带 `--mcp-config`) | 一个 MCP 都不加载,省 ~28s 启动(本机装了一堆 MCP) |
| `--tools ""` | 真不加载工具定义;`--allowedTools ""` 只是空 allowlist,工具仍占 ~50K tokens |
| `--setting-sources user` | 跳过 project + local 设置 |
| `--system-prompt` | 完全替换默认 system prompt(不带入 CLAUDE.md / skills / 记忆) |
| `--json-schema` + `--output-format stream-json --include-partial-messages` | schema 约束 + token 级流式 |

### 踩过的坑

- **partial JSON 解析器必须在每个 `content_block_start` 重置状态**:模型 schema 首次失败会开新的 `tool_use: StructuredOutput` 块重试,不重置的话第一次的烂 JSON 会毒化最终正确那次。症状:任务成功但增量解析 0 条。
- **并行多个 claude CLI 调用 ≠ 真并行**:订阅 OAuth 路径并发被排队(5 小时滚动限流),实测 3 并行比串行还慢。
- **Sonnet 4.6 + schema 短输出会"想 ~10s 然后 50ms 吐完"**:流式 UX 只对长输出可见。

## 两种响应模式(按时长选)

- **Phrasebook**:NDJSON 流式(held stream),~12s 够快,不需要 task。
- **Compose**:async task 模式(`POST /api/compose` → `task_id` → 轮询 `/api/tasks/{id}`),SQLite 持久化 `backend/sayly.db`。>10s 的 LLM 作业都该走这个(浏览器刷新 / 网络抖动不丢进度)。服务重启时要把 running/pending 任务标记为 orphaned error。

## 设计系统:Editorial Commonplace Book(编辑型语录笔记本)

- 字体:**Fraunces**(display + 内容,variable 走 opsz 144/36/14 三档 + SOFT/WONK 轴,`next/font` 必须显式列出 axes 否则 `font-variation-settings` 静默无效)+ **IBM Plex Mono**(labels / button caps)
- 配色:暖奶油纸 `#f3ede2` + 深墨 `#1c1816` + 唯一强调色 terracotta `#b85a3c`。CSS 变量在 `globals.css` `:root`,Tailwind 4 经 `@theme inline` 暴露为 `bg-paper` / `text-clay` 等 utility
- 版式:Roman numerals(I./II./III.)drop-cap、`⁂` asterism 分隔、smart quotes 包英文引语、mono caps labels、bottom-rule-only 表单
- **CJK 禁用 italic**:浏览器对中文做 oblique skew 很丑,italic 只 scope 给 Latin

## 前端坑

- **Turbopack HMR 对 `globals.css` 不可靠**:改 CSS 变量 / `:root` / `@theme` 后偶尔不生效。先用 `getComputedStyle` 验证是否真加载了,是缓存问题就 `rm -rf .next` + 重启 dev server,**别先怀疑 CSS 写错**。
- Next.js 16 breaking changes(async params、middleware→proxy、Turbopack 默认):改前端前查 `frontend/node_modules/next/dist/docs/01-app/02-guides/upgrading/version-16.md`。
