// Everything the screens can ask of the database. These run inside the worker
// and are called from the page through `call` in ./client.
import { formatValue } from "../format";
import type { Row, Sql, SqlValue } from "./sql";
import { STARTERS } from "./starters";
import type {
  Field,
  FieldType,
  FieldValue,
  Note,
  Notebook,
  NotebookSummary,
  NoteSort,
  NoteSummary,
  Option,
  Photo,
  Section,
  SummaryDetail,
} from "./types";

export const newId = () => crypto.randomUUID();
export const now = () => Date.now();
export const str = (v: SqlValue) => (v == null ? null : String(v));
export const num = (v: SqlValue) => (v == null ? null : Number(v));

// The ids of a note's values, the same on every device.
export const valueId = (noteId: string, fieldId: string) => `${noteId}:${fieldId}`;
export const choiceId = (value: string, optionId: string) => `${value}:${optionId}`;

// A note counts as filled in once any field holds something.
export const HAS_CONTENT = `(
  EXISTS (SELECT 1 FROM note_values v WHERE v.note_id = n.id
          AND (v.text_value IS NOT NULL OR v.number_value IS NOT NULL))
  OR EXISTS (SELECT 1 FROM note_value_options vo
             JOIN note_values v ON v.id = vo.note_value_id
             WHERE v.note_id = n.id AND vo.deleted_at IS NULL)
  OR EXISTS (SELECT 1 FROM photos p WHERE p.note_id = n.id AND p.deleted_at IS NULL)
)`;

// The chosen options of one note field, as "Merlot, Shiraz" in list order. The
// tables in here need names of their own: `note` and `field` are columns of the
// query around it, and would otherwise be read as this one's.
const optionLabels = (note: string, field: string) => `(
  SELECT group_concat(label, ', ') FROM (
    SELECT opt.label FROM note_values val
    JOIN note_value_options pick ON pick.note_value_id = val.id AND pick.deleted_at IS NULL
    JOIN options opt ON opt.id = pick.option_id AND opt.deleted_at IS NULL
    WHERE val.note_id = ${note} AND val.field_id = ${field}
    ORDER BY opt.sort_order, opt.label))`;

// One field across a notebook's notes (or a single note), as its display text.
const summaryRows = (sql: Sql, where: string, bind: SqlValue[]) =>
  sql.all(
    `SELECT v.note_id, f.type, v.number_value,
       CASE f.type WHEN 'list' THEN ${optionLabels("v.note_id", "v.field_id")}
       ELSE v.text_value END AS text
     FROM note_values v
     JOIN fields f ON f.id = v.field_id AND f.deleted_at IS NULL
     JOIN notes n ON n.id = v.note_id AND n.deleted_at IS NULL
     WHERE ${where}`,
    bind,
  );
const rowText = (r: Row) =>
  formatValue(r.type as FieldType, str(r.text), num(r.number_value));

/* ------------------------------ notebooks ------------------------------ */

export function listNotebooks(sql: Sql): NotebookSummary[] {
  return sql
    .all(
      `SELECT b.id, b.name, b.icon,
              (SELECT count(*) FROM notes n WHERE n.notebook_id = b.id
               AND n.deleted_at IS NULL AND ${HAS_CONTENT}) AS note_count
       FROM notebooks b WHERE b.deleted_at IS NULL
       ORDER BY b.sort_order, b.created_at`,
    )
    .map((r) => ({
      id: String(r.id),
      name: String(r.name),
      icon: String(r.icon),
      noteCount: Number(r.note_count),
    }));
}

export function createNotebookFromStarter(sql: Sql, key: string): string {
  const starter = STARTERS.find((s) => s.key === key);
  if (!starter) throw new Error(`Unknown starter notebook: ${key}`);
  const t = now();
  const notebookId = newId();
  const slots: Record<string, string> = {};

  sql.transaction(() => {
    const order = sql.all(
      "SELECT coalesce(max(sort_order), 0) + 1 AS n FROM notebooks",
    )[0].n;
    sql.run(
      `INSERT INTO notebooks (id, name, icon, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [notebookId, starter.name, starter.icon, order, t, t],
    );
    starter.sections.forEach((section, si) => {
      const sectionId = newId();
      sql.run(
        `INSERT INTO sections (id, notebook_id, name, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [sectionId, notebookId, section.name, si + 1, t, t],
      );
      section.fields.forEach((field, fi) => {
        const fieldId = newId();
        if (field.summary) slots[field.summary] = fieldId;
        sql.run(
          `INSERT INTO fields (id, section_id, type, title, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [fieldId, sectionId, field.type, field.title, fi + 1, t, t],
        );
        field.options?.forEach((label, oi) =>
          sql.run(
            `INSERT INTO options (id, field_id, label, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [newId(), fieldId, label, oi + 1, t, t],
          ),
        );
      });
    });
    sql.run(
      `UPDATE notebooks SET title_field_id = ?, photo_field_id = ?,
         detail1_field_id = ?, detail2_field_id = ?, detail3_field_id = ?
       WHERE id = ?`,
      [
        slots.title ?? null,
        slots.photo ?? null,
        slots.detail1 ?? null,
        slots.detail2 ?? null,
        slots.detail3 ?? null,
        notebookId,
      ],
    );
  });
  return notebookId;
}

export function getNotebook(sql: Sql, id: string): Notebook | null {
  const nb = sql.all(
    "SELECT * FROM notebooks WHERE id = ? AND deleted_at IS NULL",
    [id],
  )[0];
  if (!nb) return null;

  const options = new Map<string, Option[]>();
  for (const o of sql.all(
    `SELECT o.id, o.field_id, o.label FROM options o
     JOIN fields f ON f.id = o.field_id JOIN sections s ON s.id = f.section_id
     WHERE s.notebook_id = ? AND o.deleted_at IS NULL
     ORDER BY o.sort_order, o.label`,
    [id],
  )) {
    const key = String(o.field_id);
    if (!options.has(key)) options.set(key, []);
    options.get(key)!.push({ id: String(o.id), label: String(o.label) });
  }

  const fields = new Map<string, Field[]>();
  for (const f of sql.all(
    `SELECT f.id, f.section_id, f.type, f.title FROM fields f
     JOIN sections s ON s.id = f.section_id
     WHERE s.notebook_id = ? AND f.deleted_at IS NULL
     ORDER BY f.sort_order`,
    [id],
  )) {
    const key = String(f.section_id);
    if (!fields.has(key)) fields.set(key, []);
    fields.get(key)!.push({
      id: String(f.id),
      title: String(f.title),
      type: f.type as FieldType,
      options: options.get(String(f.id)) ?? [],
    });
  }

  const sections: Section[] = sql
    .all(
      `SELECT id, name FROM sections
       WHERE notebook_id = ? AND deleted_at IS NULL ORDER BY sort_order`,
      [id],
    )
    .map((s) => ({
      id: String(s.id),
      name: String(s.name),
      fields: fields.get(String(s.id)) ?? [],
    }));

  return {
    id,
    name: String(nb.name),
    icon: String(nb.icon),
    summary: {
      title: str(nb.title_field_id),
      photo: str(nb.photo_field_id),
      detail1: str(nb.detail1_field_id),
      detail2: str(nb.detail2_field_id),
      detail3: str(nb.detail3_field_id),
    },
    sections,
  };
}

export function deleteNotebook(sql: Sql, id: string): void {
  const t = now();
  sql.transaction(() => {
    for (const n of sql.all(
      "SELECT id FROM notes WHERE notebook_id = ? AND deleted_at IS NULL",
      [id],
    ))
      markNoteDeleted(sql, String(n.id), t);
    sql.run("UPDATE notebooks SET deleted_at = ?, updated_at = ? WHERE id = ?", [
      t,
      t,
      id,
    ]);
  });
}

// Adds a choice to a list field, or returns the existing one with that name.
export function addOption(sql: Sql, fieldId: string, label: string): Option {
  const clean = label.trim();
  if (!clean) throw new Error("Type a name for the new choice.");
  const existing = sql
    .all(
      "SELECT id, label FROM options WHERE field_id = ? AND deleted_at IS NULL",
      [fieldId],
    )
    .find((o) => String(o.label).toLowerCase() === clean.toLowerCase());
  if (existing) return { id: String(existing.id), label: String(existing.label) };

  const id = newId();
  const t = now();
  sql.run(
    `INSERT INTO options (id, field_id, label, sort_order, created_at, updated_at)
     VALUES (?1, ?2, ?3,
       (SELECT coalesce(max(sort_order), 0) + 1 FROM options WHERE field_id = ?2), ?4, ?4)`,
    [id, fieldId, clean, t],
  );
  return { id, label: clean };
}

/* -------------------------------- notes -------------------------------- */

export function createNote(sql: Sql, notebookId: string): string {
  const id = newId();
  const t = now();
  sql.transaction(() => {
    sql.run("INSERT INTO drafts (note_id) VALUES (?)", [id]);
    sql.run(
      "INSERT INTO notes (id, notebook_id, created_at, updated_at) VALUES (?, ?, ?, ?)",
      [id, notebookId, t, t],
    );
  });
  return id;
}

export function getNote(sql: Sql, id: string): Note | null {
  const note = sql.all(
    `SELECT n.id, n.notebook_id, b.title_field_id FROM notes n
     JOIN notebooks b ON b.id = n.notebook_id AND b.deleted_at IS NULL
     WHERE n.id = ? AND n.deleted_at IS NULL`,
    [id],
  )[0];
  if (!note) return null;
  const title = summaryRows(sql, "v.note_id = ? AND v.field_id = ?", [
    id,
    note.title_field_id,
  ])[0];

  const values: Record<string, FieldValue> = {};
  const at = (fieldId: SqlValue) =>
    (values[String(fieldId)] ??= {
      text: null,
      number: null,
      optionIds: [],
      photoId: null,
    });
  for (const v of sql.all(
    "SELECT field_id, text_value, number_value FROM note_values WHERE note_id = ?",
    [id],
  )) {
    at(v.field_id).text = str(v.text_value);
    at(v.field_id).number = num(v.number_value);
  }
  for (const o of sql.all(
    `SELECT v.field_id, vo.option_id FROM note_value_options vo
     JOIN note_values v ON v.id = vo.note_value_id
     JOIN options o ON o.id = vo.option_id AND o.deleted_at IS NULL
     WHERE v.note_id = ? AND vo.deleted_at IS NULL ORDER BY o.sort_order, o.label`,
    [id],
  ))
    at(o.field_id).optionIds.push(String(o.option_id));
  for (const p of sql.all(
    `SELECT id, field_id FROM photos
     WHERE note_id = ? AND deleted_at IS NULL ORDER BY created_at`,
    [id],
  ))
    at(p.field_id).photoId = String(p.id);

  return {
    id,
    notebookId: String(note.notebook_id),
    title: (title && rowText(title)) ?? "",
    values,
  };
}

function touchNote(sql: Sql, noteId: string, t: number) {
  sql.run("UPDATE notes SET updated_at = ? WHERE id = ?", [t, noteId]);
}

// Creates the note's row for a field if it isn't there yet; returns its id.
function ensureValue(sql: Sql, noteId: string, fieldId: string, t: number): string {
  const id = valueId(noteId, fieldId);
  sql.run(
    `INSERT INTO note_values (id, note_id, field_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    [id, noteId, fieldId, t, t],
  );
  return id;
}

export function setText(
  sql: Sql,
  noteId: string,
  fieldId: string,
  text: string | null,
): void {
  const t = now();
  sql.transaction(() => {
    const id = ensureValue(sql, noteId, fieldId, t);
    sql.run("UPDATE note_values SET text_value = ?, updated_at = ? WHERE id = ?", [
      text?.trim() ? text : null,
      t,
      id,
    ]);
    touchNote(sql, noteId, t);
  });
}

export function setNumber(
  sql: Sql,
  noteId: string,
  fieldId: string,
  value: number | null,
): void {
  const t = now();
  sql.transaction(() => {
    const id = ensureValue(sql, noteId, fieldId, t);
    sql.run("UPDATE note_values SET number_value = ?, updated_at = ? WHERE id = ?", [
      value != null && Number.isFinite(value) ? value : null,
      t,
      id,
    ]);
    touchNote(sql, noteId, t);
  });
}

export function setOption(
  sql: Sql,
  noteId: string,
  fieldId: string,
  optionId: string,
  chosen: boolean,
): void {
  const t = now();
  sql.transaction(() => {
    const value = ensureValue(sql, noteId, fieldId, t);
    sql.run(
      `INSERT INTO note_value_options (id, note_value_id, option_id, created_at, updated_at, deleted_at)
       VALUES (?1, ?2, ?3, ?4, ?4, ?5)
       ON CONFLICT (id)
       DO UPDATE SET deleted_at = ?5, updated_at = ?4`,
      [choiceId(value, optionId), value, optionId, t, chosen ? null : t],
    );
    touchNote(sql, noteId, t);
  });
}

// Deleted photos keep their row, so the deletion can sync, but not their bytes.
export function clearPhotos(sql: Sql, where: string, bind: SqlValue[], t: number) {
  sql.run(
    `UPDATE photos SET bytes = NULL, thumb = NULL, deleted_at = ?, updated_at = ?
     WHERE deleted_at IS NULL AND ${where}`,
    [t, t, ...bind],
  );
}

// Replaces the field's photo; null just removes it. Returns the new photo's id.
export function setPhoto(
  sql: Sql,
  noteId: string,
  fieldId: string,
  photo: { bytes: Uint8Array; thumb: Uint8Array; mime: string } | null,
): string | null {
  const t = now();
  const id = photo ? newId() : null;
  sql.transaction(() => {
    clearPhotos(sql, "note_id = ? AND field_id = ?", [noteId, fieldId], t);
    if (photo)
      sql.run(
        `INSERT INTO photos (id, note_id, field_id, mime, bytes, thumb, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, noteId, fieldId, photo.mime, photo.bytes, photo.thumb, t, t],
      );
    touchNote(sql, noteId, t);
  });
  return id;
}

export function getPhoto(sql: Sql, id: string): Photo | null {
  const p = sql.all(
    "SELECT bytes, mime FROM photos WHERE id = ? AND deleted_at IS NULL",
    [id],
  )[0];
  return p?.bytes instanceof Uint8Array
    ? { bytes: p.bytes, mime: String(p.mime) }
    : null;
}

function markNoteDeleted(sql: Sql, id: string, t: number) {
  clearPhotos(sql, "note_id = ?", [id], t);
  sql.run("UPDATE notes SET deleted_at = ?, updated_at = ? WHERE id = ?", [t, t, id]);
}

export function deleteNote(sql: Sql, id: string): void {
  sql.transaction(() => markNoteDeleted(sql, id, now()));
}

// "+ New note" creates the note straight away so that every edit can be saved
// as it's made. One that was backed out of with nothing in it is hidden from
// lists, and removed here. Only a note started on this device counts: one from
// another device may just not have arrived in full yet.
export function deleteEmptyNotes(sql: Sql, notebookId: string): void {
  sql.transaction(() => {
    for (const n of sql.all(
      `SELECT n.id FROM notes n JOIN drafts d ON d.note_id = n.id
       WHERE n.notebook_id = ? AND n.deleted_at IS NULL AND NOT ${HAS_CONTENT}`,
      [notebookId],
    ))
      markNoteDeleted(sql, String(n.id), now());
  });
}

// For leaving the edit screen, where an older note may have been emptied.
export function deleteNoteIfEmpty(sql: Sql, id: string): void {
  if (sql.all(`SELECT 1 FROM notes n WHERE n.id = ? AND NOT ${HAS_CONTENT}`, [id]).length)
    deleteNote(sql, id);
}

export function listNotes(
  sql: Sql,
  notebookId: string,
  opts: { search?: string; sort?: NoteSort } = {},
): NoteSummary[] {
  const nb = sql.all("SELECT * FROM notebooks WHERE id = ?", [notebookId])[0];
  if (!nb) return [];

  const bind: SqlValue[] = [notebookId];
  let where = `n.notebook_id = ?1 AND n.deleted_at IS NULL AND ${HAS_CONTENT}`;

  // Every word has to appear somewhere in the note: any text, or any choice.
  for (const word of (opts.search ?? "").trim().split(/\s+/).filter(Boolean)) {
    bind.push(`%${word.replace(/[\\%_]/g, "\\$&")}%`);
    const p = `?${bind.length}`;
    where += ` AND (
      EXISTS (SELECT 1 FROM note_values v
              JOIN fields f ON f.id = v.field_id AND f.deleted_at IS NULL
              WHERE v.note_id = n.id AND v.text_value LIKE ${p} ESCAPE '\\')
      OR EXISTS (SELECT 1 FROM note_values v
              JOIN fields f ON f.id = v.field_id AND f.deleted_at IS NULL
              JOIN note_value_options vo ON vo.note_value_id = v.id AND vo.deleted_at IS NULL
              JOIN options o ON o.id = vo.option_id AND o.deleted_at IS NULL
              WHERE v.note_id = n.id AND o.label LIKE ${p} ESCAPE '\\'))`;
  }

  const rating = `(SELECT max(v.number_value) FROM note_values v
    JOIN fields f ON f.id = v.field_id AND f.deleted_at IS NULL
    WHERE v.note_id = n.id AND f.type IN ('stars', 'points100'))`;
  const order =
    opts.sort === "rating" ? `${rating} IS NULL, ${rating} DESC, ` : "";

  bind.push(str(nb.photo_field_id));
  const notes = sql.all(
    `SELECT n.id,
       (SELECT p.thumb FROM photos p WHERE p.note_id = n.id
        AND p.field_id = ?${bind.length} AND p.deleted_at IS NULL
        ORDER BY p.created_at DESC LIMIT 1) AS thumb
     FROM notes n WHERE ${where} ORDER BY ${order} n.created_at DESC, n.rowid DESC`,
    bind,
  );

  // The notebook's summary fields, for every note at once.
  const field = (slot: string) =>
    nb[slot] == null
      ? []
      : summaryRows(sql, "n.notebook_id = ? AND v.field_id = ?", [notebookId, nb[slot]]);

  const titles = new Map(field("title_field_id").map((r) => [String(r.note_id), r]));
  if (opts.sort === "title") {
    // By what's stored rather than shown, so that dates and numbers sort properly.
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    const key = (n: Row) => {
      const r = titles.get(String(n.id));
      return r ? String(r.text ?? r.number_value ?? "") : "";
    };
    notes.sort((a, b) => {
      const [x, y] = [key(a), key(b)];
      return x && y ? collator.compare(x, y) : Number(!x) - Number(!y);
    });
  }

  const details = new Map<string, SummaryDetail[]>();
  for (const slot of ["detail1_field_id", "detail2_field_id", "detail3_field_id"]) {
    for (const d of field(slot)) {
      if (d.text == null && d.number_value == null) continue;
      const key = String(d.note_id);
      if (!details.has(key)) details.set(key, []);
      details.get(key)!.push({
        type: d.type as FieldType,
        text: str(d.text),
        number: num(d.number_value),
      });
    }
  }

  return notes.map((n) => ({
    id: String(n.id),
    title: (titles.has(String(n.id)) && rowText(titles.get(String(n.id))!)) || "",
    details: details.get(String(n.id)) ?? [],
    thumb: n.thumb instanceof Uint8Array ? n.thumb : null,
  }));
}
