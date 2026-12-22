// The page's side of the database worker.
import type * as api from "./api";
import type * as structure from "./structure";
import type * as sync from "./sync";
import type { Request, Response, Special } from "./worker";

type Api = typeof api & typeof structure & typeof sync & Special;
type Args<K extends keyof Api> = Api[K] extends (db: never, ...a: infer A) => unknown
  ? A
  : never;
type Result<K extends keyof Api> = Api[K] extends (...a: never[]) => infer R
  ? Awaited<R>
  : never;

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<
  number,
  { resolve: (v: unknown) => void; reject: (e: Error) => void }
>();

function failAll(message: string) {
  for (const w of waiting.values()) w.reject(new Error(message));
  waiting.clear();
}

function send(method: string, args: unknown[]): Promise<unknown> {
  if (!worker) return Promise.reject(new Error("The notebook database isn't open."));
  const w = worker;
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    w.postMessage({ id, method, args } satisfies Request);
  });
}

export function openDatabase(): Promise<{ persistent: boolean }> {
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<Response>) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.ok) w?.resolve(e.data.result);
      else w?.reject(new Error(e.data.error));
    };
    worker.onerror = (e) => failAll(e.message || "The database couldn't start.");
  }
  return call("open");
}

export function closeDatabase() {
  worker?.terminate();
  worker = null;
  failAll("The notebook database was closed.");
}

// Tells the sync when something was written, and screens when sync has changed
// something under them.
export const dbEvents = new EventTarget();
const READS = /^(open|get|list|count|preview|export|sync)/;

export function call<K extends keyof Api>(method: K, ...args: Args<K>): Promise<Result<K>> {
  const result = send(method, args) as Promise<Result<K>>;
  if (!READS.test(method))
    result.then(
      () => dbEvents.dispatchEvent(new Event("written")),
      () => {},
    );
  return result;
}
