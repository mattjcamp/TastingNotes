import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";

// The service worker, generated once at build time with the list of every file
// the app needs. That list is why the app works offline after a single visit,
// including screens that haven't been opened yet. It changes with every build,
// which is also how browsers notice that there is a new version.
export const dynamic = "force-static";

const PAGES = [
  "/",
  "/notebook",
  "/notebook/new",
  "/notebook/edit",
  "/note",
  "/note/edit",
  "/data",
  "/account",
  "/privacy",
];
const EXTRAS = [
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
];

export async function GET() {
  const root = process.cwd();
  const source = await readFile(join(root, "src/app/sw.js/worker.js"), "utf8");
  const assets =
    process.env.NODE_ENV === "production"
      ? (await readdir(join(root, ".next/static"), { recursive: true, withFileTypes: true }))
          .filter((f) => f.isFile() && !f.name.endsWith(".map"))
          .map((f) => join(f.parentPath, f.name).slice(join(root, ".next").length))
          .map((p) => encodeURI(`/_next${p}`))
          .sort()
      : [];
  const config = {
    version: createHash("sha256")
      .update(JSON.stringify([assets, source, process.env.VERCEL_GIT_COMMIT_SHA]))
      .digest("hex")
      .slice(0, 12),
    pages: PAGES,
    assets: [...assets, ...EXTRAS],
  };
  return new Response(`const CONFIG = ${JSON.stringify(config)};\n${source}`, {
    headers: { "Content-Type": "text/javascript; charset=utf-8" },
  });
}
