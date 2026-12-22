"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { call, closeDatabase, openDatabase } from "@/lib/db/client";
import { flushSaves } from "@/lib/useAutosave";

// Opens the database and holds the app back until it's ready.
//
// Only one window can have the database open, so windows take turns: whoever
// holds the lock has it, and "Use it here" asks them to let go.
type Status =
  | { state: "opening" }
  | { state: "ready"; persistent: boolean }
  | { state: "elsewhere" }
  | { state: "failed"; message: string };

const LOCK = "tasting-notes-db";
const CHANNEL = "tasting-notes-db";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Resolves with a release function, or null if another window kept the lock.
function takeLock(waitMs: number): Promise<(() => void) | null> {
  if (!navigator.locks) return Promise.resolve(() => {});
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(
        LOCK,
        { signal: AbortSignal.timeout(waitMs) },
        () => new Promise<void>((release) => resolve(release)),
      )
      .catch((e) =>
        ["TimeoutError", "AbortError"].includes(e?.name) ? resolve(null) : reject(e),
      );
  });
}

const SaveContext = createContext<(work: Promise<unknown>) => Promise<boolean>>(
  async () => false,
);

// Reports a failed save on screen. Resolves to whether it worked.
export const useSave = () => useContext(SaveContext);

export function DbProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>({ state: "opening" });
  const [saveError, setSaveError] = useState<string | null>(null);
  const release = useRef<(() => void) | null>(null);
  const started = useRef(false);

  const open = useCallback(async (waitMs: number) => {
    setStatus({ state: "opening" });
    try {
      const lock = await takeLock(waitMs);
      if (!lock) return setStatus({ state: "elsewhere" });
      release.current = lock;
      const { persistent } = await openDatabase();
      setStatus({ state: "ready", persistent });
    } catch (e) {
      closeDatabase();
      release.current?.();
      release.current = null;
      setStatus({ state: "failed", message: message(e) });
    }
  }, []);

  useEffect(() => {
    if (!started.current) {
      started.current = true;
      void open(1500); // long enough for a reload to let go of its own lock
    }
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = async () => {
      if (!release.current) return;
      const letGo = release.current;
      release.current = null;
      await flushSaves().catch(() => {});
      await call("listNotebooks").catch(() => {}); // everything before it is done
      closeDatabase();
      setStatus({ state: "elsewhere" });
      letGo();
    };
    return () => channel.close();
  }, [open]);

  const save = useCallback(async (work: Promise<unknown>) => {
    try {
      await work;
      setSaveError(null);
      return true;
    } catch (e) {
      setSaveError(message(e));
      return false;
    }
  }, []);

  if (status.state === "opening")
    return <p className="p-8 text-center text-stone-500">Opening your notes…</p>;

  if (status.state === "elsewhere")
    return (
      <Notice title="Your notes are open in another window">
        <button
          className="rounded-lg bg-rose-900 px-4 py-2 font-medium text-white"
          onClick={() => {
            const channel = new BroadcastChannel(CHANNEL);
            channel.postMessage("let-go");
            channel.close();
            void open(5000);
          }}
        >
          Use them here
        </button>
      </Notice>
    );

  if (status.state === "failed")
    return (
      <Notice title="Your notes couldn't be opened">
        <p className="mb-4 text-sm text-stone-600">{status.message}</p>
        <button
          className="rounded-lg bg-rose-900 px-4 py-2 font-medium text-white"
          onClick={() => window.location.reload()}
        >
          Try again
        </button>
      </Notice>
    );

  return (
    <SaveContext.Provider value={save}>
      {!status.persistent && (
        <p className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
          This browser window can&apos;t keep notes. You can look around, but
          anything you add is lost when you close it.
        </p>
      )}
      {saveError && (
        <p
          role="alert"
          className="sticky top-0 z-30 bg-red-700 px-4 py-2 text-center text-sm text-white"
        >
          That change wasn&apos;t saved: {saveError}
        </p>
      )}
      {children}
    </SaveContext.Provider>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="p-8 text-center">
      <h1 className="mb-4 text-lg font-semibold">{title}</h1>
      {children}
    </main>
  );
}
