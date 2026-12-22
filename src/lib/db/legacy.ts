// Reads a notes file from the original iPhone app (paddb.sql, which is a SQLite
// database whatever its name says) into the current tables.
import { choiceId, newId, now, num, str, valueId } from "./api";
import type { Row, Sql, SqlValue } from "./sql";
import { STARTERS } from "./starters";
import type { FieldType, ImportPreview, ImportResult } from "./types";

const TYPES: Record<string, FieldType> = {
  SmallText: "text",
  MultiText: "longtext",
  Numeric: "number",
  Currency: "currency",
  Date: "date",
  List: "list",
  Picture: "photo",
  "5StarRating": "stars",
  "100PointScale": "points100",
  WebView: "link",
};

// The old app counted dates in seconds from 2001 and showed them in local time.
const EPOCH_2001 = Date.UTC(2001, 0, 1);
export function legacyDate(seconds: number): string {
  const d = new Date(EPOCH_2001 + seconds * 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${String(d.getFullYear()).padStart(4, "0")}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function isLegacy(old: Sql): boolean {
  const names = new Set(
    old.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name),
  );
  return ["ListsTable", "ControlTable", "ContentInNoteAndControl"].every((n) =>
    names.has(n),
  );
}

const notebookRows = (old: Sql) =>
  old.all("SELECT * FROM ListsTable ORDER BY ListOrder, pk");
const nameOf = (row: Row) => str(row.ListName)?.trim() || "Untitled";

// The old app had no icons. Starter notebooks get theirs back by name.
function iconFor(name: string): string {
  const n = name.toLowerCase();
  const starter = STARTERS.find((s) => s.key !== "notes" && n.includes(s.key.replace(/s$/, "")));
  return starter?.icon ?? "📓";
}

export function previewLegacy(sql: Sql, old: Sql): ImportPreview {
  const mine = new Set(
    sql
      .all("SELECT name FROM notebooks WHERE deleted_at IS NULL")
      .map((r) => String(r.name).toLowerCase()),
  );
  return {
    kind: "iphone",
    notebooks: notebookRows(old).map((nb) => ({
      key: String(nb.pk),
      name: nameOf(nb),
      icon: iconFor(nameOf(nb)),
      noteCount: Number(
        old.all("SELECT count(*) AS n FROM NotesInListTable WHERE fk_ToListsTable = ?", [
          nb.pk,
        ])[0].n,
      ),
      exists: mine.has(nameOf(nb).toLowerCase()),
    })),
  };
}

export type LegacyPhoto = { mime: string; thumb: Uint8Array };

// Every picture in the chosen notebooks, for making thumbnails beforehand.
export function* legacyPictures(old: Sql, keys: string[]) {
  for (const key of keys)
    for (const r of old.all(
      `SELECT c.pk FROM ContentInNoteAndControl c
       JOIN NotesInListTable n ON n.pk = c.fk_ToNotesInListTable
       JOIN ControlTable k ON k.pk = c.fk_ToControlTable
       WHERE n.fk_ToListsTable = ? AND k.ControlType = 'Picture'
         AND typeof(c.ContentNumValue) = 'blob'`,
      [Number(key)],
    ))
      yield {
        pk: Number(r.pk),
        bytes: old.all("SELECT ContentNumValue AS b FROM ContentInNoteAndControl WHERE pk = ?", [
          r.pk,
        ])[0].b as Uint8Array,
      };
}

export function importLegacy(
  sql: Sql,
  old: Sql,
  keys: string[],
  photos: Map<number, LegacyPhoto>,
): ImportResult {
  const result: ImportResult = { notebooks: 0, notes: 0, photos: 0, skipped: 0 };
  const t = now();
  const insert = (table: string, row: Record<string, SqlValue>) => {
    const cols = Object.keys(row);
    sql.run(
      `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
      Object.values(row),
    );
  };
  const stamp = { created_at: t, updated_at: t };

  sql.transaction(() => {
    let order = Number(
      sql.all("SELECT coalesce(max(sort_order), 0) AS n FROM notebooks")[0].n,
    );
    for (const nb of notebookRows(old).filter((r) => keys.includes(String(r.pk)))) {
      const notebookId = newId();
      insert("notebooks", {
        id: notebookId,
        name: nameOf(nb),
        icon: iconFor(nameOf(nb)),
        sort_order: ++order,
        ...stamp,
      });
      result.notebooks++;

      const fields = new Map<number, { id: string; type: FieldType }>();
      const options = new Map<number, { id: string; fieldPk: number }>();

      old
        .all(
          "SELECT * FROM SectionTable WHERE fk_ToListsTable = ? ORDER BY SectionOrder, pk",
          [nb.pk],
        )
        .forEach((s, si) => {
          const sectionId = newId();
          insert("sections", {
            id: sectionId,
            notebook_id: notebookId,
            name: str(s.SectionName)?.trim() || "Section",
            sort_order: si + 1,
            ...stamp,
          });
          old
            .all(
              "SELECT * FROM ControlTable WHERE fk_ToSectionTable = ? ORDER BY ControlOrder, pk",
              [s.pk],
            )
            .forEach((c, ci) => {
              // The old app treated a field with no type as small text.
              const field = { id: newId(), type: TYPES[String(c.ControlType)] ?? "text" };
              fields.set(Number(c.pk), field);
              insert("fields", {
                id: field.id,
                section_id: sectionId,
                type: field.type,
                title: str(c.ControlTitle)?.trim() || "Untitled",
                sort_order: ci + 1,
                ...stamp,
              });
              if (field.type !== "list") return;
              old
                .all(
                  `SELECT * FROM TagValues WHERE fk_ToControlTable = ?
                   ORDER BY TagValueOrder, pk`,
                  [c.pk],
                )
                .forEach((o, oi) => {
                  const label = str(o.TagValueText)?.trim();
                  if (!label) return;
                  const id = newId();
                  options.set(Number(o.pk), { id, fieldPk: Number(c.pk) });
                  insert("options", {
                    id,
                    field_id: field.id,
                    label,
                    sort_order: oi + 1,
                    ...stamp,
                  });
                });
            });
        });

      const slot = (column: string, photo = false) => {
        const f = fields.get(Number(nb[column]));
        return f && (f.type === "photo") === photo ? f.id : null;
      };
      sql.run(
        `UPDATE notebooks SET title_field_id = ?, photo_field_id = ?, detail1_field_id = ?,
           detail2_field_id = ?, detail3_field_id = ? WHERE id = ?`,
        [
          slot("NoteBadge1Control_fk"),
          slot("NoteImageBadgeControl_fk", true),
          slot("NoteBadge2Control_fk"),
          slot("NoteBadge3Control_fk"),
          slot("NoteBadge4Control_fk"),
          notebookId,
        ],
      );

      // The old app didn't record when a note was made, but it did add new ones
      // at the end. Spacing them a moment apart keeps that order.
      const notes = old.all(
        "SELECT pk FROM NotesInListTable WHERE fk_ToListsTable = ? ORDER BY NoteOrder, pk",
        [nb.pk],
      );
      notes.forEach((n, ni) => {
        const noteId = newId();
        insert("notes", {
          id: noteId,
          notebook_id: notebookId,
          created_at: t - notes.length + ni,
          updated_at: t,
        });
        result.notes++;

        const seen = new Set<string>();
        for (const c of old.all(
          `SELECT pk, fk_ToControlTable, ContentTextValue, ContentNumValue,
                  typeof(ContentNumValue) AS kind
           FROM ContentInNoteAndControl WHERE fk_ToNotesInListTable = ? ORDER BY pk`,
          [n.pk],
        )) {
          const fieldPk = Number(c.fk_ToControlTable);
          const field = fields.get(fieldPk);
          const text = str(c.ContentTextValue)?.trim() ? str(c.ContentTextValue) : null;
          const number = c.kind === "blob" ? null : num(c.ContentNumValue);
          const usesText = field && ["text", "longtext", "link"].includes(field.type);
          const usesNumber =
            field &&
            ["number", "currency", "stars", "points100", "date"].includes(field.type);

          // A second row for the same field was never shown either.
          if (!field || seen.has(field.id)) {
            if (text || c.ContentNumValue != null) result.skipped++;
            continue;
          }
          seen.add(field.id);

          if (text && !usesText) result.skipped++;
          if (c.kind === "blob" ? field.type !== "photo" : number != null && !usesNumber)
            result.skipped++;

          if (field.type === "photo") {
            const photo = photos.get(Number(c.pk));
            if (c.kind !== "blob") continue;
            if (!photo) {
              result.skipped++; // not a readable picture
              continue;
            }
            insert("photos", {
              id: newId(),
              note_id: noteId,
              field_id: field.id,
              mime: photo.mime,
              bytes: c.ContentNumValue,
              thumb: photo.thumb,
              ...stamp,
            });
            result.photos++;
            continue;
          }

          const value = valueId(noteId, field.id);
          const shown =
            number != null && Number.isFinite(number) && !(field.type === "stars" && number <= 0)
              ? number
              : null;
          insert("note_values", {
            id: value,
            note_id: noteId,
            field_id: field.id,
            text_value:
              field.type === "date"
                ? shown == null
                  ? null
                  : legacyDate(shown)
                : usesText
                  ? text
                  : null,
            number_value: usesNumber && field.type !== "date" ? shown : null,
            ...stamp,
          });
          if (field.type === "list") {
            const chosen = new Set<string>();
            for (const o of old.all(
              "SELECT fk_To_TagValues AS pk FROM TagValuesInContent WHERE fk_To_ContentInNoteAndControl = ?",
              [c.pk],
            )) {
              const option = options.get(Number(o.pk));
              if (!option || option.fieldPk !== fieldPk || chosen.has(option.id)) continue;
              chosen.add(option.id);
              insert("note_value_options", {
                id: choiceId(value, option.id),
                note_value_id: value,
                option_id: option.id,
                ...stamp,
              });
            }
          }
        }
      });
    }
  });
  return result;
}
