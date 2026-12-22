"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useRef } from "react";
import ConfirmDelete from "@/components/ConfirmDelete";
import { useSave } from "@/components/DbProvider";
import Header, { headerAction, Missing } from "@/components/Header";
import { StoredPhoto } from "@/components/Photo";
import { call } from "@/lib/db/client";
import type { Field, FieldValue } from "@/lib/db/types";
import { formatValue, safeUrl } from "@/lib/format";
import { useNote } from "@/lib/useNote";

export default function Page() {
  return (
    <Suspense>
      <NotePage />
    </Suspense>
  );
}

function NotePage() {
  const router = useRouter();
  const save = useSave();
  const confirm = useRef<HTMLDialogElement>(null);
  const { data, error } = useNote();

  if (error) return <p className="p-4 text-red-700">{error}</p>;
  if (data === undefined) return null;
  if (data === null) return <Missing what="note" />;
  const { note, notebook } = data;
  const list = `/notebook?id=${notebook.id}`;

  // Only what's been filled in. A short text title is already in the header.
  const sections = notebook.sections
    .map((s) => ({
      ...s,
      shown: s.fields.flatMap((f) => {
        if (f.id === notebook.summary.title && f.type === "text") return [];
        const body = renderValue(f, note.values[f.id]);
        return body ? [{ field: f, body }] : [];
      }),
    }))
    .filter((s) => s.shown.length > 0);

  return (
    <>
      <Header title={note.title || "Untitled"} back={{ href: list, label: notebook.name }}>
        <Link href={`/note/edit?id=${note.id}`} className={headerAction}>
          Edit
        </Link>
      </Header>
      <main className="p-4">
        {sections.length === 0 && (
          <p className="py-8 text-center text-stone-500">Nothing else in this note yet.</p>
        )}
        {sections.map((s) => (
          <section key={s.id} className="mb-6">
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-rose-900">
              {s.name}
            </h2>
            <dl className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white px-4">
              {s.shown.map(({ field, body }) => (
                <div key={field.id} className="py-3">
                  <dt className="text-sm text-stone-500">{field.title}</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap break-words">{body}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <button
          type="button"
          onClick={() => confirm.current?.showModal()}
          className="mx-auto mt-6 block rounded-lg px-3 py-2 text-sm text-red-700"
        >
          Delete this note
        </button>
      </main>
      <ConfirmDelete
        ref={confirm}
        question={`Delete “${note.title || "Untitled"}”?`}
        onConfirm={async () => {
          if (await save(call("deleteNote", note.id))) router.replace(list);
        }}
      />
    </>
  );
}

function renderValue(field: Field, value: FieldValue | undefined): React.ReactNode {
  if (!value) return null;
  if (field.type === "photo")
    return value.photoId && <StoredPhoto id={value.photoId} alt={field.title} />;
  if (field.type === "list")
    return field.options
      .filter((o) => value.optionIds.includes(o.id))
      .map((o) => o.label)
      .join(", ");
  const text = formatValue(field.type, value.text, value.number);
  if (field.type === "stars" && text)
    return (
      <span className="text-2xl text-amber-500" aria-label={`${value.number} out of 5 stars`}>
        {text}
      </span>
    );
  const url = field.type === "link" && text ? safeUrl(text) : null;
  if (url)
    return (
      <a href={url} target="_blank" rel="noreferrer" className="text-rose-900 underline">
        {text}
      </a>
    );
  return text;
}
