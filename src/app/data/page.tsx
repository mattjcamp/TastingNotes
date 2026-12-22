"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import Header from "@/components/Header";
import { primary, small } from "@/components/ui";
import { call } from "@/lib/db/client";
import type { ImportPreview, ImportResult } from "@/lib/db/types";
import { today } from "@/lib/format";
import { saveFile } from "@/lib/saveFile";

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function DataPage() {
  return (
    <>
      <Header title="Back up and import" back={{ href: "/", label: "notebooks" }} />
      <main className="grid gap-10 p-4">
        <Backup />
        <Import />
      </main>
    </>
  );
}

function Backup() {
  const [state, setState] = useState<{ busy?: boolean; done?: boolean; error?: string }>({});

  async function backUp() {
    setState({ busy: true });
    try {
      const bytes = await call("exportBackup");
      setState({ done: await saveFile(bytes, `tasting-notes-${today()}.sqlite3`) });
    } catch (e) {
      setState({ error: message(e) });
    }
  }

  return (
    <section>
      <h2 className="text-lg font-semibold">Back up</h2>
      <p className="mb-3 mt-1 text-sm text-stone-600">
        Save a copy of every notebook, note and photo as one file. Your notes are
        only on this device, so keep the file somewhere else. Anyone who has it
        can read your notes.
      </p>
      <button type="button" onClick={backUp} disabled={state.busy} className={primary}>
        {state.busy ? "Preparing…" : "Save a backup"}
      </button>
      {state.done && <p className="mt-2 text-sm text-green-800">Backup saved.</p>}
      {state.error && <p className="mt-2 text-sm text-red-700">{state.error}</p>}
    </section>
  );
}

function Import() {
  const input = useRef<HTMLInputElement>(null);
  const bytes = useRef<Uint8Array | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<ImportResult | null>(null);

  async function attempt(label: string, work: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  }

  const choose = (file: File) =>
    attempt("Reading the file…", async () => {
      setPreview(null);
      setResult(null);
      bytes.current = new Uint8Array(await file.arrayBuffer());
      const p = await call("previewFile", bytes.current);
      setPreview(p);
      // Importing an iPhone notebook twice would make a second copy, so ones
      // that look like they're here already start unticked. A backup can't.
      setChosen(
        new Set(p.notebooks.filter((n) => p.kind === "backup" || !n.exists).map((n) => n.key)),
      );
    });

  const run = () =>
    attempt("Importing…", async () => {
      setResult(await call("importFile", bytes.current!, [...chosen]));
      setPreview(null);
      bytes.current = null;
    });

  return (
    <section>
      <h2 className="text-lg font-semibold">Import</h2>
      <p className="mb-3 mt-1 text-sm text-stone-600">
        Bring in a backup, or a <code>paddb.sql</code> file from the original iPhone
        app. You can choose which notebooks to add, and nothing you already have is
        removed.
      </p>
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={!!busy}
        className={preview ? small : primary}
      >
        {busy ?? (preview ? "Choose a different file" : "Choose a file")}
      </button>
      {/* No `accept`: phones grey out file types they don't recognise. */}
      <input
        ref={input}
        type="file"
        aria-label="File to import"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void choose(file);
        }}
      />
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}

      {preview?.notebooks.length === 0 && (
        <p className="mt-4 text-stone-600">That file has no notebooks in it.</p>
      )}
      {!!preview?.notebooks.length && (
        <div className="mt-4">
          <ul className="mb-4 rounded-xl border border-stone-200 bg-white">
            {preview.notebooks.map((n) => (
              <li key={n.key} className="border-b border-stone-100 last:border-0">
                <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-rose-900"
                    checked={chosen.has(n.key)}
                    onChange={(e) => {
                      const next = new Set(chosen);
                      if (e.target.checked) next.add(n.key);
                      else next.delete(n.key);
                      setChosen(next);
                    }}
                  />
                  <span aria-hidden>{n.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{n.name}</span>
                    {n.exists && (
                      <span className="block text-sm text-amber-800">
                        {preview.kind === "backup"
                          ? "Already here. Adds back anything deleted."
                          : "You have a notebook with this name. This would add another."}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-sm text-stone-500">
                    {count(n.noteCount, "note")}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={run}
            disabled={!!busy || chosen.size === 0}
            className={primary}
          >
            {preview.kind === "backup" ? "Restore" : "Import"} {count(chosen.size, "notebook")}
          </button>
        </div>
      )}

      {result && (
        <div className="mt-4 rounded-xl bg-green-50 p-4 text-green-900">
          <p className="font-medium">
            Added {count(result.notes, "note")} and {count(result.photos, "photo")} from{" "}
            {count(result.notebooks, "notebook")}.
          </p>
          {result.skipped > 0 && (
            <p className="mt-1 text-sm">
              Left out {count(result.skipped, "leftover")} that the old app no longer
              showed, such as text in a field later changed to a photo.
            </p>
          )}
          <Link href="/" className="mt-2 inline-block font-medium underline">
            See your notebooks
          </Link>
        </div>
      )}
    </section>
  );
}
