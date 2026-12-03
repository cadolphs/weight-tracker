# Owner migration: the hosted record onto the static app (ADR-016, slice 2)

A one-off move of the owner's record and trail from the Fly machine's
SQLite into the static app, with Google Drive as the replica. Nothing here
is run by an agent: it needs the owner's Fly access, his Google account
and his phone. Retirement of the server (`docs/ops/retirement.md`) waits
until step 6 is verified.

## 0. Before you start

- The static app is deployed and `scripts/ops/google-drive-setup.sh` has
  been run through stage 8 (client id in place, attach button offered).
- `uv` and `flyctl` on the laptop; `fly auth whoami` shows the owner.

## 1. Pull the database

Litestream was the replica of record; the SQLite file on the volume is the
source of truth. The app runs in WAL mode, so pull the `-wal` file too:

```
mkdir -p ~/weight-migration && cd ~/weight-migration
fly ssh sftp get /data/weight.db ./weight.db -a weight-tracker-cadolphs
fly ssh sftp get /data/weight.db-wal ./weight.db-wal -a weight-tracker-cadolphs   # may not exist: fine
sqlite3 weight.db "PRAGMA wal_checkpoint(TRUNCATE); SELECT count(*) FROM entries; SELECT count(*) FROM events;"
```

Note the two counts. Keep this directory out of the repository (`*.db*`
is git-ignored, but the JSON below is not: never commit it).

## 2. Write the document

```
cd <repository>
uv run python scripts/migrate/sqlite_to_document.py ~/weight-migration/weight.db ~/weight-migration/owner-document.json
```

The script prints the entry and event counts: they must equal the counts
from step 1. What it does: entries keyed by day, `saved_at` from
`logged_at` (a NULL `logged_at` becomes `<day>T00:00:00+00:00`, which any
later save of that day beats), events as stored. Stdlib only.

## 3. Regenerate the goldens against the real record

Before the Python core goes, pin the trend on the real history:

```
uv run python scripts/goldens/generate.py --db ~/weight-migration/weight.db --name owner-history
npm test
```

`tests/app/goldens/records/owner-history.json` is the owner's history and
must NOT be committed (add it to `.git/info/exclude` or delete it after
the run). A passing `npm test` with it present is the "bit-for-bit the
same line" proof of user story 40.

## 4. Import on the laptop

Open `<origin>/settings/` in desktop Chromium. Under "Bring a copy in"
choose `owner-document.json`. The feedback line reads "Imported N
entries; the record now holds N entries (N new)". Open the entry screen
and the graph at ALL.

## 5. Attach Google Drive

Still in settings: Attach Google Drive, choose the account, consent. The
state line says Google Drive is attached and the last sync succeeded.
`weight-tracker.json` now exists in My Drive; open it there once.

On the phone: open the installed app → Settings → Attach Google Drive with
the same account. The record arrives on open.

## 6. Verify against the hosted app

With the hosted app still running, compare, on the same day:

- Entry count on the graph page at ALL equals the hosted `/entries?scale=ALL`
  count and the step-1 count.
- The glance line (trend value and weekly rate) on the static front page
  equals the hosted front page's glance, character for character.
- The newest seven rows (day, raw, trend) match the hosted recent list.
- `/stats/` on the static app shows the same `entry_logged_count` as the
  hosted `/stats`.

If any of these differ, stop: nothing has been retired, the hosted app is
still the record. Open an issue with the two screens.

## 7. Freeze the hosted app

Once verified, stop writing to the server: log the next mornings only in
the static app. Leave the machine running until `docs/ops/retirement.md`
is executed; do not re-import the document on any device (import merges,
so a second import is harmless, but it is also pointless).
