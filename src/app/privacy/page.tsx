import Header from "@/components/Header";

export const metadata = { title: "Privacy - Tasting Notes" };

const ISSUES = "https://github.com/mattjcamp/TastingNotes/issues";

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-1 grid gap-2 text-stone-700">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  return (
    <>
      <Header title="Privacy" back={{ href: "/", label: "notebooks" }} />
      <main className="grid gap-6 p-4">
        <Part title="Without an account">
          <p>
            Your notes and photos stay in this browser, on this device. They aren&apos;t sent
            anywhere, and nobody else can see them, including whoever runs this app.
          </p>
        </Part>
        <Part title="With an account">
          <p>
            Your email address, notes and photos are also kept in a database in the United
            States, run for this app by Supabase. That copy is there to sync your devices and
            to give you your notes back if you lose one. Your password is stored scrambled, so
            it can&apos;t be read.
          </p>
          <p>
            Other people who use the app can&apos;t see your notes. They are encrypted on the
            way there, but the person who runs this app could technically open the database, so
            don&apos;t keep secrets such as passwords in a note.
          </p>
          <p>Your email address is only used for signing in and resetting your password.</p>
        </Part>
        <Part title="What isn't here">
          <p>
            There are no ads, no analytics and no tracking, and your notes are never sold or
            shared. The companies that host the app and send its emails keep ordinary technical
            logs, such as IP addresses, for a limited time.
          </p>
        </Part>
        <Part title="Taking your notes with you, or deleting them">
          <p>
            &quot;Back up or import&quot; saves everything to a file whenever you like.
            &quot;Account and sync&quot; has a button that deletes your account along with its
            notes and photos. That happens straight away and can&apos;t be undone.
          </p>
        </Part>
        <Part title="Questions">
          <p>
            Ask on{" "}
            <a href={ISSUES} className="font-medium text-rose-900 underline">
              the app&apos;s GitHub page
            </a>
            . What you write there is public.
          </p>
        </Part>
        <p className="text-sm text-stone-500">Last changed December 22, 2026</p>
      </main>
    </>
  );
}
