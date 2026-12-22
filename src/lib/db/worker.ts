/// <reference lib="webworker" />
// Owns the SQLite database. It has to be a worker: browsers only allow the fast
// file access SQLite needs off the main thread.
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import * as api from "./api";
import { migrate } from "./schema";
import { wrapDb, type Sql } from "./sql";

export type Request = { id: number; method: string; args: unknown[] };
export type Response =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function open(): Promise<{ sql: Sql; persistent: boolean }> {
  const sqlite3 = await sqlite3InitModule();
  const hasOpfs =
    typeof navigator.storage?.getDirectory === "function" &&
    (await navigator.storage.getDirectory().then(
      () => true,
      () => false, // some private windows
    ));

  if (!hasOpfs) {
    const sql = wrapDb(new sqlite3.oo1.DB(":memory:"));
    migrate(sql);
    return { sql, persistent: false };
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
      const sql = wrapDb(new pool.OpfsSAHPoolDb("/tasting-notes.sqlite3"));
      migrate(sql);
      return { sql, persistent: true };
    } catch (e) {
      const busy = /NoModificationAllowed|Access Handle|createSyncAccessHandle/i.test(
        `${(e as Error)?.name} ${(e as Error)?.message}`,
      );
      if (!busy || attempt >= 10) throw e;
      await sleep(200);
    }
  }
}

const opened = open();
const methods = api as unknown as Record<
  string,
  (sql: Sql, ...args: unknown[]) => unknown
>;

self.onmessage = async (e: MessageEvent<Request>) => {
  const { id, method, args } = e.data;
  let reply: Response;
  try {
    const { sql, persistent } = await opened;
    const result = method === "open" ? { persistent } : methods[method](sql, ...args);
    reply = { id, ok: true, result };
  } catch (err) {
    reply = { id, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(reply);
};
