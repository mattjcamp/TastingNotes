import Link from "next/link";

export default function Header({
  title,
  back,
  children,
}: {
  title: string;
  back?: { href: string; label: string };
  children?: React.ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 flex min-h-14 items-center gap-3 border-b border-stone-200 bg-white/95 px-4 pt-[env(safe-area-inset-top)]">
      {back && (
        <Link
          href={back.href}
          aria-label={`Back to ${back.label}`}
          className="-ml-2 rounded-lg px-2 py-1 text-xl text-rose-900"
        >
          ‹
        </Link>
      )}
      <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h1>
      {children}
    </header>
  );
}

export const headerAction =
  "shrink-0 rounded-lg bg-rose-900 px-3 py-2 text-sm font-medium text-white hover:bg-rose-800";

export function Missing({ what }: { what: string }) {
  return (
    <>
      <Header title="Not found" back={{ href: "/", label: "notebooks" }} />
      <p className="p-4 text-stone-600">
        This {what} isn&apos;t on this device. It may have been deleted.
      </p>
    </>
  );
}
