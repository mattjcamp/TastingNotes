import type sqlite3InitModule from "@sqlite.org/sqlite-wasm";

export type Sqlite3 = Awaited<ReturnType<typeof sqlite3InitModule>>;
export type Db = InstanceType<Sqlite3["oo1"]["DB"]>;

// Opens the contents of a SQLite file as a temporary database in memory.
export function openBytes(sqlite3: Sqlite3, bytes: Uint8Array): Db {
  if (new TextDecoder().decode(bytes.subarray(0, 15)) !== "SQLite format 3")
    throw new Error("That isn't a Tasting Notes file.");
  const copy = new Uint8Array(bytes);
  copy[18] = copy[19] = 1; // a database in memory can't use a write-ahead log

  const { capi, wasm, oo1 } = sqlite3;
  const db = new oo1.DB(":memory:");
  try {
    db.checkRc(
      capi.sqlite3_deserialize(
        db.pointer!,
        "main",
        wasm.allocFromTypedArray(copy),
        copy.length,
        copy.length,
        capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE,
      ),
    );
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}
