"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useSave } from "@/components/DbProvider";
import { StoredPhoto } from "@/components/Photo";
import { call } from "@/lib/db/client";
import type { Field, FieldValue, Option } from "@/lib/db/types";
import { parseNumber, today } from "@/lib/format";
import { preparePhoto } from "@/lib/image";
import { useAutosave } from "@/lib/useAutosave";

const box =
  "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:border-rose-800 focus:outline-none";
const small =
  "rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 disabled:opacity-50";

type Props = { noteId: string; field: Field; value: FieldValue | undefined };

// One field of a note, saved as it's changed.
export default function FieldEditor(props: Props) {
  const id = useId();
  const { type, title } = props.field;
  const labelled = !["stars", "list", "photo"].includes(type);
  const label = "mb-1 block text-sm text-stone-600";
  return labelled ? (
    <div>
      <label htmlFor={id} className={label}>
        {title}
      </label>
      <Control id={id} {...props} />
    </div>
  ) : (
    <div role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className={label}>
        {title}
      </span>
      <Control id={id} {...props} />
    </div>
  );
}

function Control(props: Props & { id: string }) {
  switch (props.field.type) {
    case "number":
    case "currency":
      return <NumberInput {...props} />;
    case "points100":
      return <Points {...props} />;
    case "stars":
      return <Stars {...props} />;
    case "date":
      return <DateInput {...props} />;
    case "list":
      return <ListInput {...props} />;
    case "photo":
      return <PhotoInput {...props} />;
    default:
      return <TextInput {...props} />;
  }
}

function TextInput({ id, noteId, field, value }: Props & { id: string }) {
  const save = useSave();
  const [text, setText] = useState(value?.text ?? "");
  const { queue, flush } = useAutosave<string>(async (t) => {
    await save(call("setText", noteId, field.id, t));
  });
  const common = {
    id,
    value: text,
    className: box,
    onBlur: () => void flush(),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setText(e.target.value);
      queue(e.target.value);
    },
  };
  if (field.type === "longtext")
    return <textarea rows={3} {...common} className={`${box} [field-sizing:content] min-h-24`} />;
  if (field.type === "link")
    return <input type="url" inputMode="url" placeholder="https://" {...common} />;
  return <input type="text" autoComplete="off" {...common} />;
}

function useNumber({ noteId, field, value }: Props) {
  const save = useSave();
  const [text, setText] = useState(value?.number == null ? "" : String(value.number));
  const { queue, flush } = useAutosave<number | null>(async (n) => {
    await save(call("setNumber", noteId, field.id, n));
  });
  const max = field.type === "points100" ? 100 : Infinity;
  const min = field.type === "points100" ? 0 : -Infinity;
  const parsed = parseNumber(text);
  const invalid = parsed === undefined || (parsed != null && (parsed > max || parsed < min));
  const change = (next: string) => {
    setText(next);
    const n = parseNumber(next);
    if (n !== undefined && (n == null || (n <= max && n >= min))) queue(n);
  };
  return { text, parsed, invalid, change, flush };
}

function NumberInput(props: Props & { id: string }) {
  const { text, invalid, change, flush } = useNumber(props);
  const currency = props.field.type === "currency";
  return (
    <>
      <div className="flex items-center gap-2">
        {currency && <span className="text-stone-500">$</span>}
        <input
          id={props.id}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(e) => change(e.target.value)}
          onBlur={() => void flush()}
          aria-invalid={invalid}
          className={`${box} max-w-48`}
        />
      </div>
      {invalid && <p className="mt-1 text-sm text-red-700">Enter a number.</p>}
    </>
  );
}

function Points(props: Props & { id: string }) {
  const { text, parsed, invalid, change, flush } = useNumber(props);
  return (
    <>
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={0}
          max={100}
          value={invalid || parsed == null ? 0 : parsed}
          onChange={(e) => change(e.target.value)}
          aria-label={`${props.field.title} slider`}
          className="h-8 flex-1 accent-rose-900"
        />
        <input
          id={props.id}
          inputMode="numeric"
          autoComplete="off"
          placeholder="–"
          value={text}
          onChange={(e) => change(e.target.value)}
          onBlur={() => void flush()}
          aria-invalid={invalid}
          className={`${box} w-20 text-center`}
        />
      </div>
      {invalid && <p className="mt-1 text-sm text-red-700">Enter a number from 0 to 100.</p>}
    </>
  );
}

function Stars({ noteId, field, value }: Props) {
  const save = useSave();
  const [rating, setRating] = useState(value?.number ?? 0);
  async function choose(n: number) {
    const before = rating;
    const next = n === rating ? 0 : n; // tapping the current rating clears it
    setRating(next);
    if (!(await save(call("setNumber", noteId, field.id, next || null)))) setRating(before);
  }
  return (
    <div className="flex">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => choose(n)}
          aria-label={n === 1 ? "1 star" : `${n} stars`}
          aria-pressed={n === rating}
          className={`px-1.5 text-4xl leading-none ${n <= rating ? "text-amber-500" : "text-stone-300"}`}
        >
          ★
        </button>
      ))}
    </div>
  );
}

function DateInput({ id, noteId, field, value }: Props & { id: string }) {
  const save = useSave();
  const [date, setDate] = useState(value?.text ?? "");
  function change(next: string) {
    setDate(next);
    void save(call("setText", noteId, field.id, next));
  }
  return (
    <div className="flex gap-2">
      <input
        id={id}
        type="date"
        value={date}
        onChange={(e) => change(e.target.value)}
        className={`${box} max-w-56`}
      />
      {!date && (
        <button type="button" className={small} onClick={() => change(today())}>
          Today
        </button>
      )}
    </div>
  );
}

function ListInput({ noteId, field, value }: Props) {
  const save = useSave();
  const dialog = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState<Option[]>(field.options);
  const [chosen, setChosen] = useState(() => new Set(value?.optionIds ?? []));
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () => (q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options),
    [options, q],
  );
  const canAdd = q !== "" && !options.some((o) => o.label.toLowerCase() === q);
  const labels = options.filter((o) => chosen.has(o.id)).map((o) => o.label);

  async function toggle(id: string, on: boolean) {
    const apply = (add: boolean) =>
      setChosen((cur) => {
        const next = new Set(cur);
        if (add) next.add(id);
        else next.delete(id);
        return next;
      });
    apply(on);
    if (!(await save(call("setOption", noteId, field.id, id, on)))) apply(!on);
  }

  async function add() {
    const adding = call("addOption", field.id, query);
    if (!(await save(adding))) return;
    const option = await adding;
    setOptions((cur) => (cur.some((o) => o.id === option.id) ? cur : [...cur, option]));
    setQuery("");
    await toggle(option.id, true);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className={`${box} flex items-center justify-between gap-2 text-left`}
      >
        <span className={labels.length ? "" : "text-stone-400"}>
          {labels.join(", ") || "Choose…"}
        </span>
        <span aria-hidden className="text-stone-400">
          ›
        </span>
      </button>
      <dialog
        ref={dialog}
        aria-label={field.title}
        onClick={(e) => e.target === dialog.current && dialog.current.close()}
        onClose={() => setQuery("")}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl bg-white p-0"
      >
        <div className="flex h-[min(34rem,80dvh)] flex-col">
          <div className="flex items-center justify-between gap-3 px-4 pt-4">
            <h2 className="text-lg font-semibold">{field.title}</h2>
            <button
              type="button"
              className="rounded-lg px-2 py-1 font-medium text-rose-900"
              onClick={() => dialog.current?.close()}
            >
              Done
            </button>
          </div>
          <form
            className="flex gap-2 p-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (canAdd) void add();
            }}
          >
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Find or add a choice"
              placeholder="Find or add…"
              autoComplete="off"
              className={box}
            />
            {canAdd && (
              <button type="submit" className={small}>
                Add
              </button>
            )}
          </form>
          <ul className="flex-1 overflow-y-auto border-t border-stone-200">
            {shown.map((o) => (
              <li key={o.id} className="border-b border-stone-100">
                <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={chosen.has(o.id)}
                    onChange={(e) => toggle(o.id, e.target.checked)}
                    className="size-5 accent-rose-900"
                  />
                  {o.label}
                </label>
              </li>
            ))}
          </ul>
        </div>
      </dialog>
    </>
  );
}

function PhotoInput({ noteId, field, value }: Props) {
  const save = useSave();
  const input = useRef<HTMLInputElement>(null);
  const [photoId, setPhotoId] = useState(value?.photoId ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function store(file: File | null) {
    setBusy(true);
    setError(null);
    try {
      const photo = file && (await preparePhoto(file));
      const saving = call("setPhoto", noteId, field.id, photo);
      if (await save(saving)) setPhotoId(await saving);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {photoId && (
        <div className="mb-2">
          <StoredPhoto id={photoId} alt={field.title} />
        </div>
      )}
      <div className="flex gap-2">
        {/* Phones offer both the camera and the photo library for this. */}
        <button
          type="button"
          className={small}
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy ? "Saving…" : photoId ? "Replace photo" : "📷 Add photo"}
        </button>
        {photoId && !busy && (
          <button type="button" className={small} onClick={() => store(null)}>
            Remove
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label={field.title}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void store(file);
        }}
      />
      {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}
