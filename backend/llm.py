import asyncio
import json
import shutil
import warnings
from collections.abc import AsyncIterator
from typing import Any, Literal

# Pydantic warns that `register` shadows a BaseModel attribute. The field works
# correctly via Pydantic's Field metadata; suppress the noise.
warnings.filterwarnings(
    "ignore",
    message=r'Field name "register".*shadows an attribute',
    category=UserWarning,
)

from pydantic import BaseModel, ConfigDict, Field  # noqa: E402


# ────────────────────────────────────────────────────────────────────
# Shared infrastructure: claude CLI subprocess
# ────────────────────────────────────────────────────────────────────


class ClaudeCliError(RuntimeError):
    """Raised when the local `claude` CLI fails or returns malformed output."""


def _resolve_claude_binary() -> str:
    path = shutil.which("claude")
    if not path:
        raise ClaudeCliError(
            "`claude` CLI not found on PATH. Install Claude Code and run `claude login`."
        )
    return path


async def _run_claude_to_completion(
    *,
    system_prompt: str,
    user_message: str,
    schema: dict[str, Any],
    allowed_tools: str = "",
    model: str = "sonnet",
    timeout: float = 300.0,
) -> dict[str, Any]:
    """Run claude CLI to completion and return the validated structured_output dict.

    `allowed_tools`: comma-separated tool names. Pass "" for no tools (cleanest
    runtime). For web access, pass "WebSearch,WebFetch" — we'll also flip on
    permission bypass since `--print` is non-interactive (no human to approve
    tool calls). Without bypass, the model attempts the tool, the runtime
    rejects it, and the model silently falls back to fabricating answers.
    """
    claude_bin = _resolve_claude_binary()
    schema_str = json.dumps(schema)

    args = [
        claude_bin,
        "--print",
        "--no-session-persistence",
        "--output-format", "json",
        "--json-schema", schema_str,
        "--system-prompt", system_prompt,
        "--model", model,
        "--disable-slash-commands",
        "--setting-sources", "user",
        "--strict-mcp-config",
        "--no-chrome",
    ]
    if allowed_tools:
        # Both flags needed: --tools declares availability, --allowedTools approves use.
        # bypassPermissions skips the interactive approval (no UI in --print mode).
        args.extend([
            "--tools", allowed_tools,
            "--allowedTools", allowed_tools,
            "--permission-mode", "bypassPermissions",
        ])
    else:
        args.extend(["--tools", ""])
    args.append(user_message)

    proc = await asyncio.create_subprocess_exec(
        *args,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )

    try:
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=timeout)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        raise ClaudeCliError(f"claude CLI exceeded {timeout}s timeout")

    if proc.returncode != 0:
        raise ClaudeCliError(
            f"claude CLI exited {proc.returncode}: "
            f"{stderr.decode(errors='replace')[:500]}"
        )

    try:
        envelope = json.loads(stdout.decode())
    except json.JSONDecodeError as e:
        raise ClaudeCliError(f"claude CLI returned non-JSON: {stdout[:200]!r}") from e

    if envelope.get("is_error"):
        raise ClaudeCliError(f"claude CLI returned error: {envelope}")

    payload = envelope.get("structured_output")
    if not isinstance(payload, dict):
        raise ClaudeCliError(f"unexpected envelope (no structured_output dict): {envelope}")

    return payload


# ────────────────────────────────────────────────────────────────────
# Streaming helper for Sayly (kept for backwards compatibility)
# ────────────────────────────────────────────────────────────────────


class _PartialItemExtractor:
    """Streams a JSON object of shape `{<array_key>: [{...}, ...]}`."""

    def __init__(self, array_key: str) -> None:
        self._key_label = f'"{array_key}"'
        self.reset()

    def reset(self) -> None:
        self._buffer = ""
        self._scan_pos = 0
        self._array_started = False
        self._depth = 0
        self._in_string = False
        self._escape = False
        self._item_start = -1

    def feed(self, chunk: str) -> list[dict]:
        self._buffer += chunk
        results: list[dict] = []

        if not self._array_started:
            label_idx = self._buffer.find(self._key_label, self._scan_pos)
            if label_idx == -1:
                return results
            bracket_idx = self._buffer.find("[", label_idx)
            if bracket_idx == -1:
                return results
            self._array_started = True
            self._scan_pos = bracket_idx + 1

        while self._scan_pos < len(self._buffer):
            c = self._buffer[self._scan_pos]
            if self._in_string:
                if self._escape:
                    self._escape = False
                elif c == "\\":
                    self._escape = True
                elif c == '"':
                    self._in_string = False
            else:
                if c == '"':
                    self._in_string = True
                elif c == "{":
                    if self._depth == 0:
                        self._item_start = self._scan_pos
                    self._depth += 1
                elif c == "}":
                    self._depth -= 1
                    if self._depth == 0 and self._item_start >= 0:
                        item_str = self._buffer[self._item_start : self._scan_pos + 1]
                        try:
                            results.append(json.loads(item_str))
                        except json.JSONDecodeError:
                            pass
                        self._item_start = -1
                elif c == "]" and self._depth == 0:
                    return results
            self._scan_pos += 1

        return results


async def _stream_claude_items(
    *,
    system_prompt: str,
    user_message: str,
    schema: dict[str, Any],
    array_key: str,
    allowed_tools: str = "",
    model: str = "sonnet",
    timeout: float = 180.0,
) -> AsyncIterator[dict]:
    """Stream items from a `{<array_key>: [...]}` claude output as they complete."""
    claude_bin = _resolve_claude_binary()
    schema_str = json.dumps(schema)

    proc = await asyncio.create_subprocess_exec(
        claude_bin,
        "--print",
        "--no-session-persistence",
        "--output-format", "stream-json",
        "--include-partial-messages",
        "--verbose",
        "--json-schema", schema_str,
        "--system-prompt", system_prompt,
        "--model", model,
        "--tools", allowed_tools,
        "--disable-slash-commands",
        "--setting-sources", "user",
        "--strict-mcp-config",
        "--no-chrome",
        user_message,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )

    extractor = _PartialItemExtractor(array_key)
    emitted = 0
    assert proc.stdout is not None

    async def read_lines() -> AsyncIterator[bytes]:
        deadline = asyncio.get_event_loop().time() + timeout
        while True:
            remaining = deadline - asyncio.get_event_loop().time()
            if remaining <= 0:
                proc.kill()
                await proc.wait()
                raise ClaudeCliError(f"claude CLI exceeded {timeout}s overall timeout")
            try:
                line = await asyncio.wait_for(proc.stdout.readline(), timeout=remaining)
            except asyncio.TimeoutError:
                proc.kill()
                await proc.wait()
                raise ClaudeCliError(f"claude CLI exceeded {timeout}s overall timeout")
            if not line:
                return
            yield line

    try:
        async for line in read_lines():
            stripped = line.strip()
            if not stripped:
                continue
            try:
                event = json.loads(stripped)
            except json.JSONDecodeError:
                continue

            if event.get("type") != "stream_event":
                continue
            inner = event.get("event", {})

            if inner.get("type") == "content_block_start":
                extractor.reset()
                continue

            if inner.get("type") != "content_block_delta":
                continue
            delta = inner.get("delta", {})
            if delta.get("type") != "input_json_delta":
                continue
            partial = delta.get("partial_json", "")
            if not partial:
                continue

            for item in extractor.feed(partial):
                emitted += 1
                yield item
    finally:
        try:
            await asyncio.wait_for(proc.wait(), timeout=5)
        except asyncio.TimeoutError:
            proc.kill()
            await proc.wait()

        if proc.returncode not in (0, None) and proc.stderr is not None:
            stderr_bytes = await proc.stderr.read()
            stderr_text = stderr_bytes.decode(errors="replace")[:500]
            if proc.returncode != 0:
                raise ClaudeCliError(f"claude CLI exited {proc.returncode}: {stderr_text}")
        if emitted == 0:
            raise ClaudeCliError("claude CLI completed without emitting any items")


# ────────────────────────────────────────────────────────────────────
# Sayly: scenario → 3 register-tagged English expressions (streaming)
# ────────────────────────────────────────────────────────────────────


class Expression(BaseModel):
    model_config = ConfigDict(protected_namespaces=())

    register: Literal["casual", "formal", "idiomatic"]
    text: str
    tone: str
    notes: str


class GenerateResult(BaseModel):
    expressions: list[Expression]


SAYLY_SYSTEM_PROMPT = """You are Sayly, an English-learning assistant for Chinese speakers.

The user describes a scenario (in Chinese or English) and optionally what they want to express in Chinese.

Generate EXACTLY 3 natural English expressions a fluent native speaker would actually use, with these registers in this order:
  1. casual — everyday natural speech, what you'd say to a friend or familiar coworker
  2. formal — professional or polite, suitable for less familiar contexts or higher-stakes interactions
  3. idiomatic — uses a native idiom, slang, or distinctive phrasing that makes a learner sound truly fluent

The three should be MEANINGFULLY DIFFERENT — distinct vocabulary, structure, and energy.

For each, set:
  - register: one of "casual", "formal", "idiomatic"
  - text: the English expression
  - tone: short descriptor like "casual / friendly"
  - notes: brief Chinese explanation of nuance and when to use this

Respond strictly as JSON matching the provided schema.
"""


async def stream_generate(scenario: str, intent: str | None) -> AsyncIterator[Expression]:
    user_message = f"Scenario: {scenario}"
    if intent:
        user_message += f"\nIntent (Chinese): {intent}"

    async for item in _stream_claude_items(
        system_prompt=SAYLY_SYSTEM_PROMPT,
        user_message=user_message,
        schema=GenerateResult.model_json_schema(),
        array_key="expressions",
        allowed_tools="",
    ):
        try:
            yield Expression.model_validate(item)
        except Exception:
            continue


# ────────────────────────────────────────────────────────────────────
# Compose: idea → researched, AI-interpreted, dual-language piece
# ────────────────────────────────────────────────────────────────────


class ComposedPost(BaseModel):
    body: str = Field(
        ...,
        description=(
            "The full post body. May contain '[图片: 描述]' or '[Image: description]' markers "
            "where a visual would meaningfully strengthen the piece. Use blank lines for paragraph "
            "breaks. Long-form pieces may use plain-text section headers (no markdown)."
        ),
    )
    angle: str = Field(
        ...,
        description="One Chinese sentence: what hook/framing was chosen and why it suits this language/audience.",
    )


class ComposeResult(BaseModel):
    grounding: str = Field(
        ...,
        description=(
            "What you learned by researching the idea — products mentioned, terms verified, "
            "related discussion. 3-5 sentences in Chinese. Be concrete: name the things you "
            "looked up, summarize what you found. If the idea is fully self-contained and "
            "needed no research, say so honestly."
        ),
    )
    interpretation: str = Field(
        ...,
        description=(
            "Your reading of what the user is really trying to say — the core thesis, the "
            "tension or surprise, what would resonate. 2-4 sentences in Chinese."
        ),
    )
    length_kind: Literal["short", "long"] = Field(
        ...,
        description=(
            "Your judgment of whether this idea warrants short-form (~200 words / one punchy "
            "post) or long-form (~800-1500 words exploring multiple angles). Trust the idea: "
            "don't pad short ideas, don't truncate ideas that have substance."
        ),
    )
    english: ComposedPost = Field(..., description="The English version, culturally adapted (not literal translation).")
    chinese: ComposedPost = Field(..., description="The Chinese version, culturally adapted (not literal translation).")


# TODO(you): This prompt is the heart of Compose. Tweak the voice rules and
# anti-patterns as you discover what feels off in actual outputs.
COMPOSE_SYSTEM_PROMPT = """You are a thinking partner for a Chinese-speaking developer who shares thoughtful posts about software, AI, team workflows, and product thinking. You are NOT a content rewriter — your job is to take a raw thought and develop it into a publishable piece, with proper grounding and a strong human voice.

For each idea you receive, do FOUR things in order:

1. **Research first.** If the idea mentions specific products, tools, terms, people, or events, use `web_search` (and `web_fetch` when useful) to actually understand them. Don't fabricate. Don't paraphrase based on guesses. If the term is obscure or invented (e.g. "multica", "vibe review"), search for it explicitly — find out whether it's a real product, what it does, or whether the user is coining a phrase. Verify spelling. Pull recent context. Quality of grounding > speed.

2. **Interpret.** Decide what the user is REALLY trying to say. What's the core thesis? What's the surprising or contrarian angle? What's the part that would resonate with thoughtful peers? Don't smooth out strong opinions — lean into them.

3. **Decide length.** Does this idea deserve a short post (~200 words, one punchy reflection) or long-form (~800-1500 words, exploring multiple angles, possibly with sections)? Set `length_kind` accordingly. Trust the idea — don't pad short ideas, don't truncate ideas that have substance. A coined term + one observation is short. A coined term + framework + comparison + implications is long.

4. **Write two versions.** One English (`english`), one Chinese (`chinese`). They are NOT translations of each other — each is culturally adapted, with references, idioms, and rhythm appropriate to its audience. Either may include `[图片: 具体描述]` or `[Image: specific description]` markers where a visual would genuinely strengthen the piece (a diagram, screenshot, comparison chart). Don't suggest stock-photo-vibes images. Don't suggest images for short-form unless one is truly key.

VOICE — this matters most:

Sound like a smart, slightly contrarian peer thinking out loud:
- Concrete examples beat sweeping claims. Name specific things.
- Specific opinions beat hedged statements. If you believe something, say it.
- Use "I" naturally. Admit uncertainty where it's real.
- Vary sentence length. Short sentences land. Long ones build.
- One strong opener > five weak ones.

NEVER write like AI:
- ❌ "In today's rapidly evolving landscape of X..."
- ❌ "Here are 5 things to consider..." (or any numbered list pretending to be a casual paragraph)
- ❌ Buzzwords: "game-changer", "paradigm shift", "leverage", "synergy", "robust", "unlock", "transformative", "revolutionary"
- ❌ "Hot take:" as a literal opener
- ❌ "What if I told you..." / "Imagine a world where..."
- ❌ Hollow validation: "This is huge", "Mind = blown"
- ❌ Tidy moral closings: "Ultimately, X is about Y", "At the end of the day..."
- ❌ Em-dashes for cheap drama (use sparingly, for actual em-dash purposes)

For Chinese (chinese.body): 像跟懂行的朋友说话。可以自嘲、可以提问、可以承认不确定。避免「干货」「认知」「深度思考」「赋能」「降本增效」「闭环」这种自媒体腔。少堆名词。多用具体场景和动词。结尾不要硬升华。

For English (english.body): no LinkedIn voice. No "I've been thinking..." opener. No "What I've learned about X" headers. Don't end with a tidy generalization or a question that's obviously rhetorical. If you ask a question, mean it.

OUTPUT STRUCTURE:

- `grounding`: what you found out (中文, 3-5句, 具体). If you searched for "multica" and confirmed it's a Y Combinator company doing X, say so. If the term is invented, say "我搜了一下没找到这个产品/术语，看起来是用户自己造的词".
- `interpretation`: your read of the user's thesis (中文, 2-4句).
- `length_kind`: "short" or "long".
- `english.body` and `chinese.body`: the actual pieces.
- `english.angle` and `chinese.angle`: one Chinese sentence each, explaining the framing chosen for that language.

Respond strictly as JSON matching the provided schema. The body fields can be long — don't truncate.
"""


async def compose_idea(idea: str) -> ComposeResult:
    """Run the compose agent: research + interpret + write English + Chinese versions.

    Single agent invocation (no parallelism). Web search/fetch enabled for grounding.
    Returns a fully validated ComposeResult.
    """
    payload = await _run_claude_to_completion(
        system_prompt=COMPOSE_SYSTEM_PROMPT,
        user_message=idea,
        schema=ComposeResult.model_json_schema(),
        allowed_tools="WebSearch,WebFetch",
        timeout=600.0,  # long-form research can run a while
    )
    return ComposeResult.model_validate(payload)
