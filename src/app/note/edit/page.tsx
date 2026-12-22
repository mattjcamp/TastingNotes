"use client";

import { useRouter } from "next/navigation";
import { Suspense } from "react";
import FieldEditor from "@/components/FieldEditor";
import Header, { headerAction, Missing } from "@/components/Header";
import { call } from "@/lib/db/client";
import { flushSaves } from "@/lib/useAutosave";
import { useNote } from "@/lib/useNote";

export default function Page() {
  return (
    <Suspense>
      <EditNotePage />
    </Suspense>
  );
}

function EditNotePage() {
  const router = useRouter();
  const { data, error } = useNote();

  if (error) return <p className="p-4 text-red-700">{error}</p>;
  if (data === undefined) return null;
  if (data === null) return <Missing what="note" />;
  const { note, notebook } = data;
  const list = `/notebook?id=${notebook.id}`;

  async function done() {
    await flushSaves();
    // A note with nothing in it is dropped, so there's nothing to show.
    await call("deleteEmptyNotes", notebook.id).catch(() => {});
    const kept = await call("getNote", note.id).catch(() => null);
    router.replace(kept ? `/note?id=${note.id}` : list);
  }

  return (
    <>
      <Header title={note.title || "New note"} back={{ href: list, label: notebook.name }}>
        <button type="button" onClick={done} className={headerAction}>
          Done
        </button>
      </Header>
      <main className="p-4">
        {notebook.sections.map((s) => (
          <section key={s.id} className="mb-8">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-rose-900">
              {s.name}
            </h2>
            <div className="grid gap-4">
              {s.fields.map((f) => (
                <FieldEditor
                  key={`${note.id}:${f.id}`}
                  noteId={note.id}
                  field={f}
                  value={note.values[f.id]}
                />
              ))}
            </div>
          </section>
        ))}
        <p className="text-center text-sm text-stone-500">
          Changes are saved as you make them.
        </p>
      </main>
    </>
  );
}
