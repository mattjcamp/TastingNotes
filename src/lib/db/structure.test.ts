import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { beforeEach, describe, expect, it } from "vitest";
import * as api from "./api";
import { migrate } from "./schema";
import { wrapDb, type Sql } from "./sql";
import * as structure from "./structure";
import type { Notebook } from "./types";

const sqlite3 = await sqlite3InitModule();
let sql: Sql;
let nb: Notebook;

const load = () => (nb = api.getNotebook(sql, nb.id)!);
const shape = () => load().sections.map((s) => [s.name, s.fields.map((f) => f.title)]);
const field = (title: string) =>
  nb.sections.flatMap((s) => s.fields).find((f) => f.title === title)!;

beforeEach(() => {
  sql = wrapDb(new sqlite3.oo1.DB(":memory:"));
  migrate(sql);
  nb = api.getNotebook(sql, structure.createBlankNotebook(sql))!;
  const [first] = nb.sections;
  structure.addField(sql, first.id, "list", "Kind");
  const second = structure.addSection(sql, nb.id, "Details");
  structure.addField(sql, second, "photo", "Picture");
  structure.addField(sql, second, "longtext", "Comments");
  load();
});

describe("notebooks", () => {
  it("start with a name field that titles each note", () => {
    const blank = api.getNotebook(sql, structure.createBlankNotebook(sql))!;
    expect(blank.sections).toHaveLength(1);
    expect(blank.summary.title).toBe(blank.sections[0].fields[0].id);
  });

  it("can be renamed, given an icon and moved", () => {
    structure.renameNotebook(sql, nb.id, " Cheese ");
    structure.setNotebookIcon(sql, nb.id, "🧀");
    const other = structure.createBlankNotebook(sql);
    structure.moveNotebook(sql, other, -1);
    expect(api.listNotebooks(sql).map((n) => [n.name, n.icon])).toEqual([
      ["My notebook", "📓"],
      ["Cheese", "🧀"],
    ]);
    expect(() => structure.renameNotebook(sql, nb.id, "  ")).toThrow();
  });
});

describe("sections and fields", () => {
  it("move, crossing into the next section at the edge", () => {
    structure.moveField(sql, field("Comments").id, -1);
    expect(shape()).toEqual([
      ["Overview", ["Name", "Kind"]],
      ["Details", ["Comments", "Picture"]],
    ]);
    structure.moveField(sql, field("Comments").id, -1);
    expect(shape()).toEqual([
      ["Overview", ["Name", "Kind", "Comments"]],
      ["Details", ["Picture"]],
    ]);
    structure.moveField(sql, field("Comments").id, 1);
    structure.moveSection(sql, nb.sections[1].id, -1);
    expect(shape()).toEqual([
      ["Details", ["Comments", "Picture"]],
      ["Overview", ["Name", "Kind"]],
    ]);
    // Nowhere further to go.
    structure.moveSection(sql, nb.sections[0].id, -1);
    structure.moveField(sql, field("Comments").id, -1);
    expect(shape()[0]).toEqual(["Details", ["Comments", "Picture"]]);
  });

  it("only change type when the notes would still fit", () => {
    structure.setFieldType(sql, field("Name").id, "longtext");
    expect(load().sections[0].fields[0].type).toBe("longtext");
    expect(() => structure.setFieldType(sql, field("Name").id, "number")).toThrow();
  });

  it("delete without losing the notes themselves", () => {
    const note = api.createNote(sql, nb.id);
    api.setText(sql, note, field("Name").id, "Brie");
    const photo = api.setPhoto(sql, note, field("Picture").id, {
      bytes: new Uint8Array([1]),
      thumb: new Uint8Array([2]),
      mime: "image/png",
    })!;
    structure.setSummaryField(sql, nb.id, "photo", field("Picture").id);
    expect(structure.countNotesUsing(sql, { fieldId: field("Name").id })).toBe(1);
    expect(structure.countNotesUsing(sql, { fieldId: field("Comments").id })).toBe(0);
    expect(structure.countNotesUsing(sql, { sectionId: nb.sections[1].id })).toBe(1);

    structure.deleteSection(sql, nb.sections[1].id);
    expect(shape()).toEqual([["Overview", ["Name", "Kind"]]]);
    expect(nb.summary.photo).toBeNull();
    expect(api.getPhoto(sql, photo)).toBeNull();

    // Even a note whose only field is gone stays, untitled.
    structure.deleteField(sql, field("Name").id);
    api.deleteEmptyNotes(sql, nb.id);
    expect(api.listNotes(sql, nb.id).map((n) => n.title)).toEqual([""]);
    expect(api.listNotes(sql, nb.id, { search: "brie" })).toEqual([]);
  });

  it("rename and delete list choices", () => {
    const kind = field("Kind").id;
    const soft = api.addOption(sql, kind, "Soft");
    const hard = api.addOption(sql, kind, "Hard");
    const note = api.createNote(sql, nb.id);
    api.setOption(sql, note, kind, soft.id, true);
    structure.renameOption(sql, soft.id, "Creamy");
    structure.deleteOption(sql, hard.id);
    load();
    expect(field("Kind").options.map((o) => o.label)).toEqual(["Creamy"]);
    structure.deleteOption(sql, soft.id);
    expect(api.getNote(sql, note)!.values[kind]?.optionIds ?? []).toEqual([]);
  });
});
