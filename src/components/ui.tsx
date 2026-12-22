"use client";

import { useEffect, useRef, useState } from "react";
import { useAutosave } from "@/lib/useAutosave";

export const box =
  "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:border-rose-800 focus:outline-none";
export const small =
  "rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 disabled:opacity-50";
export const primary =
  "rounded-lg bg-rose-900 px-4 py-2 font-medium text-white hover:bg-rose-800 disabled:opacity-50";

// A name that saves as it's typed. An empty one isn't saved, and goes back to
// the last good name on leaving the field.
export function NameInput({
  value,
  onSave,
  label,
  className = "",
}: {
  value: string;
  onSave: (name: string) => Promise<unknown>;
  label: string;
  className?: string;
}) {
  const [text, setText] = useState(value);
  const good = useRef(value);
  const { queue, flush } = useAutosave<string>(async (t) => {
    await onSave(t);
  });
  return (
    <input
      aria-label={label}
      autoComplete="off"
      value={text}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        if (next.trim()) {
          good.current = next;
          queue(next);
        }
      }}
      onBlur={() => {
        void flush();
        if (!text.trim()) setText(good.current);
      }}
      className={`${box} ${className}`}
    />
  );
}

export function MoveButtons({
  name,
  up,
  down,
  onMove,
}: {
  name: string;
  up: boolean;
  down: boolean;
  onMove: (by: 1 | -1) => void;
}) {
  const style = "rounded-lg px-2.5 py-2 text-stone-600 hover:bg-stone-100 disabled:opacity-25";
  return (
    <span className="flex shrink-0">
      <button type="button" aria-label={`Move ${name} up`} disabled={!up} className={style} onClick={() => onMove(-1)}>
        ↑
      </button>
      <button type="button" aria-label={`Move ${name} down`} disabled={!down} className={style} onClick={() => onMove(1)}>
        ↓
      </button>
    </span>
  );
}

// A dialog that is open for as long as it's rendered.
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      className="m-auto max-h-[85dvh] w-[min(28rem,calc(100vw-2rem))] rounded-2xl bg-white p-0"
    >
      <div className="p-4">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button
            type="button"
            className="rounded-lg px-2 py-1 font-medium text-rose-900"
            onClick={() => ref.current?.close()}
          >
            Done
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
