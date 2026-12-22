"use client";

import { useSearchParams } from "next/navigation";
import { call } from "./db/client";
import type { Note, Notebook } from "./db/types";
import { useDb } from "./useDb";

// The note named by ?id=, with its notebook. Null when there's no such note.
export function useNote() {
  const id = useSearchParams().get("id") ?? "";
  return useDb(async (): Promise<{ note: Note; notebook: Notebook } | null> => {
    const note = await call("getNote", id);
    const notebook = note && (await call("getNotebook", note.notebookId));
    return note && notebook ? { note, notebook } : null;
  }, [id]);
}
