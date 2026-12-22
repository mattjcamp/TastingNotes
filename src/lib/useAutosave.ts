"use client";

import { useCallback, useEffect, useRef } from "react";

// Typing is saved after a short pause rather than on every key. Anything still
// waiting is saved at once when the field loses focus, the screen changes, or
// the app goes to the background, since a phone may close it without warning
// (opening the camera is enough).
const DELAY = 400;
const pending = new Set<() => Promise<void>>();

export async function flushSaves(): Promise<void> {
  await Promise.all([...pending].map((flush) => flush()));
}

if (typeof window !== "undefined") {
  const flush = () => void flushSaves();
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}

export function useAutosave<T>(save: (value: T) => Promise<void>) {
  const latest = useRef(save);
  latest.current = save;
  const queued = useRef<{ value: T } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    pending.delete(flush);
    const q = queued.current;
    queued.current = null;
    if (q) await latest.current(q.value);
  }, []);

  const queue = useCallback(
    (value: T) => {
      queued.current = { value };
      pending.add(flush);
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, DELAY);
    },
    [flush],
  );

  useEffect(() => () => void flush(), [flush]);
  return { queue, flush };
}
