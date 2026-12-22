// The account's side of syncing. See supabase/migrations for the other end.
import type { Row, SqlValue } from "../db/sql";
import { Offline, type Remote } from "./engine";
import { failure, supabase } from "./supabase";

const BUCKET = "photos";

// Postgres can't store these characters, and one would hold up the whole batch.
const clean = (v: SqlValue) =>
  typeof v === "string"
    ? v.replace(/\0|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
    : v;

export function accountRemote(owner: string): Remote {
  const db = supabase();
  const photos = db.storage.from(BUCKET);
  const path = (id: string) => `${owner}/${id}`;

  return {
    async pull(after, limit) {
      // Out of touch for so long that the session needs renewing first. Asking
      // without one would look like being refused.
      const { data: auth } = await db.auth.getSession();
      if (auth.session?.user.id !== owner) throw new Offline();
      const { data, error } = await db.rpc("pull_changes", { after, max_rows: limit });
      if (error) throw failure(error);
      return (data as { seq: number; table_name: string; row_data: Row }[]).map((r) => ({
        seq: r.seq,
        table: r.table_name as never,
        row: r.row_data,
      }));
    },

    async push(table, rows) {
      // Naming the owner means that if someone else has signed in since, these
      // are refused rather than put in the wrong account.
      const { error } = await db.from(table).upsert(
        rows.map((row) => ({
          user_id: owner,
          ...Object.fromEntries(Object.entries(row).map(([k, v]) => [k, clean(v)])),
        })),
        { onConflict: "user_id,id" },
      );
      if (error) throw failure(error);
    },

    async upload(id, bytes, mime) {
      const { error } = await photos.upload(path(id), bytes as BlobPart as Blob, {
        contentType: mime,
        upsert: true,
      });
      if (error) throw failure(error);
    },

    async download(id) {
      const { data, error } = await photos.download(path(id));
      if (data) return new Uint8Array(await data.arrayBuffer());
      const status = Number((error as { status?: number }).status);
      if (status === 400 || status === 404) return null;
      throw failure(error);
    },

    async remove(ids) {
      const { error } = await photos.remove(ids.map(path));
      if (error) throw failure(error);
    },
  };
}
