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
npm test           # database and formatting tests
npm run typecheck
npm run build      # then `npm start`; offline use only works in this mode
```

## How it fits together

- `src/lib/db/`: the database. `schema.ts` has the tables, `api.ts` the queries,
  `structure.ts` changes to notebooks and their fields, `legacy.ts` the iPhone
  import, and `backup.ts` restoring. They run in a web worker (`worker.ts`), and screens reach them
  through `call()` in `client.ts`.
- `src/lib/db/starters.ts`: the starter notebooks and pick lists from the iPhone
  app.
- `src/app/`: the screens. All are static pages, and `?id=` says which notebook
  or note to show.
- `src/app/sw.js/`: the service worker, generated at build time with a list of
  every file in the app. **A new page has to be added to `PAGES` in `route.ts`**
  to work offline.
- `src/components/DbProvider.tsx`: opens the database, one window at a time.

## Private data

This repository is public. Never commit a real notes database, such as an old
`paddb.sql`. `.gitignore` covers the usual file types.
