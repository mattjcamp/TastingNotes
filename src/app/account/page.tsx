"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import ConfirmDelete from "@/components/ConfirmDelete";
import Header from "@/components/Header";
import { hasAccounts, useAccount } from "@/components/SyncProvider";
import { box, primary, small } from "@/components/ui";
import { deleteAccount, failure, storedUser, supabase } from "@/lib/sync/supabase";
import { flushSaves } from "@/lib/useAutosave";

const MIN_PASSWORD = 8;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const changes = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`;

export default function AccountPage() {
  const { user, resetting, otherOwner, linkError } = useAccount();
  return (
    <>
      <Header title="Account and sync" back={{ href: "/", label: "notebooks" }} />
      <main className="grid gap-8 p-4">
        {!hasAccounts ? (
          <p className="text-stone-600">This copy of the app isn&apos;t set up for accounts.</p>
        ) : user === undefined ? null : user && resetting ? (
          <NewPassword />
        ) : user && otherOwner ? (
          <OtherOwner email={user.email} />
        ) : user ? (
          <SignedIn email={user.email} />
        ) : (
          <>
            {linkError && (
              <p role="alert" className="text-red-700">
                That link didn&apos;t work: {linkError}. Ask for a new one below.
              </p>
            )}
            <SignIn />
          </>
        )}
      </main>
    </>
  );
}

// Runs a form's work, holding its button and showing what went wrong.
function useAttempt() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, attempt };
}

const Problem = ({ text }: { text: string | null }) =>
  text ? (
    <p role="alert" className="text-sm text-red-700">
      {text}
    </p>
  ) : null;

function Password({ isNew, value, onChange }: {
  isNew: boolean;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="grid gap-1 text-sm font-medium">
      {isNew ? `Password (${MIN_PASSWORD} characters or more)` : "Password"}
      <input
        type="password"
        required
        minLength={isNew ? MIN_PASSWORD : undefined}
        autoComplete={isNew ? "new-password" : "current-password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${box} text-base font-normal`}
      />
    </label>
  );
}

type Mode = "sign-up" | "sign-in" | "forgot";
const TITLES: Record<Mode, string> = {
  "sign-up": "Create an account",
  "sign-in": "Sign in",
  forgot: "Reset your password",
};

function SignIn() {
  const { info } = useAccount();
  // Notes that already belong to an account mean someone signed out here.
  const [mode, setMode] = useState<Mode | null>(null);
  const shown = mode ?? (info?.owner ? "sign-in" : "sign-up");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const { busy, error, attempt } = useAttempt();

  const go = (next: Mode) => {
    setMode(next);
    setSent(null);
  };

  const submit = () =>
    attempt(async () => {
      setSent(null);
      const auth = supabase().auth;
      const back = `${window.location.origin}/account`;
      if (shown === "sign-in") {
        const { error } = await auth.signInWithPassword({ email, password });
        if (error) throw failure(error);
      } else if (shown === "sign-up") {
        const { data, error } = await auth.signUp({
          email,
          password,
          options: { emailRedirectTo: back },
        });
        if (error) throw failure(error);
        if (!data.session)
          setSent(
            `We sent a link to ${email}. Open it to confirm your address, then come back here and sign in. If you already have an account, sign in instead.`,
          );
      } else {
        const { error } = await auth.resetPasswordForEmail(email, { redirectTo: back });
        if (error) throw failure(error);
        setSent(`If ${email} has an account, a link to choose a new password is on its way.`);
      }
    });

  const other = (next: Mode, label: string) => (
    <button type="button" className="font-medium text-rose-900" onClick={() => go(next)}>
      {label}
    </button>
  );

  return (
    <section>
      <h2 className="text-lg font-semibold">{TITLES[shown]}</h2>
      <p className="mb-4 mt-1 text-sm text-stone-600">
        {info?.owner
          ? "The notes on this device are from an account that's signed out. Sign in to it again to carry on syncing."
          : shown === "forgot"
            ? "We'll email you a link to choose a new one."
            : "An account keeps a private copy of your notes and photos, and the same notes on all your devices. It's optional, and everything still works without a connection. Notes already on this device are added to the account."}
      </p>
      <form
        className="grid max-w-sm gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="grid gap-1 text-sm font-medium">
          Email
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={`${box} text-base font-normal`}
          />
        </label>
        {shown !== "forgot" && (
          <Password isNew={shown === "sign-up"} value={password} onChange={setPassword} />
        )}
        <Problem text={error} />
        {sent && (
          <p role="status" className="rounded-xl bg-green-50 p-3 text-sm text-green-900">
            {sent}
            <span className="mt-2 block">
              It can take a few minutes. If it doesn&apos;t arrive, check your Spam folder.
            </span>
          </p>
        )}
        <button type="submit" disabled={busy} className={primary}>
          {busy ? "One moment…" : shown === "forgot" ? "Email me a link" : TITLES[shown]}
        </button>
      </form>
      <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {shown !== "sign-in" && other("sign-in", "I have an account")}
        {shown !== "sign-up" && other("sign-up", "Create an account")}
        {shown === "sign-in" && other("forgot", "Forgot your password?")}
        <Link href="/privacy" className="font-medium text-rose-900">
          Privacy
        </Link>
      </div>
    </section>
  );
}

function NewPassword() {
  const { doneResetting } = useAccount();
  const [password, setPassword] = useState("");
  const { busy, error, attempt } = useAttempt();
  return (
    <form
      className="grid max-w-sm gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void attempt(async () => {
          const { error } = await supabase().auth.updateUser({ password });
          if (error) throw failure(error);
          doneResetting();
        });
      }}
    >
      <h2 className="text-lg font-semibold">Choose a new password</h2>
      <Password isNew value={password} onChange={setPassword} />
      <Problem text={error} />
      <button type="submit" disabled={busy} className={primary}>
        Save password
      </button>
    </form>
  );
}

async function signOut() {
  // Only here. Other devices stay signed in. This works without a connection,
  // though it still reports that it couldn't tell the server.
  const { error } = await supabase().auth.signOut({ scope: "local" });
  if (error && storedUser()) throw failure(error);
}

function StatusLine() {
  const { status, info } = useAccount();
  const pending = info?.pending ?? 0;
  if (status.state === "syncing") {
    const { sending, photosLeft } = status.progress;
    if (sending) return <>Sending {changes(sending)}…</>;
    if (photosLeft) return <>Getting photos, {photosLeft} to go…</>;
    return <>Syncing…</>;
  }
  if (status.state === "offline")
    return (
      <>
        No connection right now.{" "}
        {pending > 0
          ? `${changes(pending)} will be sent when there is one.`
          : "Your notes are all here, and will sync when there is one."}
      </>
    );
  if (status.state === "error") return <span className="text-red-700">Sync didn&apos;t finish: {status.message}</span>;
  if (pending > 0) return <>{changes(pending)} waiting to be sent.</>;
  if (!info?.lastSynced) return <>Not synced yet.</>;
  return (
    <>
      Up to date. Last synced{" "}
      {new Date(info.lastSynced).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })}
      .
    </>
  );
}

function SignedIn({ email }: { email: string }) {
  const { status, info, syncNow, removeNotes } = useAccount();
  const confirm = useRef<HTMLDialogElement>(null);
  const { busy, error, attempt } = useAttempt();
  const pending = info?.pending ?? 0;

  return (
    <>
      <section>
        <h2 className="text-lg font-semibold">Sync</h2>
        <p className="mt-1 text-sm text-stone-600">Signed in as {email}</p>
        <p role="status" className="my-3">
          <StatusLine />
        </p>
        <button
          type="button"
          className={primary}
          disabled={status.state === "syncing"}
          onClick={async () => {
            await flushSaves().catch(() => {});
            await syncNow();
          }}
        >
          Sync now
        </button>
        <p className="mt-3 text-sm text-stone-600">
          This happens by itself whenever the app is open and there&apos;s a connection.
        </p>
      </section>
      <section>
        <h2 className="text-lg font-semibold">Sign out</h2>
        <p className="mb-3 mt-1 text-sm text-stone-600">
          You can keep the notes on this device, or remove them if it isn&apos;t yours.
          Either way they stay in your account.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} className={small} onClick={() => attempt(signOut)}>
            Sign out and keep notes here
          </button>
          <button
            type="button"
            disabled={busy}
            className={small}
            onClick={() => confirm.current?.showModal()}
          >
            Sign out and remove notes
          </button>
        </div>
        <Problem text={error} />
        <ConfirmDelete
          ref={confirm}
          question="Remove your notes from this device?"
          detail={
            pending > 0
              ? `${changes(pending)} made here haven't been sent to your account yet, and would be lost.`
              : "They stay in your account, and come back when you sign in."
          }
          action="Remove"
          onConfirm={() =>
            attempt(() => removeNotes(signOut))
          }
        />
      </section>
      <DeleteAccount email={email} />
    </>
  );
}

function DeleteAccount({ email }: { email: string }) {
  const { syncNow, leaveAccount } = useAccount();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const { busy, error, attempt } = useAttempt();

  const run = () =>
    attempt(async () => {
      // Asking for the password again keeps a borrowed phone from doing this.
      const { data, error } = await supabase().auth.signInWithPassword({ email, password });
      if (error) throw failure(error);
      await syncNow(); // the last chance to bring over anything made elsewhere
      await leaveAccount(async () => {
        await deleteAccount(data.user.id);
        await signOut();
      });
    });

  return (
    <section>
      <h2 className="text-lg font-semibold">Delete your account</h2>
      <p className="mb-3 mt-1 text-sm text-stone-600">
        This permanently deletes the account and its copy of your notes and photos. Notes on
        this device stay here. Your other devices stop syncing.
      </p>
      {!open ? (
        <button type="button" className={small} onClick={() => setOpen(true)}>
          Delete my account…
        </button>
      ) : (
        <form
          className="grid max-w-sm gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <Password isNew={false} value={password} onChange={setPassword} />
          <Problem text={error} />
          <div className="flex gap-2">
            <button type="button" disabled={busy} className={small} onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {busy ? "Deleting…" : "Delete account for good"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function OtherOwner({ email }: { email: string }) {
  const { info, removeNotes, syncNow } = useAccount();
  const confirm = useRef<HTMLDialogElement>(null);
  const { busy, error, attempt } = useAttempt();
  const pending = info?.pending ?? 0;
  return (
    <section>
      <h2 className="text-lg font-semibold">These notes are from another account</h2>
      <p className="mb-4 mt-1 text-sm text-stone-600">
        You&apos;re signed in as {email}, but the notes on this device belong to a different
        account, so nothing is syncing. To use this account here, remove them first.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          className={small}
          onClick={() => confirm.current?.showModal()}
        >
          Remove them and use this account
        </button>
        <button type="button" disabled={busy} className={small} onClick={() => attempt(signOut)}>
          Sign out
        </button>
        <Link href="/data" className={small}>
          Back them up first
        </Link>
      </div>
      <Problem text={error} />
      <ConfirmDelete
        ref={confirm}
        question="Remove the other account's notes from this device?"
        detail={
          pending > 0
            ? `${changes(pending)} haven't been sent to that account yet, and would be lost.`
            : "They stay in the account they came from."
        }
        action="Remove"
        onConfirm={() =>
          attempt(async () => {
            await removeNotes();
            await syncNow();
          })
        }
      />
    </section>
  );
}
