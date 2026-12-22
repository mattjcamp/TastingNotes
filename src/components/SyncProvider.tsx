"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { call, dbEvents } from "@/lib/db/client";
import type { SyncInfo } from "@/lib/db/sync";
import { isOffline, syncOnce, type Local, type Progress } from "@/lib/sync/engine";
import type { User } from "@/lib/sync/supabase";
import { flushSaves } from "@/lib/useAutosave";

// Whether this copy of the app has accounts at all. Without them it's the same
// app, on this device only.
export const hasAccounts = !!(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

export type SyncStatus =
  | { state: "idle" | "offline" }
  | { state: "syncing"; progress: Progress }
  | { state: "error"; message: string };

type Account = {
  user: User | null | undefined; // undefined until it's known
  info: SyncInfo | null;
  status: SyncStatus;
  // Signed in, but the notes here belong to someone else's account.
  otherOwner: boolean;
  // Arrived from a "reset your password" email.
  resetting: boolean;
  doneResetting: () => void;
  linkError: string | null;
  syncNow: () => Promise<void>;
  // `then` runs before any more syncing.
  removeNotes: (then?: () => Promise<void>) => Promise<void>;
  // Runs `work`, which deletes the account, and keeps the notes on this device.
  leaveAccount: (work: () => Promise<void>) => Promise<void>;
};

const AccountContext = createContext<Account>({
  user: null,
  info: null,
  status: { state: "idle" },
  otherOwner: false,
  resetting: false,
  doneResetting: () => {},
  linkError: null,
  syncNow: async () => {},
  removeNotes: async () => {},
  leaveAccount: async () => {},
});
export const useAccount = () => useContext(AccountContext);

const AFTER_WRITING = 2000;
const EVERY = 60_000;

const local: Local = {
  info: () => call("syncInfo"),
  claim: (owner) => call("syncClaim", owner),
  apply: (owner, changes, cursor) => call("syncApply", owner, changes, cursor),
  outbox: (owner, limit) => call("syncOutbox", owner, limit),
  sent: (rows) => call("syncSent", rows),
  finished: () => call("syncFinished"),
  photo: (id) => call("getPhoto", id),
  missingPhotos: () => call("syncMissingPhotos"),
  savePhoto: (id, bytes) => call("syncSavePhoto", id, bytes),
};

export default function SyncProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null | undefined>(hasAccounts ? undefined : null);
  const [info, setInfo] = useState<SyncInfo | null>(null);
  const [status, setStatus] = useState<SyncStatus>({ state: "idle" });
  const [resetting, setResetting] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const current = useRef<string | null>(null); // the signed-in user's id
  const mounted = useRef(true);
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);

  const refresh = useCallback(async () => {
    const next = await call("syncInfo").catch(() => null);
    if (next && mounted.current) setInfo(next);
    return next;
  }, []);

  // Who is signed in.
  useEffect(() => {
    if (!hasAccounts) return;
    mounted.current = true;
    void refresh();
    const linkProblem = new URLSearchParams(window.location.hash.slice(1)).get(
      "error_description",
    );
    if (linkProblem) {
      setLinkError(linkProblem);
      router.replace("/account");
    }

    let unsubscribe = () => {};
    import("@/lib/sync/supabase").then(
      ({ supabase, storedUser }) => {
        if (!mounted.current) return;
        const { data } = supabase().auth.onAuthStateChange((event, session) => {
          const next = session?.user
            ? { id: session.user.id, email: session.user.email ?? "" }
            : event === "SIGNED_OUT"
              ? null
              : storedUser();
          current.current = next?.id ?? null;
          setUser((u) => (u && next && u.id === next.id && u.email === next.email ? u : next));
          if (event === "PASSWORD_RECOVERY") {
            setResetting(true);
            router.push("/account");
          }
        });
        unsubscribe = () => data.subscription.unsubscribe();
      },
      () => mounted.current && setUser(null),
    );
    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, [refresh, router]);

  const syncNow = useCallback((): Promise<void> => {
    if (running.current) {
      again.current = true;
      return running.current;
    }
    const round = async () => {
      const owner = current.current;
      if (!owner) return;
      const before = await refresh();
      if (!before || (before.owner && before.owner !== owner)) return;

      setStatus({ state: "syncing", progress: {} });
      // Redraw now and then rather than for each photo that arrives.
      let redraw: ReturnType<typeof setTimeout> | undefined;
      const changed = () => {
        redraw ??= setTimeout(() => {
          redraw = undefined;
          dbEvents.dispatchEvent(new Event("synced"));
        }, 300);
      };
      try {
        const { accountRemote } = await import("@/lib/sync/remote");
        await syncOnce({
          owner,
          local,
          remote: accountRemote(owner),
          onChange: changed,
          onProgress: (progress) => mounted.current && setStatus({ state: "syncing", progress }),
          stopped: () => !mounted.current || current.current !== owner,
        });
        if (mounted.current) setStatus({ state: "idle" });
      } catch (e) {
        if (mounted.current)
          setStatus(
            isOffline(e)
              ? { state: "offline" }
              : { state: "error", message: e instanceof Error ? e.message : String(e) },
          );
      }
      await refresh();
    };
    running.current = (async () => {
      do {
        again.current = false;
        await round();
      } while (again.current && mounted.current);
    })().finally(() => {
      running.current = null;
    });
    return running.current;
  }, [refresh]);

  // When to sync.
  const signedIn = user?.id;
  useEffect(() => {
    if (!hasAccounts) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = () => void (signedIn && syncNow());
    const onWritten = () => {
      clearTimeout(timer);
      timer = setTimeout(signedIn ? go : refresh, AFTER_WRITING);
    };
    const onVisibility = async () => {
      if (document.visibilityState === "hidden") await flushSaves().catch(() => {});
      go();
    };
    const every = setInterval(() => document.visibilityState === "visible" && go(), EVERY);
    dbEvents.addEventListener("written", onWritten);
    window.addEventListener("online", go);
    document.addEventListener("visibilitychange", onVisibility);
    go();
    return () => {
      clearTimeout(timer);
      clearInterval(every);
      dbEvents.removeEventListener("written", onWritten);
      window.removeEventListener("online", go);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [signedIn, syncNow, refresh]);

  // The notes go first, so that being signed out always means they're gone, even
  // if the app is closed partway.
  const removeNotes = useCallback(
    async (then?: () => Promise<void>) => {
      const signedInAs = current.current;
      current.current = null; // stops a sync that's running, or about to
      try {
        await running.current;
        await call("syncErase");
        await then?.();
      } finally {
        current.current ??= then ? null : signedInAs;
        await refresh();
        dbEvents.dispatchEvent(new Event("synced"));
      }
    },
    [refresh],
  );

  const leaveAccount = useCallback(
    async (work: () => Promise<void>) => {
      const signedInAs = current.current;
      current.current = null; // or a sync could put photos back
      try {
        await running.current;
        await work();
      } catch (e) {
        current.current ??= signedInAs;
        throw e;
      }
      await call("syncRelease");
      await refresh();
    },
    [refresh],
  );

  const value = useMemo<Account>(
    () => ({
      user,
      info,
      status,
      otherOwner: !!(user && info?.owner && info.owner !== user.id),
      resetting,
      doneResetting: () => setResetting(false),
      linkError,
      syncNow,
      removeNotes,
      leaveAccount,
    }),
    [user, info, status, resetting, linkError, syncNow, removeNotes, leaveAccount],
  );
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}
