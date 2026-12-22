"use client";

import { useCallback, useEffect, useState } from "react";
import { dbEvents } from "./db/client";

// Runs a database query when a screen opens and whenever `deps` change. `data`
// is undefined while the first answer is on its way. It also runs again when sync
// brings in something new.
export function useDb<T>(query: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let current = true;
    query().then(
      (d) => {
        if (!current) return;
        setData(d);
        setError(null);
      },
      (e) => current && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      current = false;
    };
    // The caller lists what the query depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, round]);

  const reload = useCallback(() => setRound((r) => r + 1), []);
  useEffect(() => {
    dbEvents.addEventListener("synced", reload);
    return () => dbEvents.removeEventListener("synced", reload);
  }, [reload]);
  return { data, error, reload };
}
