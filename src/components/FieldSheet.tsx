"use client";

import { useState } from "react";
import { useSave } from "@/components/DbProvider";
import { box, NameInput, primary, Sheet, small } from "@/components/ui";
import { call } from "@/lib/db/client";
import type { Field, FieldType } from "@/lib/db/types";
import { compatibleTypes, FIELD_TYPES, typeLabel } from "@/lib/fieldTypes";

export function NewFieldSheet({
  sectionId,
  onClose,
  onAdded,
}: {
  sectionId: string;
  onClose: () => void;
  onAdded: (id: string, type: FieldType) => void;
}) {
  const save = useSave();
  const [title, setTitle] = useState("");
  const [type, setType] = useState<FieldType>("text");

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const adding = call("addField", sectionId, type, title);
    if (await save(adding)) onAdded(await adding, type);
  }

  return (
    <Sheet title="Add a field" onClose={onClose}>
      <form onSubmit={add} className="grid gap-4">
        <label className="block text-sm text-stone-600">
          Name
          <input
            autoFocus
            autoComplete="off"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={`${box} mt-1 text-base text-stone-900`}
          />
        </label>
        <label className="block text-sm text-stone-600">
          Kind
          <select
            value={type}
            onChange={(e) => setType(e.target.value as FieldType)}
            className={`${box} mt-1 text-base text-stone-900`}
          >
            {FIELD_TYPES.map((t) => (
              <option key={t.type} value={t.type}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={!title.trim()} className={primary}>
          Add field
        </button>
      </form>
    </Sheet>
  );
}

export default function FieldSheet({
  field,
  reload,
  onClose,
}: {
  field: Field;
  reload: () => void;
  onClose: () => void;
}) {
  const save = useSave();
  const [choice, setChoice] = useState("");
  // Set once Delete has been pressed: how many notes would lose something.
  const [losing, setLosing] = useState<number | null>(null);
  const types = compatibleTypes(field.type);
  const change = async (work: Promise<unknown>) => {
    const ok = await save(work);
    reload();
    return ok;
  };

  return (
    <Sheet
      title="Edit field"
      onClose={() => {
        reload();
        onClose();
      }}
    >
      <div className="grid gap-4">
        <div>
          <span className="mb-1 block text-sm text-stone-600">Name</span>
          <NameInput
            label="Field name"
            value={field.title}
            onSave={(name) => change(call("renameField", field.id, name))}
          />
        </div>
        <div>
          <span className="mb-1 block text-sm text-stone-600">Kind</span>
          {types.length > 1 ? (
            <select
              aria-label="Kind"
              value={field.type}
              onChange={(e) =>
                change(call("setFieldType", field.id, e.target.value as FieldType))
              }
              className={box}
            >
              {types.map((t) => (
                <option key={t} value={t}>
                  {typeLabel(t)}
                </option>
              ))}
            </select>
          ) : (
            typeLabel(field.type)
          )}
        </div>

        {field.type === "list" && (
          <div>
            <span className="mb-1 block text-sm text-stone-600">Choices</span>
            <form
              className="mb-2 flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (choice.trim() && (await change(call("addOption", field.id, choice))))
                  setChoice("");
              }}
            >
              <input
                aria-label="New choice"
                placeholder="Add a choice…"
                autoComplete="off"
                value={choice}
                onChange={(e) => setChoice(e.target.value)}
                className={box}
              />
              <button type="submit" disabled={!choice.trim()} className={small}>
                Add
              </button>
            </form>
            <ul className="grid gap-1">
              {field.options.map((o) => (
                <li key={o.id} className="flex gap-1">
                  <NameInput
                    label={`Choice ${o.label}`}
                    value={o.label}
                    onSave={(label) => save(call("renameOption", o.id, label))}
                  />
                  <button
                    type="button"
                    aria-label={`Delete choice ${o.label}`}
                    className="rounded-lg px-3 text-stone-500 hover:bg-stone-100"
                    onClick={() => change(call("deleteOption", o.id))}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {losing === null ? (
          <button
            type="button"
            className="justify-self-start rounded-lg py-2 text-sm text-red-700"
            onClick={async () => {
              const counting = call("countNotesUsing", { fieldId: field.id });
              if (await save(counting)) setLosing(await counting);
            }}
          >
            Delete this field
          </button>
        ) : (
          <div className="rounded-lg bg-red-50 p-3 text-sm text-red-900">
            <p>
              {losing === 0
                ? "No notes use this field."
                : `What ${losing === 1 ? "1 note has" : `${losing} notes have`} in this field will be lost. This can't be undone.`}
            </p>
            <div className="mt-3 flex gap-2">
              <button type="button" className={small} onClick={() => setLosing(null)}>
                Keep it
              </button>
              <button
                type="button"
                className="rounded-lg bg-red-700 px-3 py-2 font-medium text-white"
                onClick={async () => {
                  if (await change(call("deleteField", field.id))) onClose();
                }}
              >
                Delete field
              </button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
