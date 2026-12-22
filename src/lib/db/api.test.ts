import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { beforeEach, describe, expect, it } from "vitest";
import * as api from "./api";
import { migrate, SCHEMA_VERSION } from "./schema";
import { wrapDb, type Sql } from "./sql";
import { STARTERS } from "./starters";
import type { Field, Notebook } from "./types";

const sqlite3 = await sqlite3InitModule();
let sql: Sql;

beforeEach(() => {
  sql = wrapDb(new sqlite3.oo1.DB(":memory:"));
  migrate(sql);
});

function notebook(key: string): Notebook {
  return api.getNotebook(sql, api.createNotebookFromStarter(sql, key))!;
}
function field(nb: Notebook, title: string): Field {
  return nb.sections.flatMap((s) => s.fields).find((f) => f.title === title)!;
}
function option(f: Field, label: string): string {
  return f.options.find((o) => o.label === label)!.id;
}
function wine(nb: Notebook, name: string, stars?: number): string {
  const id = api.createNote(sql, nb.id);
  api.setText(sql, id, field(nb, "Wine Name").id, name);
  if (stars) api.setNumber(sql, id, field(nb, "Rating").id, stars);
  return id;
}
const titles = (nb: Notebook, opts?: Parameters<typeof api.listNotes>[2]) =>
  api.listNotes(sql, nb.id, opts).map((n) => n.title);

const PHOTO = {
  bytes: new Uint8Array([1, 2, 3]),
  thumb: new Uint8Array([4]),
  mime: "image/jpeg",
};

describe("schema", () => {
  it("records its version and can be opened again", () => {
    migrate(sql);
    expect(sql.all("PRAGMA user_version")[0].user_version).toBe(SCHEMA_VERSION);
  });

  it("refuses a database from a newer version of the app", () => {
    sql.run(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    expect(() => migrate(sql)).toThrow(/newer version/);
  });
});

describe("starter notebooks", () => {
  it.each(STARTERS.map((s) => [s.key, s] as const))("creates %s", (key, starter) => {
    const nb = notebook(key);
    expect(
      nb.sections.map((s) => ({
        name: s.name,
        fields: s.fields.map((f) => [f.title, f.type, f.options.map((o) => o.label)]),
      })),
    ).toEqual(
      starter.sections.map((s) => ({
        name: s.name,
        fields: s.fields.map((f) => [f.title, f.type, f.options ?? []]),
      })),
    );
    expect(nb.summary.title).toBe(nb.sections[0].fields[0].id);
  });
});

describe("notes", () => {
  it("round-trips every kind of value", () => {
    const nb = notebook("wine");
    const id = wine(nb, "Example Red", 4);
    const type = field(nb, "Wine Type");
    api.setNumber(sql, id, field(nb, "Price").id, 12.5);
    api.setOption(sql, id, type.id, option(type, "White"), true);
    api.setOption(sql, id, type.id, option(type, "Red"), true);
    const photoId = api.setPhoto(sql, id, field(nb, "Wine Bottle Label").id, PHOTO);

    const note = api.getNote(sql, id)!;
    expect(note.title).toBe("Example Red");
    expect(note.values[field(nb, "Rating").id].number).toBe(4);
    expect(note.values[field(nb, "Price").id].number).toBe(12.5);
    expect(note.values[type.id].optionIds).toEqual([
      option(type, "Red"),
      option(type, "White"),
    ]);
    expect(note.values[field(nb, "Wine Bottle Label").id].photoId).toBe(photoId);
    expect(api.getPhoto(sql, photoId!)).toEqual({ bytes: PHOTO.bytes, mime: PHOTO.mime });
  });

  it("summarises notes for the list", () => {
    const nb = notebook("wine");
    const id = wine(nb, "Example Red", 4);
    const type = field(nb, "Wine Type");
    api.setText(sql, id, field(nb, "Comments").id, "Cherry");
    for (const label of ["Sparkling", "Red"])
      api.setOption(sql, id, type.id, option(type, label), true);
    api.setPhoto(sql, id, field(nb, "Wine Bottle Label").id, PHOTO);

    expect(api.listNotes(sql, nb.id)).toEqual([
      {
        id,
        title: "Example Red",
        thumb: PHOTO.thumb,
        details: [
          { type: "list", text: "Red, Sparkling", number: null },
          { type: "stars", text: null, number: 4 },
          { type: "longtext", text: "Cherry", number: null },
        ],
      },
    ]);
  });

  it("shows each note only its own choices", () => {
    const nb = notebook("wine");
    const type = field(nb, "Wine Type");
    const region = field(nb, "Region");
    const red = wine(nb, "Example Red");
    api.setOption(sql, red, type.id, option(type, "Red"), true);
    api.setOption(sql, red, region.id, option(region, "Italy"), true);
    const white = wine(nb, "Example White");
    api.setOption(sql, white, type.id, option(type, "White"), true);
    api.setOption(sql, white, type.id, option(type, "Sparkling"), true);

    const shown = Object.fromEntries(
      api.listNotes(sql, nb.id).map((n) => [n.title, n.details.map((d) => d.text)]),
    );
    expect(shown).toEqual({
      "Example Red": ["Red"],
      "Example White": ["White, Sparkling"],
    });
  });

  it("clears values, choices and photos", () => {
    const nb = notebook("wine");
    const id = wine(nb, "Example", 3);
    const type = field(nb, "Wine Type");
    const label = field(nb, "Wine Bottle Label").id;
    api.setOption(sql, id, type.id, option(type, "Red"), true);
    api.setOption(sql, id, type.id, option(type, "Red"), false);
    api.setNumber(sql, id, field(nb, "Rating").id, null);
    const photoId = api.setPhoto(sql, id, label, PHOTO)!;
    api.setPhoto(sql, id, label, null);

    const note = api.getNote(sql, id)!;
    expect(note.values[type.id].optionIds).toEqual([]);
    expect(note.values[field(nb, "Rating").id].number).toBeNull();
    expect(note.values[label]?.photoId ?? null).toBeNull();
    expect(api.getPhoto(sql, photoId)).toBeNull();
    expect(sql.all("SELECT bytes, thumb FROM photos")).toEqual([
      { bytes: null, thumb: null },
    ]);

    // Choosing it again after removing it works.
    api.setOption(sql, id, type.id, option(type, "Red"), true);
    expect(api.getNote(sql, id)!.values[type.id].optionIds).toHaveLength(1);
  });

  it("drops notes that were never filled in, and only those", () => {
    const nb = notebook("wine");
    wine(nb, "Kept");
    const photoOnly = api.createNote(sql, nb.id);
    api.setPhoto(sql, photoOnly, field(nb, "Wine Bottle Label").id, PHOTO);
    const empty = api.createNote(sql, nb.id);
    api.setText(sql, empty, field(nb, "Wine Name").id, "   ");
    expect(api.listNotes(sql, nb.id)).toHaveLength(2);
    api.deleteEmptyNotes(sql, nb.id);
    expect(api.getNote(sql, empty)).toBeNull();
    expect(api.getNote(sql, photoOnly)).not.toBeNull();
    expect(api.listNotebooks(sql)[0].noteCount).toBe(2);
  });

  it("adds list choices without duplicating them", () => {
    const type = field(notebook("wine"), "Wine Type");
    const added = api.addOption(sql, type.id, " Orange ");
    expect(added.label).toBe("Orange");
    expect(api.addOption(sql, type.id, "orange").id).toBe(added.id);
    expect(() => api.addOption(sql, type.id, " ")).toThrow();
  });
});

describe("search and sort", () => {
  it("matches every word, in text or list choices", () => {
    const nb = notebook("wine");
    const a = wine(nb, "Hilltop Blend");
    wine(nb, "Valley Blend");
    const grapes = field(nb, "Varietals");
    api.setOption(sql, a, grapes.id, option(grapes, "Merlot"), true);
    expect(titles(nb, { search: "blend" })).toHaveLength(2);
    expect(titles(nb, { search: "merlot BLEND" })).toEqual(["Hilltop Blend"]);
    expect(titles(nb, { search: "merlot valley" })).toEqual([]);
  });

  it("treats % and _ as ordinary characters", () => {
    const nb = notebook("wine");
    wine(nb, "100% Grenache");
    wine(nb, "Plain");
    expect(titles(nb, { search: "%" })).toEqual(["100% Grenache"]);
    expect(titles(nb, { search: "_" })).toEqual([]);
  });

  it("sorts by newest, name and rating", () => {
    const nb = notebook("wine");
    wine(nb, "banana", 2);
    wine(nb, "Apple");
    wine(nb, "cherry", 5);
    expect(titles(nb)).toEqual(["cherry", "Apple", "banana"]);
    expect(titles(nb, { sort: "title" })).toEqual(["Apple", "banana", "cherry"]);
    expect(titles(nb, { sort: "rating" })).toEqual(["cherry", "banana", "Apple"]);
  });
});

describe("deleting", () => {
  it("hides a notebook and its notes, and frees the photos", () => {
    const nb = notebook("wine");
    const other = notebook("beer");
    const id = wine(nb, "Gone");
    api.setPhoto(sql, id, field(nb, "Wine Bottle Label").id, PHOTO);
    api.deleteNotebook(sql, nb.id);
    expect(api.listNotebooks(sql).map((n) => n.id)).toEqual([other.id]);
    expect(api.getNotebook(sql, nb.id)).toBeNull();
    expect(api.getNote(sql, id)).toBeNull();
    expect(sql.all("SELECT count(*) AS n FROM photos WHERE bytes IS NOT NULL")[0].n).toBe(0);
  });
});
