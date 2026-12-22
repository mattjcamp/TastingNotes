"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSave } from "@/components/DbProvider";
import { call } from "@/lib/db/client";
import { STARTERS } from "@/lib/db/starters";

export function StarterPicker() {
  const router = useRouter();
  const save = useSave();
  const [busy, setBusy] = useState(false);

  // A starter is ready for notes; a blank one opens where you add its fields.
  async function create(key: string | null) {
    setBusy(true);
    const creating = key
      ? call("createNotebookFromStarter", key)
      : call("createBlankNotebook");
    if (await save(creating))
      router.replace(`/notebook${key ? "" : "/edit"}?id=${await creating}`);
    else setBusy(false);
  }

  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {[...STARTERS, { key: null, icon: "📓", name: "Make your own" }].map((s) => (
        <li key={s.key}>
          <button
            type="button"
            disabled={busy}
            onClick={() => create(s.key)}
            className="flex w-full flex-col items-center gap-1 rounded-xl border border-stone-200 bg-white p-4 hover:border-rose-300 disabled:opacity-50"
          >
            <span aria-hidden className="text-3xl">
              {s.icon}
            </span>
            <span className="font-medium">{s.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
