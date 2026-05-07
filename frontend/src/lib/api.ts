const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

// ─── Phrasebook (Sayly): scenario → English expressions (NDJSON streaming) ──

export type RegisterKey = "casual" | "formal" | "idiomatic";

export type StreamEvent =
  | {
      kind: "ok";
      register: RegisterKey;
      text: string;
      tone: string;
      notes: string;
    }
  | { kind: "err"; message: string };

export async function* generateStream(input: {
  scenario: string;
  intent?: string;
}): AsyncGenerator<StreamEvent> {
  const res = await fetch(`${API_URL}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok || !res.body) {
    throw new Error(`API error ${res.status}: ${await res.text()}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed) yield JSON.parse(trimmed) as StreamEvent;
    }
  }

  const trailing = buffer.trim();
  if (trailing) yield JSON.parse(trailing) as StreamEvent;
}
