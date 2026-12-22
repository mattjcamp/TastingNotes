// The connection to the account. Loaded only when accounts are set up, and
// never needed for the notes on this device.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Offline } from "./engine";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const SESSION = "tasting-notes-account";

// The libraries each report a lost connection in their own way, so notice it here.
let unreachable = false;
const watchedFetch: typeof fetch = async (...args) => {
  try {
    const res = await fetch(...args);
    unreachable = false;
    return res;
  } catch (e) {
    unreachable = true;
    throw e;
  }
};

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (!url || !key) throw new Error("Accounts aren't set up.");
  return (client ??= createClient(url, key, {
    // Email links carry the sign-in themselves, so they work even when they
    // open in a different browser from the one that asked for them.
    auth: { storageKey: SESSION, flowType: "implicit" },
    global: { fetch: watchedFetch },
  }));
}

export function failure(error: { message: string }): Error {
  return unreachable ? new Offline() : new Error(error.message);
}

export type User = { id: string; email: string };

// Who is signed in, even when there's no connection to renew the session with.
export function storedUser(): User | null {
  try {
    const user = JSON.parse(localStorage.getItem(SESSION) ?? "null")?.user;
    return user?.id ? { id: user.id, email: user.email ?? "" } : null;
  } catch {
    return null;
  }
}
