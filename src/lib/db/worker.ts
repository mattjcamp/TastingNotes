/// <reference lib="webworker" />
// Owns the SQLite database. It has to be a worker: browsers only allow the fast
// file access SQLite needs off the main thread.
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import * as api from "./api";
import { openBytes, type Db, type Sqlite3 } from "./bytes";
import { isBackup, previewBackup, restoreBackup } from "./backup";
import { importLegacy, isLegacy, legacyPictures, previewLegacy, type LegacyPhoto } from "./legacy";
import { migrate } from "./schema";
import { wrapDb, type Sql } from "./sql";
import * as structure from "./structure";
import * as sync from "./sync";
import type { ImportPreview, ImportResult } from "./types";
import { makeThumb } from "./thumb";

export type Request = { id: number; method: string; args: unknown[] };
export type Response =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

type Opened = { sqlite3: Sqlite3; db: Db; sql: Sql; persistent: boolean };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function open(): Promise<Opened> {
  const sqlite3 = await sqlite3InitModule();
  const hasOpfs =
    typeof navigator.storage?.getDirectory === "function" &&
    (await navigator.storage.getDirectory().then(
      () => true,
      () => false, // some private windows
    ));

  if (!hasOpfs) {
    const db = new sqlite3.oo1.DB(":memory:");
    const sql = wrapDb(db);
    migrate(sql);
    return { sqlite3, db, sql, persistent: false };
  }

  // A page that was just closed can hold the files for a moment longer, so
  // retry. A failure after that is reported, never papered over with an empty
  // database that would look like lost notes.
  for (let attempt = 0; ; attempt++) {
    try {
      const options = {
        name: "tasting-notes",
        // By default a failed start deletes everything stored. Never do that.
        preserveOnInitFailure: true,
        // Without this a retry just repeats the first error. (Not in the types.)
        forceReinitIfPreviouslyFailed: true,
      };
      const pool = await sqlite3.installOpfsSAHPoolVfs(options);
      const db = new pool.OpfsSAHPoolDb("/tasting-notes.sqlite3") as Db;
      const sql = wrapDb(db);
      migrate(sql);
      return { sqlite3, db, sql, persistent: true };
    } catch (e) {
      const busy = /NoModificationAllowed|Access Handle|createSyncAccessHandle/i.test(
        `${(e as Error)?.name} ${(e as Error)?.message}`,
      );
      if (!busy || attempt >= 10) throw e;
      await sleep(200);
    }
  }
}

// Opens a file someone picked as a separate, temporary database.
async function withFile<T>(
  { sqlite3 }: Opened,
  bytes: Uint8Array,
  use: (file: Sql, kind: ImportPreview["kind"]) => T | Promise<T>,
): Promise<T> {
  const db = openBytes(sqlite3, bytes);
  try {
    const file = wrapDb(db);
    if (file.all("PRAGMA quick_check")[0]?.quick_check !== "ok")
      throw new Error("That file is damaged, so nothing was imported.");
    if (isLegacy(file)) return await use(file, "iphone");
    if (isBackup(file)) {
      migrate(file); // it may be from an older version of the app
      return await use(file, "backup");
    }
    throw new Error("That isn't a Tasting Notes file.");
  } finally {
    db.close();
  }
}

// These need more than the open database, or have to wait for something.
const special = {
  open: async (o: Opened) => ({ persistent: o.persistent }),

  exportBackup: async (o: Opened) => o.sqlite3.capi.sqlite3_js_db_export(o.db.pointer!),

  syncSavePhoto: async (o: Opened, id: string, bytes: Uint8Array) =>
    sync.storePhoto(o.sql, id, bytes, (await makeThumb(bytes))?.thumb ?? null),

  previewFile: (o: Opened, bytes: Uint8Array): Promise<ImportPreview> =>
    withFile(o, bytes, (file, kind) =>
      kind === "iphone" ? previewLegacy(o.sql, file) : previewBackup(o.sql, file),
    ),

  importFile: (o: Opened, bytes: Uint8Array, keys: string[]): Promise<ImportResult> =>
    withFile(o, bytes, async (file, kind) => {
      if (kind === "backup") return restoreBackup(o.sql, file, keys);
      const photos = new Map<number, LegacyPhoto>();
      for (const { pk, bytes } of legacyPictures(file, keys)) {
        const photo = await makeThumb(bytes);
        if (photo) photos.set(pk, photo);
      }
      return importLegacy(o.sql, file, keys, photos);
    }),
};
export type Special = typeof special;

const opened = open();
const methods = { ...api, ...structure, ...sync } as unknown as Record<
  string,
  (sql: Sql, ...args: unknown[]) => unknown
>;

self.onmessage = async (e: MessageEvent<Request>) => {
  const { id, method, args } = e.data;
  let reply: Response;
  try {
    const o = await opened;
    const result =
      method in special
        ? await (special as unknown as Record<string, (o: Opened, ...a: unknown[]) => unknown>)[
            method
          ](o, ...args)
        : methods[method](o.sql, ...args);
    reply = { id, ok: true, result };
  } catch (err) {
    reply = { id, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(reply);
};
