// Restoring a backup, which is a copy of the app's own database.
//
// Restoring only ever brings things back; it never removes any. Whatever isn't
// here, or has been deleted here, returns as it was in the backup. Where a note
// is in both places, the latest edit to each field is kept, so restoring an old
// backup doesn't undo newer work.
import { now } from "./api";
import type { Row, Sql, SqlValue } from "./sql";
import type { ImportPreview, ImportResult } from "./types";

export function isBackup(file: Sql): boolean {
  const names = new Set(
    file.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name),
  );
  return ["notebooks", "note_values", "note_value_options"].every((n) => names.has(n));
}

const liveNotebooks = (file: Sql) =>
  file.all("SELECT * FROM notebooks WHERE deleted_at IS NULL ORDER BY sort_order, created_at");

export function previewBackup(sql: Sql, file: Sql): ImportPreview {
  const mine = new Set(
    sql.all("SELECT id FROM notebooks WHERE deleted_at IS NULL").map((r) => r.id),
  );
  return {
    kind: "backup",
    notebooks: liveNotebooks(file).map((nb) => ({
      key: String(nb.id),
      name: String(nb.name),
      icon: String(nb.icon),
      noteCount: Number(
        file.all(
          "SELECT count(*) AS n FROM notes WHERE notebook_id = ? AND deleted_at IS NULL",
          [nb.id],
        )[0].n,
      ),
      exists: mine.has(nb.id),
    })),
  };
}

export function restoreBackup(sql: Sql, file: Sql, keys: string[]): ImportResult {
  const result: ImportResult = { notebooks: 0, notes: 0, photos: 0, skipped: 0 };
  const t = now();

  // Writes a backup row here. `revive` makes the backup's version win.
  // Returns whether anything changed.
  function put(table: string, row: Row, here: Row | undefined, revive: boolean): boolean {
    if (!here) {
      const cols = Object.keys(row);
      sql.run(
        `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
        Object.values(row),
      );
      return true;
    }
    if (!revive && Number(row.updated_at) <= Number(here.updated_at)) return false;
    // Something brought back counts as a new edit, so it outranks the deletion.
    const next: Row = { ...row, id: here.id, updated_at: revive ? t : row.updated_at };
    const cols = Object.keys(next).filter((c) => c !== "id");
    sql.run(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, [
      ...cols.map((c) => next[c]),
      here.id,
    ]);
    return true;
  }
  const byId = (table: string, id: SqlValue) =>
    sql.all(`SELECT * FROM ${table} WHERE id = ?`, [id])[0] as Row | undefined;
  const gone = (here: Row | undefined) => !here || here.deleted_at != null;

  sql.transaction(() => {
    for (const nb of liveNotebooks(file).filter((r) => keys.includes(String(r.id)))) {
      const hereNb = byId("notebooks", nb.id);
      const reviveNb = gone(hereNb);
      put("notebooks", nb, hereNb, reviveNb);
      result.notebooks++;

      // The notebook's structure, including deleted parts: old values refer to them.
      for (const [table, where] of [
        ["sections", "notebook_id = ?"],
        ["fields", "section_id IN (SELECT id FROM sections WHERE notebook_id = ?)"],
        [
          "options",
          `field_id IN (SELECT f.id FROM fields f JOIN sections s ON s.id = f.section_id
             WHERE s.notebook_id = ?)`,
        ],
      ])
        for (const row of file.all(`SELECT * FROM ${table} WHERE ${where}`, [nb.id]))
          put(table, row, byId(table, row.id), reviveNb);

      for (const note of file.all(
        "SELECT * FROM notes WHERE notebook_id = ? AND deleted_at IS NULL",
        [nb.id],
      )) {
        const hereNote = byId("notes", note.id);
        const revive = gone(hereNote);
        put("notes", note, hereNote, revive);
        if (revive) result.notes++;

        for (const value of file.all("SELECT * FROM note_values WHERE note_id = ?", [
          note.id,
        ])) {
          const hereValue = sql.all(
            "SELECT * FROM note_values WHERE note_id = ? AND field_id = ?",
            [value.note_id, value.field_id],
          )[0] as Row | undefined;
          put("note_values", value, hereValue, revive);
          const valueId = hereValue?.id ?? value.id;

          for (const choice of file.all(
            "SELECT * FROM note_value_options WHERE note_value_id = ?",
            [value.id],
          )) {
            const hereChoice = sql.all(
              "SELECT * FROM note_value_options WHERE note_value_id = ? AND option_id = ?",
              [valueId, choice.option_id],
            )[0] as Row | undefined;
            put(
              "note_value_options",
              { ...choice, note_value_id: valueId },
              hereChoice,
              revive,
            );
          }
        }

        for (const photo of file.all(
          "SELECT * FROM photos WHERE note_id = ? AND deleted_at IS NULL",
          [note.id],
        )) {
          const herePhoto = byId("photos", photo.id);
          // A photo taken here since the backup was made stays.
          const replaced =
            !revive &&
            sql.all(
              `SELECT 1 FROM photos WHERE note_id = ? AND field_id = ? AND id <> ?
               AND deleted_at IS NULL`,
              [photo.note_id, photo.field_id, photo.id],
            ).length > 0;
          if (!replaced && put("photos", photo, herePhoto, revive)) result.photos++;
        }
      }
    }
  });
  return result;
}
