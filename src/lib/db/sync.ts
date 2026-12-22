// The database's side of syncing: what to send, and how to take in what
// arrives. ../sync/engine.ts does the talking.
import { HAS_CONTENT, now } from "./api";
import { SYNCED_TABLES, type SyncedTable } from "./schema";
import type { Row, Sql } from "./sql";

export type Change = { table: SyncedTable; row: Row };
export type Outgoing = Change & { rev: number };
export type SyncInfo = {
  owner: string | null; // the account these notes sync with
  cursor: number;
  lastSynced: number | null;
  pending: number; // changes not sent yet
  hasNotes: boolean;
};

const ALL = SYNCED_TABLES as readonly string[];

// Photos travel separately from their rows.
const LOCAL_ONLY = new Set(["bytes", "thumb"]);

const columns = (sql: Sql, table: SyncedTable) =>
  sql
    .all(`PRAGMA table_info(${table})`)
    .map((c) => String(c.name))
    .filter((c) => !LOCAL_ONLY.has(c));

// An untouched new note, and whatever hangs off it, waits until it has content.
const EMPTY_DRAFTS = `(SELECT n.id FROM notes n JOIN drafts d ON d.note_id = n.id
  WHERE NOT ${HAS_CONTENT})`;
const READY = `NOT (
  (o.table_name = 'notes' AND o.row_id IN ${EMPTY_DRAFTS})
  OR (o.table_name = 'note_values' AND
      (SELECT v.note_id FROM note_values v WHERE v.id = o.row_id) IN ${EMPTY_DRAFTS})
  OR (o.table_name = 'note_value_options' AND
      (SELECT v.note_id FROM note_value_options vo JOIN note_values v ON v.id = vo.note_value_id
       WHERE vo.id = o.row_id) IN ${EMPTY_DRAFTS})
  OR (o.table_name = 'photos' AND
      (SELECT p.note_id FROM photos p WHERE p.id = o.row_id) IN ${EMPTY_DRAFTS}))`;

export function syncInfo(sql: Sql): SyncInfo {
  const s = sql.all("SELECT * FROM sync_state")[0];
  return {
    owner: s.owner == null ? null : String(s.owner),
    cursor: Number(s.cursor),
    lastSynced: s.last_synced == null ? null : Number(s.last_synced),
    pending: Number(sql.all(`SELECT count(*) AS n FROM outbox o WHERE ${READY}`)[0].n),
    hasNotes: sql.all("SELECT 1 FROM notebooks WHERE deleted_at IS NULL LIMIT 1").length > 0,
  };
}

// Ties this device's notes to an account. Until then everything is waiting to
// be sent, so notes made before signing up go up with the rest.
export function syncClaim(sql: Sql, owner: string): void {
  sql.run("UPDATE sync_state SET owner = ?, cursor = 0 WHERE owner IS NULL", [owner]);
  requireOwner(sql, owner);
}

function requireOwner(sql: Sql, owner: string) {
  if (sql.all("SELECT owner FROM sync_state")[0].owner !== owner)
    throw new Error("These notes belong to a different account.");
}

function applying<T>(sql: Sql, work: () => T): T {
  // Rows can arrive before the ones they refer to. (This setting can only be
  // changed outside a transaction.)
  sql.run("PRAGMA foreign_keys = OFF");
  try {
    return sql.transaction(() => {
      sql.run("UPDATE sync_state SET applying = 1");
      const result = work();
      sql.run("UPDATE sync_state SET applying = 0");
      return result;
    });
  } finally {
    sql.run("PRAGMA foreign_keys = ON");
  }
}

// Takes in changes from the account. An edit made here that hasn't been sent
// yet is kept if it's the later one; otherwise what arrived replaces it.
// Returns whether anything here is different now.
export function syncApply(
  sql: Sql,
  owner: string,
  changes: Change[],
  cursor: number,
): boolean {
  requireOwner(sql, owner);
  const known = new Map<SyncedTable, string[]>();
  let changed = false;

  applying(sql, () => {
    for (const { table, row } of changes) {
      if (!ALL.includes(table)) continue; // from a newer version of the app
      if (!known.has(table)) known.set(table, columns(sql, table));
      const cols = known.get(table)!.filter((c) => c in row);
      const here = sql.all(
        `SELECT t.${cols.join(", t.")}, o.rev FROM ${table} t
         LEFT JOIN outbox o ON o.table_name = ? AND o.row_id = t.id WHERE t.id = ?`,
        [table, row.id],
      )[0];
      if (here?.rev != null) {
        if (Number(here.updated_at) >= Number(row.updated_at)) continue;
        sql.run("DELETE FROM outbox WHERE table_name = ? AND row_id = ?", [table, row.id]);
      }
      if (here && cols.every((c) => here[c] === row[c])) continue;

      changed = true;
      sql.run(
        `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})
         ON CONFLICT (id) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(", ")}`,
        cols.map((c) => row[c]),
      );
      if (table === "photos" && row.deleted_at != null)
        sql.run("UPDATE photos SET bytes = NULL, thumb = NULL WHERE id = ?", [row.id]);
    }
    sql.run("UPDATE sync_state SET cursor = max(cursor, ?)", [cursor]);
  });
  return changed;
}

// The next rows to send, all from one table.
export function syncOutbox(sql: Sql, owner: string, limit: number): Outgoing[] {
  requireOwner(sql, owner);
  for (const table of SYNCED_TABLES) {
    const rows = sql.all(
      `SELECT o.rev, t.${columns(sql, table).join(", t.")}
       FROM outbox o JOIN ${table} t ON t.id = o.row_id
       WHERE o.table_name = ? AND ${READY} LIMIT ?`,
      [table, limit],
    );
    if (rows.length) return rows.map(({ rev, ...row }) => ({ table, row, rev: Number(rev) }));
  }
  return [];
}

// Marks rows as sent, except any that were edited again meanwhile.
export function syncSent(sql: Sql, sent: Outgoing[]): void {
  sql.transaction(() => {
    for (const { table, row, rev } of sent) {
      sql.run("DELETE FROM outbox WHERE table_name = ? AND row_id = ? AND rev = ?", [
        table,
        row.id,
        rev,
      ]);
      if (table === "notes") sql.run("DELETE FROM drafts WHERE note_id = ?", [row.id]);
    }
  });
}

export function syncFinished(sql: Sql): void {
  sql.run("UPDATE sync_state SET last_synced = ?", [now()]);
}

// Photos that are in the account but not on this device yet, newest first.
export function syncMissingPhotos(sql: Sql): string[] {
  return sql
    .all(
      `SELECT p.id FROM photos p JOIN notes n ON n.id = p.note_id AND n.deleted_at IS NULL
       WHERE p.bytes IS NULL AND p.deleted_at IS NULL ORDER BY p.created_at DESC`,
    )
    .map((p) => String(p.id));
}

export function storePhoto(sql: Sql, id: string, bytes: Uint8Array, thumb: Uint8Array | null) {
  applying(sql, () =>
    sql.run("UPDATE photos SET bytes = ?, thumb = ? WHERE id = ? AND deleted_at IS NULL", [
      bytes,
      thumb,
      id,
    ]),
  );
}

// Unties the notes here from an account that no longer exists. They stay, and
// would all go to the next account someone signs in to.
export function syncRelease(sql: Sql): void {
  sql.transaction(() => {
    sql.run("UPDATE sync_state SET owner = NULL, cursor = 0, last_synced = NULL");
    for (const table of SYNCED_TABLES)
      sql.run(
        `INSERT INTO outbox (table_name, row_id) SELECT '${table}', id FROM ${table} WHERE true
         ON CONFLICT DO NOTHING`,
      );
  });
}

// Removes every note from this device, without touching the account.
export function syncErase(sql: Sql): void {
  applying(sql, () => {
    for (const table of [...SYNCED_TABLES, "outbox", "drafts"]) sql.run(`DELETE FROM ${table}`);
    sql.run("UPDATE sync_state SET owner = NULL, cursor = 0, last_synced = NULL");
  });
  sql.run("VACUUM"); // so that nothing of them is left in the file
}
