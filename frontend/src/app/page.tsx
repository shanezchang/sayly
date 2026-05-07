"use client";

import { useState } from "react";
import { generateStream, type StreamEvent } from "@/lib/api";
import SiteNav from "@/components/SiteNav";

const REGISTERS = [
  { key: "casual", label: "Casual", numeral: "I" },
  { key: "formal", label: "Formal", numeral: "II" },
  { key: "idiomatic", label: "Idiomatic", numeral: "III" },
] as const;

type OkEvent = Extract<StreamEvent, { kind: "ok" }>;

export default function Home() {
  const [scenario, setScenario] = useState("");
  const [intent, setIntent] = useState("");
  const [loading, setLoading] = useState(false);
  const [events, setEvents] = useState<Record<string, OkEvent>>({});
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!scenario.trim()) return;
    setLoading(true);
    setError(null);
    setEvents({});
    try {
      for await (const event of generateStream({
        scenario,
        intent: intent.trim() || undefined,
      })) {
        if (event.kind === "ok") {
          setEvents((prev) => ({ ...prev, [event.register]: event }));
        } else {
          setError(event.message);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  const showResults = loading || Object.keys(events).length > 0;

  return (
    <main className="flex-1 px-6 py-16 sm:py-24">
      <div className="mx-auto max-w-2xl">
        {/* ── Hero ───────────────────────────────────────────── */}
        <header className="animate-ink-rise">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <h1 className="wordmark text-[clamp(3.5rem,12vw,5.5rem)] leading-none text-ink">
              Sayly<span className="text-clay">.</span>
            </h1>
            <SiteNav />
          </div>
          <div className="label mt-5">
            A commonplace book of natural English
          </div>
          <p
            className="mt-8 font-display text-lg leading-relaxed text-ink-soft sm:text-xl"
            style={{ fontVariationSettings: '"opsz" 14' }}
          >
            Tell us a scenario — get the English a{" "}
            <em className="text-ink not-italic" style={{ fontStyle: "italic" }}>
              native speaker
            </em>{" "}
            would actually use, with brief usage notes in Chinese.
          </p>
        </header>

        <div className="mt-14 h-px origin-left bg-rule animate-draw-rule" />

        {/* ── Form ───────────────────────────────────────────── */}
        <form
          onSubmit={onSubmit}
          className="mt-14 space-y-12 animate-ink-rise"
          style={{ animationDelay: "120ms" }}
        >
          <div>
            <label htmlFor="scenario" className="label block">
              Scenario
            </label>
            <textarea
              id="scenario"
              value={scenario}
              onChange={(e) => setScenario(e.target.value)}
              placeholder="在咖啡店点单时想多要一份糖"
              rows={2}
              required
              disabled={loading}
              className="field-bare mt-4 resize-none"
            />
          </div>
          <div>
            <label htmlFor="intent" className="label block">
              想表达什么 <span className="text-ink-whisper/60">— Optional</span>
            </label>
            <input
              id="intent"
              value={intent}
              onChange={(e) => setIntent(e.target.value)}
              placeholder="礼貌地请对方再说一遍"
              disabled={loading}
              className="field-bare mt-4"
            />
          </div>
          <div className="flex items-center gap-6 pt-2">
            <button
              type="submit"
              disabled={loading || !scenario.trim()}
              className="btn-clay"
            >
              {loading ? "Composing" : "Generate ▸"}
            </button>
            {loading && (
              <span className="label text-ink-whisper">
                <span className="animate-shimmer">listening · thinking · drafting</span>
              </span>
            )}
          </div>
        </form>

        {/* ── Error ──────────────────────────────────────────── */}
        {error && (
          <div
            className="mt-14 border-l-2 px-5 py-4 animate-ink-rise"
            style={{
              borderColor: "var(--clay)",
              background: "var(--clay-whisper)",
            }}
          >
            <div className="label" style={{ color: "var(--clay-deep)" }}>
              Something went sideways
            </div>
            <p className="mt-2 font-display text-base text-ink-soft">{error}</p>
          </div>
        )}

        {/* ── Results ────────────────────────────────────────── */}
        {showResults && (
          <section className="mt-20">
            <div className="asterism mb-14">⁂</div>
            <div className="space-y-16">
              {REGISTERS.map(({ key, label, numeral }, idx) => (
                <Card
                  key={key}
                  numeral={numeral}
                  label={label}
                  event={events[key]}
                  delay={idx * 80}
                />
              ))}
            </div>
          </section>
        )}

        {/* ── Footer ─────────────────────────────────────────── */}
        <footer className="mt-32 border-t border-rule-soft pt-8">
          <p className="label">
            Sayly · drafted on Claude · for the curious bilingual reader
          </p>
        </footer>
      </div>
    </main>
  );
}

/* ──────────────────────────────────────────────────────────────
   Card — numeral drop-cap + label / tone / quotation / notes
   ────────────────────────────────────────────────────────────── */

function Card({
  numeral,
  label,
  event,
  delay,
}: {
  numeral: string;
  label: string;
  event: OkEvent | undefined;
  delay: number;
}) {
  const filled = !!event;
  return (
    <article
      className="grid grid-cols-[3rem_1fr] gap-x-5 sm:grid-cols-[4rem_1fr] sm:gap-x-8"
      style={
        filled
          ? {
              animation: `ink-blot 700ms cubic-bezier(0.2, 0.7, 0.2, 1) ${delay}ms both`,
            }
          : undefined
      }
    >
      <div className="numeral">{numeral}.</div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <span
            className="font-mono text-xs uppercase tracking-[0.22em] text-ink"
            style={{ fontWeight: 500 }}
          >
            {label}
          </span>
          {filled ? (
            <span className="font-mono text-xs text-ink-whisper">
              {event.tone}
            </span>
          ) : (
            <span className="animate-shimmer font-mono text-xs text-ink-whisper">
              ─ · ─
            </span>
          )}
        </div>
        <div className="mt-3 h-px bg-rule" />

        {filled ? (
          <>
            <p
              className="mt-6 font-display text-2xl italic leading-snug text-ink sm:text-3xl"
              style={{ fontVariationSettings: '"opsz" 36, "SOFT" 50' }}
            >
              {wrapInQuotes(event.text)}
            </p>
            <p
              className="mt-6 font-display text-base leading-relaxed text-ink-soft"
              style={{ fontVariationSettings: '"opsz" 14' }}
            >
              {event.notes}
            </p>
          </>
        ) : (
          <SkeletonLines />
        )}
      </div>
    </article>
  );
}

function SkeletonLines() {
  return (
    <div className="mt-6 space-y-3">
      <div className="h-7 w-5/6 animate-shimmer rounded-[2px] bg-paper-deep" />
      <div className="h-7 w-3/5 animate-shimmer rounded-[2px] bg-paper-deep" />
      <div className="mt-6 space-y-2">
        <div
          className="h-3 w-full animate-shimmer rounded-[2px] bg-paper-deep"
          style={{ opacity: 0.6 }}
        />
        <div
          className="h-3 w-11/12 animate-shimmer rounded-[2px] bg-paper-deep"
          style={{ opacity: 0.6 }}
        />
        <div
          className="h-3 w-3/4 animate-shimmer rounded-[2px] bg-paper-deep"
          style={{ opacity: 0.6 }}
        />
      </div>
    </div>
  );
}

/** Wrap text in typographic curly quotes, stripping any existing ASCII quotes. */
function wrapInQuotes(text: string): string {
  const stripped = text.replace(/^["'']+|["'']+$/g, "");
  return `“${stripped}”`;
}
