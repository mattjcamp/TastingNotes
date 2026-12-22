"use client";

import { useEffect, useState } from "react";
import { flushSaves } from "@/lib/useAutosave";

// Installs the service worker, and offers a refresh when a new version of the
// app has been downloaded.
export default function ServiceWorker() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    // Ask the browser not to clear the notes when space runs low. It decides
    // for itself; being on the home screen helps most.
    navigator.storage?.persist?.().catch(() => {});

    if (process.env.NODE_ENV !== "production" || !navigator.serviceWorker) return;
    const sw = navigator.serviceWorker;
    let reg: ServiceWorkerRegistration | undefined;

    const watch = (worker: globalThis.ServiceWorker | null) => {
      const check = () => {
        // With no controller this is the first install, not an update.
        if (worker?.state === "installed" && sw.controller) setWaiting(worker);
      };
      check();
      worker?.addEventListener("statechange", check);
    };
    sw.register("/sw.js").then((r) => {
      reg = r;
      watch(r.waiting);
      watch(r.installing);
      r.addEventListener("updatefound", () => watch(r.installing));
    }, console.error);

    // A home-screen app can stay open for days, so look again on return.
    const onVisible = () => {
      if (document.visibilityState === "visible") reg?.update().catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  if (!waiting) return null;

  async function refresh() {
    await flushSaves();
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      () => window.location.reload(),
      { once: true },
    );
    waiting?.postMessage("use-new-version");
  }

  return (
    <div className="bg-rose-50 px-4 py-2 text-center text-sm text-rose-900">
      A new version is ready.{" "}
      <button onClick={refresh} className="font-medium underline">
        Refresh
      </button>
    </div>
  );
}

type ServiceWorker = globalThis.ServiceWorker;
