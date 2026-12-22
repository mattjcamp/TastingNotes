import type { Metadata, Viewport } from "next";
import { DbProvider } from "@/components/DbProvider";
import ServiceWorker from "@/components/ServiceWorker";
import SyncProvider from "@/components/SyncProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tasting Notes",
  description: "A customizable tasting journal that works offline.",
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Tasting Notes" },
  // iOS only opens as a standalone app with the apple-prefixed tag, which Next
  // no longer adds.
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#881337",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh">
        <div className="mx-auto min-h-dvh max-w-2xl pb-[calc(2rem+env(safe-area-inset-bottom))]">
          <ServiceWorker />
          <DbProvider>
            <SyncProvider>{children}</SyncProvider>
          </DbProvider>
        </div>
      </body>
    </html>
  );
}
