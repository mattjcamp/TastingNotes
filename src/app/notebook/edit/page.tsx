"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import ConfirmDelete from "@/components/ConfirmDelete";
import { useSave } from "@/components/DbProvider";
import FieldSheet, { NewFieldSheet } from "@/components/FieldSheet";
import Header, { headerAction, Missing } from "@/components/Header";
import { box, MoveButtons, NameInput, Sheet, small } from "@/components/ui";
import { call } from "@/lib/db/client";
import type { Notebook, Section, SummarySlot } from "@/lib/db/types";
import { typeLabel } from "@/lib/fieldTypes";
import { flushSaves } from "@/lib/useAutosave";
import { useDb } from "@/lib/useDb";

export default function Page() {
  return (
    <Suspense>
      <EditNotebookPage />
    </Suspense>
  );
}

const ICONS = [
  ..."🍷🍾🍺🥃🍸🍶☕🍵🧃💧🧀🍫🍯🌮🍞🍕🍔🍣🍜🍦🍎🍇🫒🥩🐟🌿💨📓📝📚🎬🎵🌍⛺🚲🐾💡⭐",
];

const SLOTS: { slot: SummarySlot; label: string }[] = [
  { slot: "title", label: "Title" },
  { slot: "photo", label: "Photo" },
  { slot: "detail1", label: "First line" },
  { slot: "detail2", label: "Second line" },
  { slot: "detail3", label: "Third line" },
];

const heading = "mb-2 text-sm font-semibold uppercase tracking-wide text-rose-900";

function EditNotebookPage() {
  const id = useSearchParams().get("id") ?? "";
  const { data: notebook, error, reload } = useDb(() => call("getNotebook", id), [id]);
  if (error) return <p className="p-4 text-red-700">{error}</p>;
  if (notebook === undefined) return null;
  if (notebook === null) return <Missing what="notebook" />;
  return <Editor notebook={notebook} reload={reload} />;
}

function Editor({ notebook, reload }: { notebook: Notebook; reload: () => void }) {
  const router = useRouter();
  const save = useSave();
  const confirmNotebook = useRef<HTMLDialogElement>(null);
  const confirmSection = useRef<HTMLDialogElement>(null);
  const [openField, setOpenField] = useState<string | null>(null);
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [pickingIcon, setPickingIcon] = useState(false);
  const [doomed, setDoomed] = useState<{ section: Section; notes: number } | null>(null);

  const { sections } = notebook;
  const fields = sections.flatMap((s) => s.fields);
  const field = fields.find((f) => f.id === openField);
  const back = `/notebook?id=${notebook.id}`;
  const change = async (work: Promise<unknown>) => {
    await save(work);
    reload();
  };

  async function askDeleteSection(section: Section) {
    const counting = call("countNotesUsing", { sectionId: section.id });
    if (!(await save(counting))) return;
    setDoomed({ section, notes: await counting });
    confirmSection.current?.showModal();
  }

  return (
    <>
      <Header title="Customize notebook" back={{ href: back, label: notebook.name }}>
        <button
          type="button"
          className={headerAction}
          onClick={async () => {
            await flushSaves();
            router.replace(back);
          }}
        >
          Done
        </button>
      </Header>
      <main className="p-4">
        <div className="mb-8 flex gap-2">
          <button
            type="button"
            aria-label="Change icon"
            onClick={() => setPickingIcon(true)}
            className="shrink-0 rounded-lg border border-stone-300 bg-white px-3 text-2xl"
          >
            {notebook.icon}
          </button>
          <NameInput
            label="Notebook name"
            value={notebook.name}
            onSave={(name) => save(call("renameNotebook", notebook.id, name))}
            className="font-medium"
          />
        </div>

        {sections.map((s, si) => (
          <section key={s.id} className="mb-6 rounded-xl border border-stone-200 bg-white">
            <div className="flex items-center gap-1 border-b border-stone-200 p-2">
              <NameInput
                label="Section name"
                value={s.name}
                onSave={(name) => save(call("renameSection", s.id, name))}
                className="font-semibold"
              />
              <MoveButtons
                name={`section ${s.name}`}
                up={si > 0}
                down={si < sections.length - 1}
                onMove={(by) => change(call("moveSection", s.id, by))}
              />
            </div>
            <ul>
              {s.fields.map((f, fi) => (
                <li key={f.id} className="flex items-center border-b border-stone-100 pr-2">
                  <button
                    type="button"
                    onClick={() => setOpenField(f.id)}
                    className="min-w-0 flex-1 px-4 py-2.5 text-left hover:bg-stone-50"
                  >
                    <span className="block truncate">{f.title}</span>
                    <span className="block text-sm text-stone-500">{typeLabel(f.type)}</span>
                  </button>
                  <MoveButtons
                    name={f.title}
                    up={si > 0 || fi > 0}
                    down={si < sections.length - 1 || fi < s.fields.length - 1}
                    onMove={(by) => change(call("moveField", f.id, by))}
                  />
                </li>
              ))}
            </ul>
            <div className="flex justify-between p-2">
              <button
                type="button"
                className="rounded-lg px-2 py-2 text-sm font-medium text-rose-900"
                onClick={() => setAddingTo(s.id)}
              >
                + Add a field
              </button>
              <button
                type="button"
                className="rounded-lg px-2 py-2 text-sm text-red-700"
                onClick={() => askDeleteSection(s)}
              >
                Delete section
              </button>
            </div>
          </section>
        ))}
        <button
          type="button"
          className={small}
          onClick={() => change(call("addSection", notebook.id, "New section"))}
        >
          + Add a section
        </button>

        <h2 className={`${heading} mt-10`}>In the list of notes</h2>
        <p className="mb-3 text-sm text-stone-600">
          Choose what each note shows in the notebook&apos;s list.
        </p>
        <div className="grid gap-3">
          {SLOTS.map(({ slot, label }) => (
            <label key={slot} className="flex items-center gap-3">
              <span className="w-28 shrink-0 text-sm text-stone-600">{label}</span>
              <select
                className={box}
                value={notebook.summary[slot] ?? ""}
                onChange={(e) =>
                  change(call("setSummaryField", notebook.id, slot, e.target.value || null))
                }
              >
                <option value="">Nothing</option>
                {fields
                  .filter((f) => (f.type === "photo") === (slot === "photo"))
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.title}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </div>

        <button
          type="button"
          onClick={() => confirmNotebook.current?.showModal()}
          className="mx-auto mt-10 block rounded-lg px-3 py-2 text-sm text-red-700"
        >
          Delete this notebook
        </button>
      </main>

      {pickingIcon && (
        <Sheet title="Icon" onClose={() => setPickingIcon(false)}>
          <div className="grid grid-cols-6 gap-1">
            {ICONS.map((icon) => (
              <button
                key={icon}
                type="button"
                aria-label={icon}
                aria-pressed={icon === notebook.icon}
                className={`rounded-lg p-2 text-2xl ${icon === notebook.icon ? "bg-rose-100" : ""}`}
                onClick={async () => {
                  await change(call("setNotebookIcon", notebook.id, icon));
                  setPickingIcon(false);
                }}
              >
                {icon}
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {addingTo && (
        <NewFieldSheet
          sectionId={addingTo}
          onClose={() => setAddingTo(null)}
          onAdded={(id, type) => {
            setAddingTo(null);
            reload();
            if (type === "list") setOpenField(id); // straight on to its choices
          }}
        />
      )}
      {field && (
        <FieldSheet
          key={field.id}
          field={field}
          reload={reload}
          onClose={() => setOpenField(null)}
        />
      )}
      <ConfirmDelete
        ref={confirmSection}
        question={`Delete the section “${doomed?.section.name}” and its fields?`}
        detail={lossMessage(doomed?.notes ?? 0)}
        onConfirm={() => doomed && change(call("deleteSection", doomed.section.id))}
      />
      <ConfirmDelete
        ref={confirmNotebook}
        question={`Delete “${notebook.name}” and every note in it?`}
        onConfirm={async () => {
          if (await save(call("deleteNotebook", notebook.id))) router.replace("/");
        }}
      />
    </>
  );
}

function lossMessage(notes: number) {
  if (notes === 0) return "No notes use it.";
  return `What ${notes === 1 ? "1 note has" : `${notes} notes have`} there will be lost. This can't be undone.`;
}
