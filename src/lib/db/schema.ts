import type { Sql } from "./sql";

// The iPhone app's tables, renamed and made ready to sync:
//
//   ListsTable -> notebooks          NotesInListTable -> notes
//   SectionTable -> sections         ContentInNoteAndControl -> note_values
//   ControlTable -> fields           TagValuesInContent -> note_value_options
//   TagValues -> options             (picture blobs) -> photos
//
// Every row has a random id, so rows made on two devices never collide, and an
// updated_at in milliseconds, so the latest edit can win. Each field of a note
// is its own row, which makes that per field rather than per note. Rows are
// marked with deleted_at rather than removed, so a deletion can sync too.
//
// To change the schema, append a migration. Never edit one that has shipped.
const MIGRATIONS: string[] = [
  `
  CREATE TABLE notebooks (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    icon TEXT NOT NULL,
    sort_order REAL NOT NULL,
    title_field_id TEXT,
    photo_field_id TEXT,
    detail1_field_id TEXT,
    detail2_field_id TEXT,
    detail3_field_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );

  CREATE TABLE sections (
    id TEXT PRIMARY KEY NOT NULL,
    notebook_id TEXT NOT NULL REFERENCES notebooks(id),
    name TEXT NOT NULL,
    sort_order REAL NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE INDEX sections_notebook ON sections(notebook_id);

  CREATE TABLE fields (
    id TEXT PRIMARY KEY NOT NULL,
    section_id TEXT NOT NULL REFERENCES sections(id),
    type TEXT NOT NULL CHECK (type IN ('text', 'longtext', 'number', 'currency',
      'date', 'list', 'photo', 'stars', 'points100', 'link')),
    title TEXT NOT NULL,
    sort_order REAL NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE INDEX fields_section ON fields(section_id);

  CREATE TABLE options (
    id TEXT PRIMARY KEY NOT NULL,
    field_id TEXT NOT NULL REFERENCES fields(id),
    label TEXT NOT NULL,
    sort_order REAL NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE INDEX options_field ON options(field_id);

  CREATE TABLE notes (
    id TEXT PRIMARY KEY NOT NULL,
    notebook_id TEXT NOT NULL REFERENCES notebooks(id),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE INDEX notes_notebook ON notes(notebook_id);

  CREATE TABLE note_values (
    id TEXT PRIMARY KEY NOT NULL,
    note_id TEXT NOT NULL REFERENCES notes(id),
    field_id TEXT NOT NULL REFERENCES fields(id),
    text_value TEXT,
    number_value REAL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (note_id, field_id)
  );

  CREATE TABLE note_value_options (
    id TEXT PRIMARY KEY NOT NULL,
    note_value_id TEXT NOT NULL REFERENCES note_values(id),
    option_id TEXT NOT NULL REFERENCES options(id),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    UNIQUE (note_value_id, option_id)
  );

  CREATE TABLE photos (
    id TEXT PRIMARY KEY NOT NULL,
    note_id TEXT NOT NULL REFERENCES notes(id),
    field_id TEXT NOT NULL REFERENCES fields(id),
    mime TEXT NOT NULL,
    bytes BLOB,
    thumb BLOB,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE INDEX photos_note ON photos(note_id, field_id);
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export function migrate(sql: Sql): void {
  sql.run("PRAGMA foreign_keys = ON");
  const current = Number(sql.all("PRAGMA user_version")[0].user_version);
  if (current > SCHEMA_VERSION) {
    // An older build opened a database that a newer one has upgraded.
    throw new Error("These notes were saved by a newer version of the app.");
  }
  for (let v = current; v < SCHEMA_VERSION; v++) {
    sql.transaction(() => {
      sql.run(MIGRATIONS[v]);
      sql.run(`PRAGMA user_version = ${v + 1}`);
    });
  }
}
