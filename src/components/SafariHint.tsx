"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { hasAccounts, useAccount } from "@/components/SyncProvider";

// Safari erases what a website has stored after about a week of use without a
// visit to it. An app on the Home Screen or in the Dock is exempt, but starts
// out empty, so it's best to say so before there are many notes.
function whichSafari(): "phone" | "mac" | null {
  const ua = navigator.userAgent;
  const installed =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true;
  if (installed) return null;
  // Every browser on an iPhone or iPad is Safari underneath. An iPad says it's a Mac.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1))
    return "phone";
  return /Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Firefox|Edg/.test(ua)
    ? "mac"
    : null;
}

export default function SafariHint() {
  const { user } = useAccount();
  const [where, setWhere] = useState<"phone" | "mac" | null>(null);
  useEffect(() => setWhere(whichSafari()), []);
  // An account has its own copy. (Undefined means it isn't known yet.)
  if (!where || user !== null) return null;
  return (
    <aside className="mb-6 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <p>
        <strong>Keep your notes safe.</strong> Safari can erase them if you don&apos;t open this
        page for a week. To prevent that, tap Share and choose{" "}
        {where === "phone" ? "Add to Home Screen" : "Add to Dock"}, then use the app from there. It
        starts out empty{hasAccounts ? " unless you sign in" : ""}.
      </p>
      {hasAccounts && (
        <p className="mt-1">
          Or{" "}
          <Link href="/account" className="font-medium underline">
            create an account
          </Link>{" "}
          to keep a copy.
        </p>
      )}
    </aside>
  );
}
