"use client";

import Link from "next/link";
import Header, { headerAction } from "@/components/Header";
import { StarterPicker } from "@/components/StarterPicker";
import { call } from "@/lib/db/client";
import { useDb } from "@/lib/useDb";

export default function HomePage() {
  const { data: notebooks, error } = useDb(() => call("listNotebooks"), []);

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
        {notebooks?.length === 0 && (
          <>
            <h2 className="text-lg font-semibold">What do you want to take notes on?</h2>
            <p className="mb-4 mt-1 text-sm text-stone-600">
              Pick a notebook to start with. Your notes stay on this device, and
              you don&apos;t need an account or a connection.
            </p>
            <StarterPicker />
          </>
        )}
        {!!notebooks?.length && (
          <ul className="grid gap-2">
            {notebooks.map((n) => (
              <li key={n.id}>
                <Link
                  href={`/notebook?id=${n.id}`}
                  className="flex items-center gap-4 rounded-xl border border-stone-200 bg-white p-4 hover:border-rose-300"
                >
                  <span aria-hidden className="text-3xl">
                    {n.icon}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{n.name}</span>
                  <span className="text-sm text-stone-500">
                    {n.noteCount} {n.noteCount === 1 ? "note" : "notes"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
