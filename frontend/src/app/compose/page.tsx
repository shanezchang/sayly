"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import SiteNav from "@/components/SiteNav";
import {
  createComposeTask,
  listComposeTasks,
  type ComposeTask,
  type ComposeOutput,
  type ComposedPost,
} from "@/lib/tasks";
import { useTask } from "@/lib/use-task";

const PLACEHOLDER = `比如：最近团队推广了 multica 来协作，我觉得它本质上是「review 思路」而不是 review code，可以叫 vibe review……

写多长都可以，AI 会自己研究、判断长短、产出双语版本。⌘+↵ 提交。`;

export default function ComposePage() {
  const [idea, setIdea] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [history, setHistory] = useState<ComposeTask[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const activeTask = useTask(activeTaskId);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 600)}px`;
  }, [idea]);

  const refreshHistory = useCallback(async () => {
    try {
      setHistory(await listComposeTasks(20));
    } catch {
      /* best-effort */
    }
  }, []);

  useEffect(() => {
    refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    if (activeTask?.status === "done" || activeTask?.status === "error") {
      refreshHistory();
    }
  }, [activeTask?.status, refreshHistory]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit() {
    if (!idea.trim() || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const { task_id } = await createComposeTask(idea);
      setActiveTaskId(task_id);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  function loadHistoryTask(t: ComposeTask) {
    setIdea(t.input.idea);
    setActiveTaskId(t.id);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  }

  return (
    <main className="flex-1 px-6 py-16 sm:py-24">
      <div className="mx-auto max-w-2xl">
        <header className="animate-ink-rise">
          <div className="mb-8 flex items-center justify-between">
            <h1 className="wordmark text-4xl leading-none text-ink sm:text-5xl">
              Sayly<span className="text-clay">.</span>
            </h1>
            <SiteNav />
          </div>
          <div className="label">Workbench · Compose</div>
          <p
            className="mt-6 font-display text-lg leading-relaxed text-ink-soft sm:text-xl"
            style={{ fontVariationSettings: '"opsz" 14' }}
          >
            From a raw thought to a{" "}
            <em className="text-ink" style={{ fontStyle: "italic" }}>
              researched
            </em>
            ,{" "}
            <em className="text-ink" style={{ fontStyle: "italic" }}>
              interpreted
            </em>
            , and{" "}
            <em className="text-ink" style={{ fontStyle: "italic" }}>
              drafted
            </em>{" "}
            piece — in English and Chinese.
          </p>
        </header>

        <div className="mt-12 h-px origin-left bg-rule animate-draw-rule" />

        <section
          className="mt-12 animate-ink-rise"
          style={{ animationDelay: "120ms" }}
        >
          <label htmlFor="idea" className="label block">
            Your thought
          </label>
          <textarea
            id="idea"
            ref={textareaRef}
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={PLACEHOLDER}
            rows={5}
            disabled={submitting}
            className="field-bare mt-4 resize-none overflow-hidden"
            style={{ lineHeight: 1.55 }}
          />
          <div className="mt-6 flex items-center gap-6">
            <button
              type="button"
              onClick={submit}
              disabled={submitting || !idea.trim()}
              className="btn-clay"
            >
              {submitting ? "Sending" : "Compose ▸"}
            </button>
            <span className="font-mono text-xs text-ink-whisper">
              <kbd className="font-mono">⌘</kbd>
              <span className="mx-0.5">+</span>
              <kbd className="font-mono">↵</kbd>
              <span className="ml-2">also works</span>
            </span>
          </div>
        </section>

        {submitError && (
          <div
            className="mt-12 border-l-2 px-5 py-4 animate-ink-rise"
            style={{ borderColor: "var(--clay)", background: "var(--clay-whisper)" }}
          >
            <div className="label" style={{ color: "var(--clay-deep)" }}>
              Submit failed
            </div>
            <p className="mt-2 font-display text-base text-ink-soft">{submitError}</p>
          </div>
        )}

        {activeTask && <ActiveTaskView task={activeTask} />}

        {history.length > 0 && (
          <section className="mt-32">
            <div className="label mb-5">Recent</div>
            <ul className="divide-y divide-rule-soft border-t border-b border-rule-soft">
              {history.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => loadHistoryTask(t)}
                    className="block w-full py-3 text-left transition hover:bg-paper-card"
                  >
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="font-mono text-[0.6875rem] uppercase tracking-[0.18em] text-ink-whisper">
                        {formatRelativeTime(t.created_at)}
                      </span>
                      <span
                        className="font-mono text-[0.6875rem] uppercase tracking-[0.18em]"
                        style={{
                          color:
                            t.status === "done"
                              ? "var(--ink-whisper)"
                              : t.status === "error"
                                ? "var(--clay)"
                                : "var(--ink-soft)",
                        }}
                      >
                        {t.status}
                        {t.output[0] ? ` · ${t.output[0].length_kind}` : ""}
                      </span>
                    </div>
                    <div
                      className="mt-1 font-display text-base text-ink-soft"
                      style={{ fontVariationSettings: '"opsz" 14' }}
                    >
                      {truncate(t.input.idea, 90)}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="mt-32 border-t border-rule-soft pt-8">
          <p className="label">
            Sayly · drafted on Claude · for the curious bilingual reader
          </p>
        </footer>
      </div>
    </main>
  );
}

/* ─────────────────────────────────────────────────────────────── */

function ActiveTaskView({ task }: { task: ComposeTask }) {
  const isRunning = task.status === "pending" || task.status === "running";
  const result = task.output[0];

  return (
    <section className="mt-20">
      <div className="asterism mb-8">⁂</div>

      {isRunning && (
        <div
          className="mb-12 text-center font-mono text-xs text-ink-whisper animate-shimmer"
          style={{ letterSpacing: "0.18em" }}
        >
          RESEARCHING · INTERPRETING · DRAFTING — UP TO A FEW MINUTES FOR LONG-FORM
        </div>
      )}

      {task.status === "error" && (
        <div
          className="mb-12 border-l-2 px-5 py-4"
          style={{ borderColor: "var(--clay)", background: "var(--clay-whisper)" }}
        >
          <div className="label" style={{ color: "var(--clay-deep)" }}>
            Task failed
          </div>
          <p className="mt-2 font-display text-base text-ink-soft">{task.error}</p>
        </div>
      )}

      {result && <ResultView result={result} />}
      {!result && isRunning && <RunningSkeleton />}
    </section>
  );
}

function ResultView({ result }: { result: ComposeOutput }) {
  return (
    <div className="space-y-12">
      <ResearchPreface result={result} />
      <PostCard numeral="I" label="English" post={result.english} />
      <PostCard numeral="II" label="中文" post={result.chinese} />
    </div>
  );
}

function ResearchPreface({ result }: { result: ComposeOutput }) {
  return (
    <div className="space-y-4 rounded-lg border border-rule-soft bg-paper-card px-6 py-5">
      <div>
        <span className="font-mono text-[0.6875rem] uppercase tracking-[0.18em] text-clay-deep">
          Grounding
        </span>
        <p
          className="mt-2 font-display text-base leading-relaxed text-ink-soft"
          style={{ fontVariationSettings: '"opsz" 14' }}
        >
          {result.grounding}
        </p>
      </div>
      <div>
        <span className="font-mono text-[0.6875rem] uppercase tracking-[0.18em] text-clay-deep">
          Interpretation
        </span>
        <p
          className="mt-2 font-display text-base leading-relaxed text-ink-soft"
          style={{ fontVariationSettings: '"opsz" 14' }}
        >
          {result.interpretation}
        </p>
      </div>
      <div className="pt-1">
        <span className="font-mono text-[0.6875rem] uppercase tracking-[0.18em] text-ink-whisper">
          Suggested length ·{" "}
          <span className="text-ink">
            {result.length_kind === "long" ? "long-form" : "short-form"}
          </span>
        </span>
      </div>
    </div>
  );
}

function PostCard({
  numeral,
  label,
  post,
}: {
  numeral: string;
  label: string;
  post: ComposedPost;
}) {
  return (
    <article className="grid grid-cols-[3rem_1fr] gap-x-5 sm:grid-cols-[4rem_1fr] sm:gap-x-8">
      <div className="numeral">{numeral}.</div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <span
            className="font-mono text-xs uppercase tracking-[0.22em] text-ink"
            style={{ fontWeight: 500 }}
          >
            {label}
          </span>
          <CopyButton text={post.body} />
        </div>
        <div className="mt-3 h-px bg-rule" />
        <p
          className="mt-5 font-mono text-xs leading-relaxed text-ink-whisper"
          style={{ letterSpacing: "0.04em" }}
        >
          <span className="text-clay-deep">angle ·</span> {post.angle}
        </p>
        <div className="mt-5">
          <RichBody text={post.body} />
        </div>
      </div>
    </article>
  );
}

/** Renders body text with `[图片: ...]` / `[Image: ...]` markers as styled callouts. */
function RichBody({ text }: { text: string }) {
  const segments = splitByImageMarkers(text);
  return (
    <div
      className="font-display text-lg leading-relaxed text-ink"
      style={{ fontVariationSettings: '"opsz" 18' }}
    >
      {segments.map((seg, i) =>
        seg.kind === "image" ? (
          <ImageCallout key={i} description={seg.description} />
        ) : (
          <p
            key={i}
            className="whitespace-pre-wrap"
            style={{ marginTop: i === 0 ? 0 : "1em" }}
          >
            {seg.text}
          </p>
        ),
      )}
    </div>
  );
}

function ImageCallout({ description }: { description: string }) {
  return (
    <div
      className="my-6 rounded-md border border-dashed py-4 px-5"
      style={{ borderColor: "var(--clay)", background: "var(--clay-whisper)" }}
    >
      <div
        className="mb-1 font-mono text-[0.6875rem] uppercase tracking-[0.18em]"
        style={{ color: "var(--clay-deep)" }}
      >
        ◇ Image suggestion
      </div>
      <p
        className="font-display text-sm leading-relaxed text-ink-soft"
        style={{ fontVariationSettings: '"opsz" 14' }}
      >
        {description}
      </p>
    </div>
  );
}

type Segment =
  | { kind: "text"; text: string }
  | { kind: "image"; description: string };

function splitByImageMarkers(text: string): Segment[] {
  // Matches both `[图片: 描述]` and `[Image: description]`. Allows full/half-width colons.
  const pattern = /\[(?:图片|Image)[:：]\s*([^\]]+)\]/g;
  const result: Segment[] = [];
  let lastIdx = 0;

  for (const m of text.matchAll(pattern)) {
    const start = m.index ?? 0;
    if (start > lastIdx) {
      const chunk = text.slice(lastIdx, start).replace(/^\n+|\n+$/g, "");
      if (chunk.length > 0) {
        result.push({ kind: "text", text: chunk });
      }
    }
    result.push({ kind: "image", description: m[1].trim() });
    lastIdx = start + m[0].length;
  }

  if (lastIdx < text.length) {
    const chunk = text.slice(lastIdx).replace(/^\n+|\n+$/g, "");
    if (chunk.length > 0) {
      result.push({ kind: "text", text: chunk });
    }
  }

  return result.length === 0 ? [{ kind: "text", text }] : result;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore */
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      className="font-mono text-xs uppercase tracking-[0.18em] text-ink-whisper transition hover:text-clay"
    >
      {copied ? "✓ Copied" : "Copy"}
    </button>
  );
}

function RunningSkeleton() {
  return (
    <div className="space-y-12">
      <div className="space-y-3 rounded-lg border border-rule-soft bg-paper-card px-6 py-5">
        <div className="h-3 w-1/4 animate-shimmer rounded-[2px] bg-paper-deep" />
        <div className="h-4 w-full animate-shimmer rounded-[2px] bg-paper-deep" />
        <div className="h-4 w-5/6 animate-shimmer rounded-[2px] bg-paper-deep" />
      </div>
      {(["I", "II"] as const).map((n) => (
        <article
          key={n}
          className="grid grid-cols-[3rem_1fr] gap-x-5 sm:grid-cols-[4rem_1fr] sm:gap-x-8"
        >
          <div className="numeral opacity-30">{n}.</div>
          <div className="min-w-0">
            <div className="flex items-baseline justify-between">
              <div className="h-3 w-20 animate-shimmer rounded-[2px] bg-paper-deep" />
              <div className="h-3 w-12 animate-shimmer rounded-[2px] bg-paper-deep opacity-50" />
            </div>
            <div className="mt-3 h-px bg-rule" />
            <div className="mt-5 space-y-2">
              <div className="h-5 w-full animate-shimmer rounded-[2px] bg-paper-deep" />
              <div className="h-5 w-11/12 animate-shimmer rounded-[2px] bg-paper-deep" />
              <div className="h-5 w-5/6 animate-shimmer rounded-[2px] bg-paper-deep" />
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

/* ─── Helpers ─────────────────────────────────────────────────── */

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n).trim() + "…";
}

function formatRelativeTime(unixSec: number): string {
  const diffSec = Date.now() / 1000 - unixSec;
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(unixSec * 1000).toLocaleDateString();
}
