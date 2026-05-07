"use client";

import { useEffect, useState } from "react";
import { getTask, type ComposeTask } from "./tasks";

/**
 * Polls a task by ID until it reaches a terminal status (done | error).
 * Returns the latest task snapshot (or null if not yet loaded / cleared).
 *
 * Polls every `intervalMs` (default 1500ms). Stops automatically on terminal
 * status. Cleans up on unmount or when taskId changes.
 */
export function useTask(taskId: string | null, intervalMs = 1500): ComposeTask | null {
  const [task, setTask] = useState<ComposeTask | null>(null);

  useEffect(() => {
    if (!taskId) {
      setTask(null);
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function tick() {
      if (cancelled) return;
      try {
        const t = await getTask(taskId!);
        if (cancelled || !t) return;
        setTask(t);
        if (t.status === "done" || t.status === "error") return; // stop
      } catch {
        // transient error — keep retrying
      }
      if (!cancelled) {
        timer = setTimeout(tick, intervalMs);
      }
    }

    tick();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [taskId, intervalMs]);

  return task;
}
