// The small slice of SQLite the app uses. The worker wraps a persistent browser
// database in this; the tests wrap an in-memory one.
export type SqlValue = string | number | null | Uint8Array;
export type Row = Record<string, SqlValue>;

export interface Sql {
  all(sql: string, bind?: SqlValue[]): Row[];
  run(sql: string, bind?: SqlValue[]): void;
  transaction<T>(fn: () => T): T;
}

// The part of sqlite-wasm's `oo1.DB` that wrapDb needs.
type Oo1Db = {
  selectObjects(sql: string, bind?: SqlValue[]): unknown[];
  exec(opts: { sql: string; bind?: SqlValue[] }): unknown;
  transaction(fn: () => unknown): unknown;
};

export function wrapDb(db: unknown): Sql {
  const d = db as Oo1Db;
  return {
    all: (sql, bind) => d.selectObjects(sql, bind?.length ? bind : undefined) as Row[],
    run: (sql, bind) => {
      d.exec({ sql, bind: bind?.length ? bind : undefined });
    },
    transaction: <T,>(fn: () => T) => d.transaction(fn) as T,
  };
}
