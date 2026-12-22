import { readFileSync } from "node:fs";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { beforeEach, describe, expect, it } from "vitest";
import * as api from "./api";
import { isBackup, previewBackup, restoreBackup } from "./backup";
import { openBytes, type Db } from "./bytes";
import { importLegacy, isLegacy, legacyPictures, previewLegacy } from "./legacy";
import { migrate } from "./schema";
import { wrapDb, type Sql, type SqlValue } from "./sql";
import * as structure from "./structure";
import type { Field, Notebook } from "./types";

const sqlite3 = await sqlite3InitModule();
let db: Db;
let sql: Sql;

beforeEach(() => {
  db = new sqlite3.oo1.DB(":memory:");
  sql = wrapDb(db);
  migrate(sql);
});

const field = (nb: Notebook, title: string): Field =>
  nb.sections.flatMap((s) => s.fields).find((f) => f.title === title)!;
const PNG = new Uint8Array([0x89, 0x50, 1, 2, 3]);
const THUMB = new Uint8Array([9]);

describe("importing from the iPhone app", () => {
  // The iPhone app's own empty database, filled with made-up notes.
  let old: Sql;
  beforeEach(() => {
    old = wrapDb(openBytes(sqlite3, readFileSync("ios/TastingNotes/paddb.sql")));
    const add = (table: string, rows: Record<string, SqlValue>[]) =>
      rows.forEach((r) =>
        old.run(
          `INSERT INTO ${table} (${Object.keys(r)}) VALUES (${Object.keys(r).map(() => "?")})`,
          Object.values(r),
        ),
      );
    add("ListsTable", [
      // Badges are stored as text in the real files.
      {
        pk: 1,
        ListName: "My Wines",
        ListOrder: 1,
        NoteBadge1Control_fk: "10",
        NoteBadge2Control_fk: "11",
        NoteBadge3Control_fk: "13",
        NoteBadge4Control_fk: "99", // since deleted
        NoteImageBadgeControl_fk: "12",
      },
      { pk: 2, ListName: "Trips", ListOrder: 0, NoteBadge1Control_fk: "20" },
    ]);
    add("SectionTable", [
      { pk: 1, fk_ToListsTable: 1, SectionName: "Second", SectionOrder: 1 },
      { pk: 2, fk_ToListsTable: 1, SectionName: "First", SectionOrder: 0 },
      { pk: 3, fk_ToListsTable: 2, SectionName: "Overview", SectionOrder: 0 },
    ]);
    const control = (pk: number, s: number, type: string | null, title: string) => ({
      pk,
      fk_ToSectionTable: s,
      ControlType: type,
      ControlTitle: title,
      ControlOrder: pk,
    });
    add("ControlTable", [
      control(10, 2, "SmallText", "Name"),
      control(11, 2, "List", "Grapes"),
      control(12, 2, "Picture", "Label"),
      control(13, 2, "5StarRating", "Stars"),
      control(14, 1, "100PointScale", "Score"),
      control(15, 1, "Currency", "Price"),
      control(16, 1, "Date", "Opened"),
      control(17, 1, "MultiText", "Comments"),
      control(18, 1, "WebView", "Site"),
      control(19, 1, null, "No type"),
      control(20, 3, "Date", "When"),
    ]);
    add("TagValues", [
      { pk: 1, fk_ToControlTable: 11, TagValueOrder: 0, TagValueText: "Merlot" },
      { pk: 2, fk_ToControlTable: 11, TagValueOrder: 0, TagValueText: "Shiraz" },
    ]);
    add("NotesInListTable", [
      { pk: 1, fk_ToListsTable: 1, NoteOrder: 1 },
      { pk: 2, fk_ToListsTable: 1, NoteOrder: 0 },
      { pk: 3, fk_ToListsTable: 2, NoteOrder: null },
    ]);
    const noon = (Date.UTC(2010, 5, 15, 12) - Date.UTC(2001, 0, 1)) / 1000;
    const content = (
      pk: number,
      note: number,
      fk: number,
      text: SqlValue,
      number: SqlValue = null,
    ) => ({
      pk,
      fk_ToNotesInListTable: note,
      fk_ToControlTable: fk,
      ContentTextValue: text,
      ContentNumValue: number,
    });
    add("ContentInNoteAndControl", [
      content(1, 1, 10, "It's a red"),
      content(2, 1, 11, "left over from when this was text"),
      content(3, 1, 12, null, PNG),
      content(4, 1, 13, null, 4),
      content(5, 1, 14, null, 91),
      content(6, 1, 15, null, 12.5),
      content(7, 1, 16, null, noon),
      content(8, 1, 17, "Line one\nLine two"),
      content(9, 1, 18, "example.com"),
      content(10, 1, 19, "plain"),
      content(11, 2, 10, "Older"),
      content(12, 2, 13, null, 0),
      content(13, 3, 20, null, noon),
    ]);
    add("TagValuesInContent", [
      { fk_To_TagValues: 2, fk_To_ContentInNoteAndControl: 2 },
      { fk_To_TagValues: 1, fk_To_ContentInNoteAndControl: 2 },
    ]);
  });

  const run = (keys: string[]) => {
    const photos = new Map(
      [...legacyPictures(old, keys)].map((p) => [p.pk, { mime: "image/png", thumb: THUMB }]),
    );
    return importLegacy(sql, old, keys, photos);
  };

  it("recognises the file and previews its notebooks", () => {
    expect(isLegacy(old)).toBe(true);
    expect(isBackup(old)).toBe(false);
    structure.renameNotebook(sql, structure.createBlankNotebook(sql), "trips");
    expect(previewLegacy(sql, old).notebooks).toEqual([
      { key: "2", name: "Trips", icon: "📓", noteCount: 1, exists: true },
      { key: "1", name: "My Wines", icon: "🍷", noteCount: 2, exists: false },
    ]);
  });

  it("brings across structure, values, photos and order", () => {
    expect(run(["1"])).toEqual({ notebooks: 1, notes: 2, photos: 1, skipped: 1 });
    const nb = api.getNotebook(sql, api.listNotebooks(sql)[0].id)!;
    expect(nb.sections.map((s) => [s.name, s.fields.map((f) => f.type)])).toEqual([
      ["First", ["text", "list", "photo", "stars"]],
      ["Second", ["points100", "currency", "date", "longtext", "link", "text"]],
    ]);
    expect(nb.summary).toEqual({
      title: field(nb, "Name").id,
      photo: field(nb, "Label").id,
      detail1: field(nb, "Grapes").id,
      detail2: field(nb, "Stars").id,
      detail3: null,
    });

    const list = api.listNotes(sql, nb.id);
    expect(list.map((n) => n.title)).toEqual(["It's a red", "Older"]);
    expect(list[0].thumb).toEqual(THUMB);
    expect(list[0].details.map((d) => d.text ?? d.number)).toEqual(["Merlot, Shiraz", 4]);

    const { values } = api.getNote(sql, list[0].id)!;
    const at = (title: string) => values[field(nb, title).id];
    expect(at("Score").number).toBe(91);
    expect(at("Price").number).toBe(12.5);
    expect(at("Opened")).toMatchObject({ text: "2010-06-15", number: null });
    expect(at("Comments").text).toBe("Line one\nLine two");
    expect(at("Site").text).toBe("example.com");
    expect(at("No type").text).toBe("plain");
    expect(at("Grapes").text).toBeNull();
    expect(api.getPhoto(sql, at("Label").photoId!)).toEqual({ bytes: PNG, mime: "image/png" });
    expect(api.getNote(sql, list[1].id)!.values[field(nb, "Stars").id].number).toBeNull();
  });

  it("shows a date as the title when that's what the notebook used", () => {
    run(["2"]);
    const [nb] = api.listNotebooks(sql);
    expect(nb.name).toBe("Trips");
    const [note] = api.listNotes(sql, nb.id, { sort: "title" });
    expect(note.title).toContain("2010");
    expect(api.getNote(sql, note.id)!.title).toBe(note.title);
  });

  it("rejects files that aren't databases", () => {
    expect(() => openBytes(sqlite3, new TextEncoder().encode("hello, this is text"))).toThrow(
      /isn't a Tasting Notes file/,
    );
  });
});

describe("backups", () => {
  let nb: Notebook;
  let note: string;
  const backup = () => {
    const file = wrapDb(
      openBytes(sqlite3, sqlite3.capi.sqlite3_js_db_export(db.pointer!) as Uint8Array),
    );
    expect(isBackup(file)).toBe(true);
    return file;
  };
  const wait = () => new Promise((r) => setTimeout(r, 3)); // so edit times differ
  const read = (id = note) => {
    const n = api.getNote(sql, id);
    return n && {
      name: n.title,
      rating: n.values[field(nb, "Rating").id]?.number ?? null,
      types: n.values[field(nb, "Wine Type").id]?.optionIds.length ?? 0,
      photo: !!n.values[field(nb, "Wine Bottle Label").id]?.photoId,
    };
  };

  beforeEach(async () => {
    nb = api.getNotebook(sql, api.createNotebookFromStarter(sql, "wine"))!;
    note = api.createNote(sql, nb.id);
    api.setText(sql, note, field(nb, "Wine Name").id, "Original");
    api.setNumber(sql, note, field(nb, "Rating").id, 3);
    const type = field(nb, "Wine Type");
    api.setOption(sql, note, type.id, type.options[0].id, true);
    api.setPhoto(sql, note, field(nb, "Wine Bottle Label").id, {
      bytes: PNG,
      thumb: THUMB,
      mime: "image/png",
    });
    await wait();
  });
  const full = { name: "Original", rating: 3, types: 1, photo: true };

  it("restores onto an empty device", () => {
    const file = backup();
    sql = wrapDb(new sqlite3.oo1.DB(":memory:"));
    migrate(sql);
    expect(previewBackup(sql, file).notebooks).toMatchObject([
      { key: nb.id, name: "Wines", noteCount: 1, exists: false },
    ]);
    expect(restoreBackup(sql, file, [nb.id])).toEqual({
      notebooks: 1,
      notes: 1,
      photos: 1,
      skipped: 0,
    });
    expect(read()).toEqual(full);
    expect(api.getNotebook(sql, nb.id)).toEqual(nb);
  });

  it("changes nothing when everything is already here", () => {
    expect(restoreBackup(sql, backup(), [nb.id])).toMatchObject({ notes: 0, photos: 0 });
    expect(read()).toEqual(full);
  });

  it("brings back a deleted note and a deleted notebook, photos included", async () => {
    const file = backup();
    api.deleteNote(sql, note);
    restoreBackup(sql, file, [nb.id]);
    expect(read()).toEqual(full);
    await wait();
    api.deleteNotebook(sql, nb.id);
    expect(previewBackup(sql, file).notebooks[0].exists).toBe(false);
    restoreBackup(sql, file, [nb.id]);
    expect(read()).toEqual(full);
    expect(api.listNotes(sql, nb.id)[0].thumb).toEqual(THUMB);
  });

  it("keeps later edits and notes that aren't in the backup", async () => {
    const file = backup();
    api.setText(sql, note, field(nb, "Wine Name").id, "Renamed");
    api.setPhoto(sql, note, field(nb, "Wine Bottle Label").id, null);
    const newer = api.createNote(sql, nb.id);
    api.setText(sql, newer, field(nb, "Wine Name").id, "Newer");
    restoreBackup(sql, file, [nb.id]);
    expect(read()).toEqual({ ...full, name: "Renamed", photo: false });
    expect(read(newer)?.name).toBe("Newer");
  });

  it("restores only the notebooks chosen", () => {
    const beer = api.createNotebookFromStarter(sql, "beer");
    const file = backup();
    api.deleteNotebook(sql, nb.id);
    api.deleteNotebook(sql, beer);
    restoreBackup(sql, file, [beer]);
    expect(api.listNotebooks(sql).map((n) => n.id)).toEqual([beer]);
  });
});
