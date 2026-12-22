import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../db/api";
import { migrate } from "../db/schema";
import { wrapDb, type Row, type Sql } from "../db/sql";
import * as structure from "../db/structure";
import * as sync from "../db/sync";
import { Offline, syncOnce, type Local, type Remote } from "./engine";

const sqlite3 = await sqlite3InitModule();

// An account that follows the rules in supabase/migrations: the latest edit
// wins, and every accepted change gets the next number.
class Account {
  rows = new Map<string, { seq: number; table: sync.Change["table"]; row: Row }>();
  photos = new Map<string, Uint8Array>();
  seq = 0;
  before: (what: string) => void = () => {};

  remote: Remote = {
    pull: async (after, limit) => {
      this.before("pull");
      return [...this.rows.values()]
        .filter((r) => r.seq > after)
        .sort((a, b) => a.seq - b.seq)
        .slice(0, limit)
        .map((r) => ({ ...r, row: { ...r.row } }));
    },
    push: async (table, rows) => {
      this.before(`push ${table}`);
      for (const row of rows) {
        const key = `${table}/${row.id}`;
        const old = this.rows.get(key);
        if (old && Number(row.updated_at) < Number(old.row.updated_at)) continue;
        this.rows.set(key, { seq: ++this.seq, table, row: { ...row } });
      }
    },
    upload: async (id, bytes) => {
      this.before("upload");
      this.photos.set(id, bytes);
    },
    download: async (id) => {
      this.before("download");
      return this.photos.get(id) ?? null;
    },
    remove: async (ids) => {
      for (const id of ids) this.photos.delete(id);
    },
  };
}

class Device {
  sql: Sql;
  changes = 0;
  constructor(
    readonly account: Account,
    readonly owner = "me",
  ) {
    this.sql = wrapDb(new sqlite3.oo1.DB(":memory:"));
    migrate(this.sql);
  }
  local: Local = {
    info: async () => sync.syncInfo(this.sql),
    claim: async (o) => sync.syncClaim(this.sql, o),
    apply: async (o, c, n) => sync.syncApply(this.sql, o, c, n),
    outbox: async (o, n) => sync.syncOutbox(this.sql, o, n),
    sent: async (r) => sync.syncSent(this.sql, r),
    finished: async () => sync.syncFinished(this.sql),
    photo: async (id) => api.getPhoto(this.sql, id),
    missingPhotos: async () => sync.syncMissingPhotos(this.sql),
    savePhoto: async (id, bytes) => sync.storePhoto(this.sql, id, bytes, bytes),
  };
  sync = () =>
    syncOnce({
      owner: this.owner,
      local: this.local,
      remote: this.account.remote,
      onChange: () => this.changes++,
    });
  // Everything someone could see, for comparing two devices.
  everything() {
    return api.listNotebooks(this.sql).map((b) => ({
      ...b,
      ...api.getNotebook(this.sql, b.id),
      notes: api.listNotes(this.sql, b.id).map((n) => [n, api.getNote(this.sql, n.id)]),
    }));
  }
  pending = () => sync.syncInfo(this.sql).pending;
}

const field = (d: Device, nb: string, title: string) =>
  api
    .getNotebook(d.sql, nb)!
    .sections.flatMap((s) => s.fields)
    .find((f) => f.title === title)!;
const JPEG = { bytes: new Uint8Array([1, 2]), thumb: new Uint8Array([1, 2]), mime: "image/jpeg" };

let account: Account;
let a: Device;
let b: Device;
let clock: number;
beforeEach(() => {
  account = new Account();
  a = new Device(account);
  b = new Device(account);
  clock = 1_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => clock++);
});

// Two devices with the same wine notebook and one note in it.
async function shared() {
  const nb = api.createNotebookFromStarter(a.sql, "wine");
  const note = api.createNote(a.sql, nb);
  const name = field(a, nb, "Wine Name").id;
  api.setText(a.sql, note, name, "Rioja");
  await a.sync();
  await b.sync();
  return { nb, note, name };
}
const text = (d: Device, note: string, f: string) => api.getNote(d.sql, note)?.values[f]?.text;

describe("syncing", () => {
  it("copies everything, including notes made before signing up", async () => {
    const { nb, note } = await shared();
    const list = api
      .getNotebook(a.sql, nb)!
      .sections.flatMap((s) => s.fields)
      .find((f) => f.type === "list" && f.options.length)!;
    const photo = api
      .getNotebook(a.sql, nb)!
      .sections.flatMap((s) => s.fields)
      .find((f) => f.type === "photo")!;
    api.setOption(a.sql, note, list.id, list.options[0].id, true);
    api.setPhoto(a.sql, note, photo.id, JPEG);
    await a.sync();
    await b.sync();
    expect(b.everything()).toEqual(a.everything());
    expect(b.everything()[0].notes).toHaveLength(1);
    expect(api.getPhoto(b.sql, api.getNote(b.sql, note)!.values[photo.id].photoId!)).toEqual({
      bytes: JPEG.bytes,
      mime: JPEG.mime,
    });
    expect([a.pending(), b.pending()]).toEqual([0, 0]);
  });

  it("settles: with nothing new, nothing is sent or redrawn", async () => {
    await shared();
    await a.sync();
    const before = [account.seq, a.changes, b.changes];
    await a.sync();
    await b.sync();
    expect([account.seq, a.changes, b.changes]).toEqual(before);
  });

  it("keeps edits two people made to different fields of one note", async () => {
    const { nb, note, name } = await shared();
    const rating = field(a, nb, "Rating").id;
    api.setText(a.sql, note, name, "Rioja Reserva");
    api.setNumber(b.sql, note, rating, 4);
    await a.sync();
    await b.sync();
    await a.sync();
    expect(text(b, note, name)).toBe("Rioja Reserva");
    expect(api.getNote(a.sql, note)!.values[rating].number).toBe(4);
  });

  it.each(["a first", "b first"])("keeps the later edit to one field, %s", async (order) => {
    const { note, name } = await shared();
    api.setText(a.sql, note, name, "earlier");
    api.setText(b.sql, note, name, "later");
    for (const d of order === "a first" ? [a, b, a] : [b, a, b]) await d.sync();
    expect([text(a, note, name), text(b, note, name)]).toEqual(["later", "later"]);
    expect([a.pending(), b.pending()]).toEqual([0, 0]);
  });

  it("merges the same empty field filled in on both devices", async () => {
    const { nb, note } = await shared();
    const list = api
      .getNotebook(a.sql, nb)!
      .sections.flatMap((s) => s.fields)
      .find((f) => f.type === "list" && f.options.length > 1)!;
    api.setOption(a.sql, note, list.id, list.options[0].id, true);
    api.setOption(b.sql, note, list.id, list.options[1].id, true);
    for (const d of [a, b, a]) await d.sync();
    expect(api.getNote(a.sql, note)!.values[list.id].optionIds).toHaveLength(2);
    expect(a.everything()).toEqual(b.everything());
  });

  it("lets an edit replace what it was made to when this clock is behind", async () => {
    const { note, name } = await shared();
    clock = 500;
    api.setText(b.sql, note, name, "typed on a slow clock");
    await b.sync();
    await a.sync();
    expect(text(a, note, name)).toBe("typed on a slow clock");
  });

  it("carries deletions across, and removes deleted photos from the account", async () => {
    const { nb, note } = await shared();
    const photo = api
      .getNotebook(a.sql, nb)!
      .sections.flatMap((s) => s.fields)
      .find((f) => f.type === "photo")!;
    api.setPhoto(a.sql, note, photo.id, JPEG);
    await a.sync();
    await b.sync();
    expect(account.photos.size).toBe(1);
    api.deleteNote(b.sql, note);
    await b.sync();
    await a.sync();
    expect(account.photos.size).toBe(0);
    expect(api.getNote(a.sql, note)).toBeNull();
    expect(a.sql.all("SELECT 1 FROM photos WHERE bytes IS NOT NULL")).toEqual([]);
    api.deleteNotebook(a.sql, nb);
    await a.sync();
    await b.sync();
    expect(b.everything()).toEqual([]);
  });

  it("doesn't send a new note until there's something in it", async () => {
    const { nb, name } = await shared();
    const note = api.createNote(a.sql, nb);
    api.setText(a.sql, note, name, "   ");
    expect(a.pending()).toBe(0);
    await a.sync();
    api.deleteEmptyNotes(b.sql, nb);
    api.setText(a.sql, note, name, "Now it counts");
    await a.sync();
    await b.sync();
    expect(text(b, note, name)).toBe("Now it counts");
  });

  it("never clears away a note from elsewhere that looks empty", async () => {
    const { nb, note } = await shared();
    b.sql.run("UPDATE note_values SET text_value = NULL");
    api.deleteEmptyNotes(b.sql, nb);
    expect(api.getNote(b.sql, note)).not.toBeNull();
  });

  it("brings a restored backup's notes back on every device", async () => {
    const { note, name } = await shared();
    api.deleteNote(a.sql, note);
    await a.sync();
    a.sql.run("UPDATE notes SET deleted_at = NULL, updated_at = ? WHERE id = ?", [clock++, note]);
    await a.sync();
    await b.sync();
    expect(text(b, note, name)).toBe("Rioja");
  });

  it("copes with more than one page of changes, children before parents", async () => {
    const { nb, name } = await shared();
    for (let i = 0; i < 400; i++)
      api.setText(a.sql, api.createNote(a.sql, nb), name, `Wine ${i}`);
    await a.sync();
    structure.renameNotebook(a.sql, nb, "Moved to the end of the queue");
    await a.sync();
    const c = new Device(account);
    await c.sync();
    expect(c.everything()).toEqual(a.everything());
    expect(c.sql.all("PRAGMA foreign_key_check")).toEqual([]);
    expect(c.sql.all("PRAGMA foreign_keys")[0].foreign_keys).toBe(1);
  });
});

describe("when something goes wrong", () => {
  it("carries on from wherever the connection dropped", async () => {
    const nb = api.createNotebookFromStarter(a.sql, "wine");
    const photo = api
      .getNotebook(a.sql, nb)!
      .sections.flatMap((s) => s.fields)
      .find((f) => f.type === "photo")!;
    for (let i = 0; i < 3; i++) {
      const note = api.createNote(a.sql, nb);
      api.setText(a.sql, note, field(a, nb, "Wine Name").id, `Wine ${i}`);
      api.setPhoto(a.sql, note, photo.id, JPEG);
    }
    // Fail at the 1st step, then the 2nd, and so on, until a whole round works.
    const flaky = async (d: Device) => {
      for (let allowed = 0; ; allowed++) {
        let n = 0;
        account.before = () => {
          if (n++ >= allowed) throw new Offline();
        };
        try {
          await d.sync();
          return allowed;
        } catch (e) {
          expect(e).toBeInstanceOf(Offline);
        }
      }
    };
    expect(await flaky(a)).toBeGreaterThan(0);
    expect(await flaky(b)).toBeGreaterThan(0);
    account.before = () => {};
    expect(b.everything()).toEqual(a.everything());
    expect(sync.syncMissingPhotos(b.sql)).toEqual([]);
  });

  it("keeps an edit made while the row was being sent", async () => {
    const { note, name } = await shared();
    api.setText(a.sql, note, name, "first");
    let once = true;
    account.before = (what) => {
      if (what === "push note_values" && once) {
        once = false;
        api.setText(a.sql, note, name, "second");
      }
    };
    await a.sync();
    await b.sync();
    expect(text(b, note, name)).toBe("second");
    expect(a.pending()).toBe(0);
  });

  it("sends the rest when one photo is refused, and says so", async () => {
    const { nb, name } = await shared();
    const photo = api
      .getNotebook(a.sql, nb)!
      .sections.flatMap((s) => s.fields)
      .find((f) => f.type === "photo")!;
    for (let i = 0; i < 2; i++) {
      const note = api.createNote(a.sql, nb);
      api.setText(a.sql, note, name, `Wine ${i}`);
      api.setPhoto(a.sql, note, photo.id, JPEG);
    }
    let first = true;
    account.before = (what) => {
      if (what === "upload" && first) {
        first = false;
        throw new Error("Too big");
      }
    };
    await expect(a.sync()).rejects.toThrow("Too big");
    expect([account.photos.size, a.pending()]).toEqual([1, 1]);
    await a.sync();
    expect([account.photos.size, a.pending()]).toEqual([2, 0]);
  });
});

describe("accounts", () => {
  it("won't mix one person's notes into another's account", async () => {
    await shared();
    const theirs = new Account();
    const other = new Device(theirs, "them");
    other.sql = a.sql;
    await expect(other.sync()).rejects.toThrow(/different account/);
    expect(theirs.rows.size).toBe(0);
  });

  it("keeps notes here after the account is deleted, ready for another", async () => {
    await shared();
    const before = a.everything();
    sync.syncRelease(a.sql);
    expect(a.everything()).toEqual(before);
    const next = new Account();
    const again = new Device(next, "someone new");
    again.sql = a.sql;
    await again.sync();
    const c = new Device(next, "someone new");
    await c.sync();
    expect(c.everything()).toEqual(before);
  });

  it("removes notes from the device without touching the account", async () => {
    await shared();
    const before = b.everything();
    sync.syncErase(a.sql);
    expect(a.everything()).toEqual([]);
    expect(sync.syncInfo(a.sql)).toMatchObject({ owner: null, cursor: 0, pending: 0 });
    await a.sync();
    expect(a.everything()).toEqual(before);
  });
});

describe("upgrading notes from before there was sync", () => {
  it("keeps values and choices, and lines up their ids", async () => {
    const old = wrapDb(new sqlite3.oo1.DB(":memory:"));
    migrate(old, 1);
    old.run(`
      INSERT INTO notebooks (id, name, icon, sort_order, created_at, updated_at) VALUES ('nb', 'N', 'i', 1, 1, 1);
      INSERT INTO sections (id, notebook_id, name, sort_order, created_at, updated_at) VALUES ('s', 'nb', 'S', 1, 1, 1);
      INSERT INTO fields (id, section_id, type, title, sort_order, created_at, updated_at) VALUES ('f', 's', 'list', 'F', 1, 1, 1);
      INSERT INTO options (id, field_id, label, sort_order, created_at, updated_at) VALUES ('o', 'f', 'Red', 1, 1, 1);
      INSERT INTO notes (id, notebook_id, created_at, updated_at) VALUES ('n', 'nb', 1, 1), ('empty', 'nb', 1, 1);
      INSERT INTO note_values (id, note_id, field_id, created_at, updated_at) VALUES ('random', 'n', 'f', 1, 1);
      INSERT INTO note_value_options (id, note_value_id, option_id, created_at, updated_at) VALUES ('random2', 'random', 'o', 1, 1);`);
    migrate(old);
    expect(old.all("SELECT id FROM note_value_options")).toEqual([{ id: "n:f:o" }]);
    expect(old.all("PRAGMA foreign_key_check")).toEqual([]);
    expect(api.getNote(old, "n")!.values.f.optionIds).toEqual(["o"]);
    api.setOption(old, "n", "f", "o", false);
    expect(api.getNote(old, "n")!.values.f.optionIds).toEqual([]);
    a.sql = old;
    await a.sync();
    expect([...account.rows.keys()].sort()).toEqual([
      "fields/f",
      "note_value_options/n:f:o",
      "note_values/n:f",
      "notebooks/nb",
      "notes/n",
      "options/o",
      "sections/s",
    ]);
  });
});
