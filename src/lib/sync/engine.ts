// Keeps this device's notes and the account's the same.
//
// The notes on the device are always the ones on screen; this runs alongside.
// Each round takes in what's new, sends what's waiting, then fetches photos. It
// can stop at any point, by losing the connection or the app being closed, and
// the next round carries on from there.
import type { Row } from "../db/sql";
import type { SyncedTable } from "../db/schema";
import type { Change, Outgoing, SyncInfo } from "../db/sync";

// The account's side. ./remote.ts is the real one; the tests use a pretend one.
export interface Remote {
  pull(after: number, limit: number): Promise<(Change & { seq: number })[]>;
  push(table: SyncedTable, rows: Row[]): Promise<void>;
  upload(photoId: string, bytes: Uint8Array, mime: string): Promise<void>;
  download(photoId: string): Promise<Uint8Array | null>; // null if it isn't there
  remove(photoIds: string[]): Promise<void>;
}

// The device's side: the sync functions of the database worker.
export interface Local {
  info(): Promise<SyncInfo>;
  claim(owner: string): Promise<void>;
  apply(owner: string, changes: Change[], cursor: number): Promise<boolean>;
  outbox(owner: string, limit: number): Promise<Outgoing[]>;
  sent(rows: Outgoing[]): Promise<void>;
  finished(): Promise<void>;
  photo(id: string): Promise<{ bytes: Uint8Array; mime: string } | null>;
  missingPhotos(): Promise<string[]>;
  savePhoto(id: string, bytes: Uint8Array): Promise<void>;
}

export type Progress = { sending?: number; photosLeft?: number };

type Options = {
  owner: string;
  local: Local;
  remote: Remote;
  onChange?: () => void; // something on this device is different now
  onProgress?: (p: Progress) => void;
  stopped?: () => boolean;
};

const PAGE = 500;

export async function syncOnce({
  owner,
  local,
  remote,
  onChange,
  onProgress,
  stopped = () => false,
}: Options): Promise<void> {
  // A photo that can't be sent or fetched mustn't hold up everything else, so
  // it's reported once the rest is done.
  let problem: unknown = null;
  await local.claim(owner);

  // Receive first, so that an edit someone made elsewhere is weighed against
  // the ones here before any are sent.
  let { cursor } = await local.info();
  for (;;) {
    if (stopped()) return;
    const page = await remote.pull(cursor, PAGE);
    if (page.length) {
      cursor = page[page.length - 1].seq;
      if (await local.apply(owner, page, cursor)) onChange?.();
    }
    if (page.length < PAGE) break;
  }

  const held = new Set<string>();
  for (;;) {
    if (stopped()) return;
    const batch = (await local.outbox(owner, PAGE + held.size)).filter(
      (o) => !held.has(String(o.row.id)),
    );
    if (!batch.length) break;
    onProgress?.({ sending: (await local.info()).pending });
    const { table } = batch[0];

    if (table !== "photos") {
      await remote.push(table, batch.map((o) => o.row));
      await local.sent(batch);
      continue;
    }
    for (const o of batch) {
      if (stopped()) return;
      const id = String(o.row.id);
      try {
        // The picture goes before its row, so no other device learns of a photo
        // that isn't there to fetch.
        const photo = o.row.deleted_at == null ? await local.photo(id) : null;
        if (photo) await remote.upload(id, photo.bytes, photo.mime);
        await remote.push(table, [o.row]);
        if (o.row.deleted_at != null) await remote.remove([id]);
        await local.sent([o]);
      } catch (e) {
        if (isOffline(e)) throw e;
        problem = e;
        held.add(id);
      }
    }
  }

  const missing = await local.missingPhotos();
  for (const [i, id] of missing.entries()) {
    if (stopped()) return;
    onProgress?.({ photosLeft: missing.length - i });
    try {
      const bytes = await remote.download(id);
      if (!bytes) continue;
      await local.savePhoto(id, bytes);
      onChange?.();
    } catch (e) {
      if (isOffline(e)) throw e;
      problem = e;
    }
  }

  if (problem) throw problem;
  await local.finished();
}

// Whether something failed for want of a connection, which isn't worth
// bothering anyone about.
export class Offline extends Error {
  constructor() {
    super("There's no connection right now.");
    this.name = "Offline";
  }
}
export const isOffline = (e: unknown) => e instanceof Offline;
