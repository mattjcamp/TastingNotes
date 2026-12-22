// Changing what a notebook is made of. Like ./api, these run in the worker.
import { compatibleTypes } from "../fieldTypes";
import { clearPhotos, newId, now } from "./api";
import type { Sql, SqlValue } from "./sql";
import type { FieldType, SummarySlot } from "./types";

type Table = "notebooks" | "sections" | "fields" | "options";
const SLOTS: SummarySlot[] = ["title", "photo", "detail1", "detail2", "detail3"];

function cleanName(name: string): string {
  const clean = name.trim();
  if (!clean) throw new Error("Type a name first.");
  return clean;
}

const nextOrder = (sql: Sql, table: Table, where = "1", bind: SqlValue[] = []) =>
  sql.all(`SELECT coalesce(max(sort_order), 0) + 1 AS n FROM ${table} WHERE ${where}`, bind)[0]
    .n;

const idsIn = (sql: Sql, table: Table, where = "1", bind: SqlValue[] = []) =>
  sql
    .all(
      `SELECT id FROM ${table} WHERE deleted_at IS NULL AND ${where}
       ORDER BY sort_order, created_at`,
      bind,
    )
    .map((r) => String(r.id));

// Numbers rows in the order given, touching only those that moved.
function reorder(sql: Sql, table: Table, ids: string[]) {
  const t = now();
  ids.forEach((id, i) =>
    sql.run(
      `UPDATE ${table} SET sort_order = ?1, updated_at = ?2 WHERE id = ?3 AND sort_order <> ?1`,
      [i + 1, t, id],
    ),
  );
}

// Swaps a row with its neighbour. Returns false at either end.
function shift(sql: Sql, table: Table, ids: string[], id: string, by: 1 | -1): boolean {
  const from = ids.indexOf(id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= ids.length) return false;
  [ids[from], ids[to]] = [ids[to], ids[from]];
  reorder(sql, table, ids);
  return true;
}

function rename(sql: Sql, table: Table, column: string, id: string, name: string) {
  sql.run(`UPDATE ${table} SET ${column} = ?, updated_at = ? WHERE id = ?`, [
    cleanName(name),
    now(),
    id,
  ]);
}

/* ------------------------------ notebooks ------------------------------ */

// A notebook of your own, with just a name field to begin with.
export function createBlankNotebook(sql: Sql): string {
  const id = newId();
  const t = now();
  sql.transaction(() => {
    sql.run(
      `INSERT INTO notebooks (id, name, icon, sort_order, created_at, updated_at)
       VALUES (?, 'My notebook', '📓', ?, ?, ?)`,
      [id, nextOrder(sql, "notebooks"), t, t],
    );
    const field = addField(sql, addSection(sql, id, "Overview"), "text", "Name");
    setSummaryField(sql, id, "title", field);
  });
  return id;
}

export function renameNotebook(sql: Sql, id: string, name: string): void {
  rename(sql, "notebooks", "name", id, name);
}

export function setNotebookIcon(sql: Sql, id: string, icon: string): void {
  sql.run("UPDATE notebooks SET icon = ?, updated_at = ? WHERE id = ?", [icon, now(), id]);
}

export function moveNotebook(sql: Sql, id: string, by: 1 | -1): void {
  sql.transaction(() => shift(sql, "notebooks", idsIn(sql, "notebooks"), id, by));
}

// Chooses which field fills one part of a note's entry in the list.
export function setSummaryField(
  sql: Sql,
  notebookId: string,
  slot: SummarySlot,
  fieldId: string | null,
): void {
  if (!SLOTS.includes(slot)) throw new Error(`Unknown slot: ${slot}`);
  sql.run(`UPDATE notebooks SET ${slot}_field_id = ?, updated_at = ? WHERE id = ?`, [
    fieldId,
    now(),
    notebookId,
  ]);
}

/* ------------------------------- sections ------------------------------- */

export function addSection(sql: Sql, notebookId: string, name: string): string {
  const id = newId();
  const t = now();
  sql.run(
    `INSERT INTO sections (id, notebook_id, name, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      id,
      notebookId,
      cleanName(name),
      nextOrder(sql, "sections", "notebook_id = ?", [notebookId]),
      t,
      t,
    ],
  );
  return id;
}

export function renameSection(sql: Sql, id: string, name: string): void {
  rename(sql, "sections", "name", id, name);
}

const notebookOfSection = (sql: Sql, id: string) =>
  sql.all("SELECT notebook_id FROM sections WHERE id = ?", [id])[0].notebook_id;

export function moveSection(sql: Sql, id: string, by: 1 | -1): void {
  sql.transaction(() => {
    const siblings = idsIn(sql, "sections", "notebook_id = ?", [notebookOfSection(sql, id)]);
    shift(sql, "sections", siblings, id, by);
  });
}

export function deleteSection(sql: Sql, id: string): void {
  const t = now();
  sql.transaction(() => {
    for (const f of idsIn(sql, "fields", "section_id = ?", [id])) markFieldDeleted(sql, f, t);
    sql.run("UPDATE sections SET deleted_at = ?, updated_at = ? WHERE id = ?", [t, t, id]);
  });
}

/* -------------------------------- fields -------------------------------- */

export function addField(
  sql: Sql,
  sectionId: string,
  type: FieldType,
  title: string,
): string {
  const id = newId();
  const t = now();
  sql.run(
    `INSERT INTO fields (id, section_id, type, title, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      sectionId,
      type,
      cleanName(title),
      nextOrder(sql, "fields", "section_id = ?", [sectionId]),
      t,
      t,
    ],
  );
  return id;
}

export function renameField(sql: Sql, id: string, title: string): void {
  rename(sql, "fields", "title", id, title);
}

export function setFieldType(sql: Sql, id: string, type: FieldType): void {
  const current = sql.all("SELECT type FROM fields WHERE id = ?", [id])[0]?.type as FieldType;
  if (!compatibleTypes(current).includes(type))
    throw new Error("Notes already filled in wouldn't fit that kind of field.");
  sql.run("UPDATE fields SET type = ?, updated_at = ? WHERE id = ?", [type, now(), id]);
}

// Past the first or last place in its section, a field moves to the next one.
export function moveField(sql: Sql, id: string, by: 1 | -1): void {
  sql.transaction(() => {
    const section = String(
      sql.all("SELECT section_id FROM fields WHERE id = ?", [id])[0].section_id,
    );
    const fieldsOf = (s: string) => idsIn(sql, "fields", "section_id = ?", [s]);
    if (shift(sql, "fields", fieldsOf(section), id, by)) return;

    const sections = idsIn(sql, "sections", "notebook_id = ?", [
      notebookOfSection(sql, section),
    ]);
    const next = sections[sections.indexOf(section) + by];
    if (!next) return;
    const ids = fieldsOf(next);
    if (by === 1) ids.unshift(id);
    else ids.push(id);
    sql.run("UPDATE fields SET section_id = ?, updated_at = ? WHERE id = ?", [
      next,
      now(),
      id,
    ]);
    reorder(sql, "fields", ids);
  });
}

// How many notes have something in a field, or in any field of a section.
export function countNotesUsing(
  sql: Sql,
  target: { fieldId: string } | { sectionId: string },
): number {
  const [where, id] =
    "fieldId" in target
      ? ["f.id = ?1", target.fieldId]
      : ["f.section_id = ?1", target.sectionId];
  return Number(
    sql.all(
      `SELECT count(DISTINCT note_id) AS n FROM (
         SELECT v.note_id FROM note_values v JOIN fields f ON f.id = v.field_id
         WHERE ${where} AND f.deleted_at IS NULL
           AND (v.text_value IS NOT NULL OR v.number_value IS NOT NULL OR EXISTS (
             SELECT 1 FROM note_value_options vo
             WHERE vo.note_value_id = v.id AND vo.deleted_at IS NULL))
         UNION ALL
         SELECT p.note_id FROM photos p JOIN fields f ON f.id = p.field_id
         WHERE ${where} AND f.deleted_at IS NULL AND p.deleted_at IS NULL
       ) JOIN notes n ON n.id = note_id AND n.deleted_at IS NULL`,
      [id],
    )[0].n,
  );
}

function markFieldDeleted(sql: Sql, id: string, t: number) {
  clearPhotos(sql, "field_id = ?", [id], t);
  sql.run("UPDATE fields SET deleted_at = ?, updated_at = ? WHERE id = ?", [t, t, id]);
  for (const slot of SLOTS)
    sql.run(
      `UPDATE notebooks SET ${slot}_field_id = NULL, updated_at = ? WHERE ${slot}_field_id = ?`,
      [t, id],
    );
}

export function deleteField(sql: Sql, id: string): void {
  sql.transaction(() => markFieldDeleted(sql, id, now()));
}

/* ------------------------------ list choices ------------------------------ */

export function renameOption(sql: Sql, id: string, label: string): void {
  rename(sql, "options", "label", id, label);
}

export function deleteOption(sql: Sql, id: string): void {
  const t = now();
  sql.run("UPDATE options SET deleted_at = ?, updated_at = ? WHERE id = ?", [t, t, id]);
}
