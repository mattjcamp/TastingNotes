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
export const SYNCED_TABLES = [
  "notebooks",
  "sections",
  "fields",
  "options",
  "notes",
  "note_values",
  "note_value_options",
  "photos",
] as const;
export type SyncedTable = (typeof SYNCED_TABLES)[number];

// Every write is noted in `outbox` until it has been sent. `rev` tells whether
// a row was edited again while it was being sent. Writes that sync itself makes
// set `applying`, so what arrives isn't sent straight back.
const syncTriggers = (t: SyncedTable) => `
  CREATE TRIGGER ${t}_added AFTER INSERT ON ${t}
  WHEN (SELECT applying FROM sync_state) = 0 BEGIN
    INSERT INTO outbox (table_name, row_id) VALUES ('${t}', NEW.id)
      ON CONFLICT (table_name, row_id) DO UPDATE SET rev = rev + 1;
  END;
  CREATE TRIGGER ${t}_changed AFTER UPDATE ON ${t}
  WHEN (SELECT applying FROM sync_state) = 0 BEGIN
    INSERT INTO outbox (table_name, row_id) VALUES ('${t}', NEW.id)
      ON CONFLICT (table_name, row_id) DO UPDATE SET rev = rev + 1;
  END;
  -- An edit always counts as later than the version it was made to, even if
  -- this device's clock is behind the one that made that version.
  CREATE TRIGGER ${t}_later AFTER UPDATE ON ${t}
  WHEN (SELECT applying FROM sync_state) = 0 AND NEW.updated_at <= OLD.updated_at BEGIN
    UPDATE ${t} SET updated_at = OLD.updated_at + 1 WHERE id = NEW.id;
  END;
  INSERT INTO outbox (table_name, row_id) SELECT '${t}', id FROM ${t};
`;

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

  // Syncing. The ids of a note's values are now made from what they belong to,
  // so two devices that fill in the same field are editing the same row.
  `
  PRAGMA defer_foreign_keys = ON;
  UPDATE note_value_options SET note_value_id =
    (SELECT v.note_id || ':' || v.field_id FROM note_values v WHERE v.id = note_value_id);
  UPDATE note_value_options SET id = note_value_id || ':' || option_id;
  UPDATE note_values SET id = note_id || ':' || field_id;

  -- One row. \`owner\` is the account these notes sync with, and \`cursor\` the
  -- last change received from it.
  CREATE TABLE sync_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    owner TEXT,
    cursor INTEGER NOT NULL DEFAULT 0,
    last_synced INTEGER,
    applying INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO sync_state (id) VALUES (1);

  CREATE TABLE outbox (
    table_name TEXT NOT NULL,
    row_id TEXT NOT NULL,
    rev INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (table_name, row_id)
  ) WITHOUT ROWID;

  -- New notes that have never had anything in them. These aren't sent.
  CREATE TABLE drafts (note_id TEXT PRIMARY KEY NOT NULL) WITHOUT ROWID;
  INSERT INTO drafts SELECT n.id FROM notes n WHERE n.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM photos p WHERE p.note_id = n.id AND p.deleted_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM note_values v WHERE v.note_id = n.id
      AND (v.text_value IS NOT NULL OR v.number_value IS NOT NULL
        OR EXISTS (SELECT 1 FROM note_value_options vo
                   WHERE vo.note_value_id = v.id AND vo.deleted_at IS NULL)));
  ` + SYNCED_TABLES.map(syncTriggers).join(""),
];

export const SCHEMA_VERSION = MIGRATIONS.length;

// `upTo` is for tests that start from an older version.
export function migrate(sql: Sql, upTo = SCHEMA_VERSION): void {
  sql.run("PRAGMA foreign_keys = ON");
  const current = Number(sql.all("PRAGMA user_version")[0].user_version);
  if (current > SCHEMA_VERSION) {
    // An older build opened a database that a newer one has upgraded.
    throw new Error("These notes were saved by a newer version of the app.");
  }
  for (let v = current; v < upTo; v++) {
    sql.transaction(() => {
      sql.run(MIGRATIONS[v]);
      sql.run(`PRAGMA user_version = ${v + 1}`);
    });
  }
}
