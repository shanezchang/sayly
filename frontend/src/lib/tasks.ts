const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export type LengthKind = "short" | "long";

export type ComposedPost = {
  body: string;
  angle: string;
};

export type ComposeOutput = {
  grounding: string;
  interpretation: string;
  length_kind: LengthKind;
  english: ComposedPost;
  chinese: ComposedPost;
};

export type TaskStatus = "pending" | "running" | "done" | "error";

export type ComposeTask = {
  id: string;
  type: "compose";
  input: { idea: string };
  /** When done, output is `[ComposeOutput]` (single-element array). When pending/running, `[]`. */
  output: ComposeOutput[];
  status: TaskStatus;
  error: string | null;
  created_at: number;
  updated_at: number;
};

export async function createComposeTask(idea: string): Promise<{ task_id: string }> {
  const res = await fetch(`${API_URL}/api/compose`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idea }),
  });
  if (!res.ok) throw new Error(`POST /api/compose failed: ${res.status} ${await res.text()}`);
  return res.json();
}

export async function getTask(taskId: string): Promise<ComposeTask | null> {
  const res = await fetch(`${API_URL}/api/tasks/${taskId}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET /api/tasks/${taskId} failed: ${res.status}`);
  return res.json();
}

export async function listComposeTasks(limit = 20): Promise<ComposeTask[]> {
  const res = await fetch(`${API_URL}/api/tasks?type=compose&limit=${limit}`);
  if (!res.ok) throw new Error(`GET /api/tasks failed: ${res.status}`);
  return res.json();
}

export async function deleteTask(taskId: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/tasks/${taskId}`, { method: "DELETE" });
  if (!res.ok && res.status !== 404) {
    throw new Error(`DELETE /api/tasks/${taskId} failed: ${res.status}`);
  }
}
