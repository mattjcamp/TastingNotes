"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSave } from "@/components/DbProvider";
import ConfirmDelete from "@/components/ConfirmDelete";
import Header, { headerAction, Missing } from "@/components/Header";
import { BytesImage } from "@/components/Photo";
import { call } from "@/lib/db/client";
import type { NoteSort } from "@/lib/db/types";
import { formatValue } from "@/lib/format";
import { useDb } from "@/lib/useDb";

export default function Page() {
  return (
    <Suspense>
      <NotebookPage />
    </Suspense>
  );
}

// Remembers a choice in the browser; it's only a convenience, so a browser
// that refuses is ignored.
function useRemembered(store: "localStorage" | "sessionStorage", key: string, initial: string) {
  const [value, setValue] = useState(() => {
    try {
      return window[store].getItem(key) ?? initial;
    } catch {
      return initial;
    }
  });
  const change = (next: string) => {
    setValue(next);
    try {
      window[store].setItem(key, next);
    } catch {}
  };
  return [value, change] as const;
}

function NotebookPage() {
  const id = useSearchParams().get("id") ?? "";
  return <NotebookView key={id} id={id} />;
}

function NotebookView({ id }: { id: string }) {
  const router = useRouter();
  const save = useSave();
  const [search, setSearch] = useRemembered("sessionStorage", `search:${id}`, "");
  const [savedSort, setSort] = useRemembered("localStorage", `sort:${id}`, "newest");
  const [busy, setBusy] = useState(false);
  const confirm = useRef<HTMLDialogElement>(null);

  const { data: notebook } = useDb(() => call("getNotebook", id), [id]);
  const hasRating = notebook?.sections.some((s) =>
    s.fields.some((f) => f.type === "stars" || f.type === "points100"),
  );
  const sort = (["title", "rating"].includes(savedSort) ? savedSort : "newest") as NoteSort;
  const { data: notes, error } = useDb(
    () => call("listNotes", id, { search, sort }),
    [id, search, sort],
  );

  useEffect(() => {
    // Tidying up; nothing on this screen depends on it.
    call("deleteEmptyNotes", id).catch(() => {});
  }, [id]);

  if (notebook === null) return <Missing what="notebook" />;

  async function addNote() {
    setBusy(true);
    const creating = call("createNote", id);
    if (await save(creating)) router.push(`/note/edit?id=${await creating}`);
    else setBusy(false);
  }

  return (
    <>
      <Header title={notebook?.name ?? ""} back={{ href: "/", label: "notebooks" }}>
        <button type="button" onClick={addNote} disabled={busy || !notebook} className={headerAction}>
          + Note
        </button>
      </Header>
      <main className="p-4">
        <div className="mb-4 flex gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${notebook?.name ?? ""}`}
            aria-label="Search notes"
            className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2"
          />
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            aria-label="Sort notes"
            className="rounded-lg border border-stone-300 bg-white px-2 py-2 text-sm"
          >
            <option value="newest">Newest</option>
            <option value="title">Name</option>
            {hasRating && <option value="rating">Rating</option>}
          </select>
        </div>

        {error && <p className="text-red-700">{error}</p>}
        {notes?.length === 0 && (
          <p className="py-8 text-center text-stone-500">
            {search.trim() ? "No notes match your search." : "No notes yet."}
          </p>
        )}
        <ul className="grid gap-2">
          {notes?.map((n) => (
            <li key={n.id}>
              <Link
                href={`/note?id=${n.id}`}
                className="flex gap-3 rounded-xl border border-stone-200 bg-white p-3 hover:border-rose-300"
              >
                {n.thumb ? (
                  <BytesImage
                    bytes={n.thumb}
                    alt=""
                    className="h-20 w-15 shrink-0 rounded-lg object-cover"
                  />
                ) : (
                  <span
                    aria-hidden
                    className="flex h-20 w-15 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-2xl"
                  >
                    {notebook?.icon}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{n.title || "Untitled"}</span>
                  {n.details.map((d, i) => (
                    <span
                      key={i}
                      className={`block truncate text-sm ${
                        d.type === "stars" ? "text-amber-600" : "text-stone-600"
                      }`}
                    >
                      {formatValue(d.type, d.text, d.number)}
                    </span>
                  ))}
                </span>
              </Link>
            </li>
          ))}
        </ul>

        {notebook && (
          <button
            type="button"
            onClick={() => confirm.current?.showModal()}
            className="mx-auto mt-10 block rounded-lg px-3 py-2 text-sm text-red-700"
          >
            Delete this notebook
          </button>
        )}
      </main>
      <ConfirmDelete
        ref={confirm}
        question={`Delete “${notebook?.name}” and every note in it?`}
        onConfirm={async () => {
          if (await save(call("deleteNotebook", id))) router.replace("/");
        }}
      />
    </>
  );
}
