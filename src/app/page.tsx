"use client";

import Link from "next/link";
import { useState } from "react";
import Header, { headerAction } from "@/components/Header";
import SafariHint from "@/components/SafariHint";
import { MoveButtons } from "@/components/ui";
import { useSave } from "@/components/DbProvider";
import { hasAccounts, useAccount } from "@/components/SyncProvider";
import { StarterPicker } from "@/components/StarterPicker";
import { call } from "@/lib/db/client";
import { useDb } from "@/lib/useDb";

const link = "block w-fit rounded-lg px-3 py-2 text-sm font-medium text-rose-900";

export default function HomePage() {
  const save = useSave();
  const [arranging, setArranging] = useState(false);
  const { user, info, status, otherOwner } = useAccount();
  const firstSync = !!user && !info?.lastSynced && status.state === "syncing";
  const { data: notebooks, error, reload } = useDb(() => call("listNotebooks"), []);

  return (
    <>
      <Header title="Tasting Notes">
        {!!notebooks?.length && (
          <Link href="/notebook/new" className={headerAction}>
            + Notebook
          </Link>
        )}
      </Header>
      <main className="p-4">
        {error && <p className="text-red-700">{error}</p>}
        {hasAccounts && user && (otherOwner || status.state === "error") && (
          <Link
            href="/account"
            className="mb-4 block rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900"
          >
            Your notes aren&apos;t syncing. <span className="font-medium underline">See why</span>
          </Link>
        )}
        {notebooks && <SafariHint />}
        {notebooks?.length === 0 && firstSync && (
          <p className="p-4 text-center text-stone-500">Getting your notes…</p>
        )}
        {notebooks?.length === 0 && !firstSync && (
          <>
            <h2 className="text-lg font-semibold">What do you want to take notes on?</h2>
            <p className="mb-4 mt-1 text-sm text-stone-600">
              Pick a notebook to start with. Your notes stay on this device, and
              you don&apos;t need an account or a connection.
            </p>
            <StarterPicker />
            <Link href="/data" className={`${link} mx-auto mt-6`}>
              Import from the iPhone app or a backup
            </Link>
            {hasAccounts && (
              <Link href="/account" className={`${link} mx-auto`}>
                {user ? "Account and sync" : "Sign in to get your notes"}
              </Link>
            )}
          </>
        )}
        {!!notebooks?.length && (
          <>
            <ul className="grid grid-cols-1 gap-2">
              {notebooks.map((n, i) => (
                <li
                  key={n.id}
                  className="flex items-center rounded-xl border border-stone-200 bg-white pr-2 hover:border-rose-300"
                >
                  <Link
                    href={`/notebook?id=${n.id}`}
                    className="flex min-w-0 flex-1 items-center gap-4 p-4 pr-2"
                  >
                    <span aria-hidden className="text-3xl">
                      {n.icon}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">{n.name}</span>
                    {!arranging && (
                      <span className="text-sm text-stone-500">
                        {n.noteCount} {n.noteCount === 1 ? "note" : "notes"}
                      </span>
                    )}
                  </Link>
                  {arranging && (
                    <MoveButtons
                      name={n.name}
                      up={i > 0}
                      down={i < notebooks.length - 1}
                      onMove={async (by) => {
                        await save(call("moveNotebook", n.id, by));
                        reload();
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-wrap justify-center gap-x-4">
              {notebooks.length > 1 && (
                <button type="button" className={link} onClick={() => setArranging((a) => !a)}>
                  {arranging ? "Done arranging" : "Rearrange"}
                </button>
              )}
              <Link href="/data" className={link}>
                Back up or import
              </Link>
              {hasAccounts && (
                <Link href="/account" className={link}>
                  {user ? "Account and sync" : "Sync across devices"}
                </Link>
              )}
            </div>
          </>
        )}
        {notebooks && (
          <Link href="/privacy" className="mx-auto mt-4 block w-fit px-3 py-2 text-sm text-stone-500">
            Privacy
          </Link>
        )}
      </main>
    </>
  );
}
