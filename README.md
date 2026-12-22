# Tasting Notes

A customizable tasting journal for wine, beer, whiskey, coffee and anything
else. It's a web version of my original iPhone app, whose source is in
[`ios/`](ios/).

Notes are kept in a SQLite database inside the browser, so the app works with no
account and no connection. See [PLAN.md](PLAN.md) for what's built and what's
next.

## Run it

```
npm install
npm run dev        # http://localhost:3000
npm test           # database, sync and formatting tests
npm run typecheck
npm run build      # then `npm start`; offline use only works in this mode
```

Accounts and sync are optional. To turn them on, copy `.env.local.example` to
`.env.local` and fill in the two values from a Supabase project that has had
`supabase/migrations/` applied to it.

## Put it online

The app is on Vercel, with these settings outside the code:

- **Vercel:** the two values from `.env.local.example` as environment variables.
  They are built in, so deploy again after changing them.
- **Supabase, Authentication > URL Configuration:** the site's address as the
  Site URL, and that address followed by `/**` plus `http://localhost:3000/**` as
  redirect URLs. Email links go there.
- **Supabase, Authentication > Emails:** an email service of our own (Resend).
  The built-in one only sends to members of the Supabase project.
- **Database changes:** apply new files in `supabase/migrations/` before merging
  the code that uses them.

## How it fits together

- `src/lib/db/`: the database. `schema.ts` has the tables, `api.ts` the queries,
  `structure.ts` changes to notebooks and their fields, `legacy.ts` the iPhone
  import, and `backup.ts` restoring. They run in a web worker (`worker.ts`), and screens reach them
  through `call()` in `client.ts`.
- `src/lib/db/starters.ts`: the starter notebooks and pick lists from the iPhone
  app.
- `src/lib/sync/`: syncing with an account. `engine.ts` has the steps,
  `remote.ts` the Supabase calls, and `src/lib/db/sync.ts` the database's side.
  The database notes every write in an `outbox` table until it has been sent.
  The latest edit to each field wins.
- `src/components/SyncProvider.tsx`: who is signed in, and when to sync.
- `supabase/migrations/`: the cloud tables and the rules that keep each account
  private. **A new column has to be added there and in `schema.ts`.**
- `src/app/`: the screens. All are static pages, and `?id=` says which notebook
  or note to show.
- `src/app/sw.js/`: the service worker, generated at build time with a list of
  every file in the app. **A new page has to be added to `PAGES` in `route.ts`**
  to work offline.
- `src/components/DbProvider.tsx`: opens the database, one window at a time.

## Private data

This repository is public. Never commit a real notes database, such as an old
`paddb.sql`. `.gitignore` covers the usual file types.
