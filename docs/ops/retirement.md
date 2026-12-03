# Retiring the hosted machine and the Python code (ADR-016, slice 2)

Gated on `docs/ops/owner-migration.md` step 6 having been verified by the
owner, and on the Drive replica holding the record on both of his devices.
Nothing here was performed by an agent; every step below is destructive and
is the owner's to run, in this order. Stop at the first surprise.

## A. Infrastructure, in order

1. **Last look at the record.** On the phone and the laptop the static app
   shows the same entry count; `weight-tracker.json` in Drive carries it.
   Export the document from settings once more and keep that file.
2. **Fly machine.** `fly apps list` shows `weight-tracker-cadolphs`.
   `fly machine list -a weight-tracker-cadolphs`, then
   `fly machine destroy <id> --force -a weight-tracker-cadolphs`. The
   health-checked HTTP service stops here; the Pages app is unaffected.
3. **Fly volume.** `fly volumes list -a weight-tracker-cadolphs`, then
   `fly volumes destroy <vol-id> -a weight-tracker-cadolphs`. This deletes
   `/data/weight.db`; the pulled copy from the migration and the Drive
   file are the surviving copies.
4. **Fly app and its secrets.** `fly apps destroy weight-tracker-cadolphs`
   removes the app and with it `PASSPHRASE_HASH`, `SESSION_SIGNING_KEY`,
   `REPLICA_URL`, `LITESTREAM_ACCESS_KEY_ID`, `LITESTREAM_SECRET_ACCESS_KEY`.
5. **Litestream** ran inside the machine; it is gone with step 2. Nothing
   else to do.
6. **R2 bucket and its secrets.** In the Cloudflare dashboard: R2 → the
   replica bucket → delete every object (the Litestream generations) →
   delete the bucket. Then R2 → Manage API tokens → revoke the read-write
   token Litestream used and the read-only token CI used.
7. **GitHub secrets.** Settings → Secrets and variables → Actions: delete
   `FLY_API_TOKEN`, `R2_REPLICA_URL`, `R2_READONLY_ACCESS_KEY_ID`,
   `R2_READONLY_SECRET_ACCESS_KEY`. Keep the variable
   `VITE_GOOGLE_CLIENT_ID`.
8. Revoke the Fly deploy token at Fly → Account → Tokens.

## B. The repository, in one PR after A

Delete, in this order (the CI must stay green at the end of the PR; it is
fine for intermediate commits to be red):

1. `.github/workflows/ci-deploy.yml`: the `gates` job (Python) and the
   `deploy` job (Fly + smoke); `pages` keeps `needs: app-gates`. The
   `astral-sh/setup-uv` step in `app-gates` stays only while
   `scripts/migrate` and `scripts/goldens/generate.py` need Python (see 6).
2. `src/weight_tracker/` entirely: core, shell, web (routes, templates,
   static), ports, composition, main.
3. `tests/weight-trend-tracker/` (the HTTP acceptance driver, its steps,
   the Python property suites: all ported to `tests/app/`) and
   `tests/common/state_delta.py`.
4. `Dockerfile`, `fly.toml`, `.env.example` (replace with one listing only
   `VITE_GOOGLE_CLIENT_ID`).
5. `scripts/check_probe_presence.py`, `scripts/vulture_whitelist.py`,
   `scripts/mutate.sh` (cosmic-ray; `npm run mutate` replaced it).
6. `scripts/goldens/generate.py` imports the Python core: regenerate the
   goldens one last time first (they are committed and frozen), then
   delete the script and the `goldens` npm script. `scripts/migrate/` is
   stdlib-only and may stay for the record, or go with its tests
   (`tests/migrate/`, `tests/app/migrate/`): the migration is done.
7. `pyproject.toml`, `uv.lock`, `.python-version` if present, `.venv`
   ignores stay harmless.
8. `.pre-commit-config.yaml`: remove the ruff, mypy, import-linter,
   vulture and probe-presence hooks; add `npm run typecheck` if a
   pre-commit gate is still wanted.

Then the documents:

- `CLAUDE.md`: the paradigm section now points at `app/core` (pure
  functions over readonly data) and `app/shell`; the mutation strategy
  section names `npm run mutate` (Stryker) instead of `scripts/mutate.sh`
  and cosmic-ray; the "Python stays in the repo for now" note goes.
- `docs/product/architecture/brief.md`: the hosted shape is already marked
  superseded; rewrite the stack paragraph to the static app, the working
  copy and the replica, and drop the SQLite/Litestream/Fly rows.
- `docs/product/architecture/secret-setup.md`: retire; the only
  configuration left is the public client id.
- `docs/ops/static-deploy.md`: drop "until slice 2 retires it".
- `GLOSSARY.md` is already in the new language.
- Close #9 with the counts from the migration and a link to the Drive
  spike results.

## C. What is deliberately kept

- Git history holds the Python core; ADR-004, 006, 011 and 012 still
  describe the maths, now in `app/core/trend.ts` and friends.
- The goldens under `tests/app/goldens/` are the frozen witness of the
  Python core and stay forever.
