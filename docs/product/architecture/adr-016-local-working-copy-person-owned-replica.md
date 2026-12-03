# ADR-016: Public Release as a Static App — Working Copy on the Device, Replica in Storage the Person Owns, No Server of Ours

## Status

Accepted (2026-12-03, grilling session with the owner; supersedes the hosting shape for the public release). Supersedes ADR-001 (stack and hosting), ADR-002 (persistence and durability), ADR-003 (passphrase access), ADR-008, ADR-010, ADR-013 and ADR-014 (server-side delivery of the picture into the page). Amends ADR-009 and ADR-015: the trail keeps its vocabulary, its one write entry point and its one read, but lives in the document beside the record instead of in a server table. ADR-004, ADR-005, ADR-006, ADR-007, ADR-011 and ADR-012 stand unchanged; the paradigm of ADR-005 carries into the new language.

## Context

The tracker was built for one person on one Fly.io machine: SQLite behind a passphrase, Litestream to R2, the trend computed server-side and delivered into server-rendered pages. The owner now wants to release it to the public under one hard constraint: **a breach of anything we operate must never expose health data about an identifiable person.** The constraint is about liability, not about cost: the current machine would carry thousands of people at one row per day. It rules out every hosted-accounts shape, because a weight history tied to an email address is health data under GDPR Article 9 and the owner does not want to be its custodian.

Three facts about the domain made a server unnecessary rather than merely undesirable. The record is a map keyed by calendar day with no delete anywhere: re-saving a day replaces it. Two copies of such a record merge by "per day, the later save wins" with no tombstones. The trail is append-only, so two trails merge by union. The whole domain core is some 640 lines of pure arithmetic and data shaping with no I/O.

ADR-001 rejected "static SPA + browser storage" because losing the phone would lose the record. That objection still holds for a device alone; it is answered here by a replica, not by a server.

## Decision

**One static app, one origin, no server of ours. The record's working copy lives on the device. Optionally the person attaches a replica in storage they already own, and the app syncs the two.**

- **Working copy.** The device holds the record and its trail as one document in browser storage, always readable and writable, with or without a connection. The app requests persistent storage and, where no replica is attached, says plainly that the record lives only in this browser.
- **Replica.** Optional. A copy of the same document in storage the person owns and chose, written as a visible file they can open. Google Drive is the first replica kind, Dropbox the second. The app talks to the provider directly from the page; no byte of the record passes through anything we operate. The replica is plaintext: it is the person's own storage, and encryption would reintroduce "lose the key, lose everything".
- **Sync.** On open and after every save: read the replica, merge with the working copy (entries per day by later save timestamp, events by union), write both back. No write preconditions: two devices racing can overwrite one upload, but the losing device still holds its entry and restores it at its next sync, because the merge is commutative and idempotent. Timestamps come from device clocks; skew is accepted and corrected by re-saving the day.
- **One document format.** Working copy, replica file and manual export are the same document: a format version, the entries, the events. Export and import of that document ship as the escape hatch for a person who attaches no replica; the product constraint "no export/import" is unlocked for this reason and no other.
- **One core, in the browser.** The domain core is ported to TypeScript and becomes the only core. The port is pinned by golden files generated from the Python core and by property tests; the Python code is deleted once the goldens pass, with git history keeping it. The Functional Core / Imperative Shell discipline of ADR-005 carries over: pure core, effects only in the storage, replica and page adapters.
- **No gate.** The passphrase of ADR-003 protected a public URL holding one person's data. With no such URL the device lock screen is the gate.
- **Trail travels with the record.** Events are marked in the browser, stored in the document, synced by union. The KPI report is derived from them on the device and reachable from a settings link.
- **Supported platforms.** Android Chrome as an installed PWA, and desktop Chromium and Firefox. iOS is untested and nothing is promised for it; the free mitigations (persistent-storage request, install-to-home-screen nudge) stay in place for it.
- **Script policy.** No script from any origin but our own and the replica provider the person has attached, loaded only after they attach it, pinned by Content Security Policy to that provider's origin.
- **Hosting and legal surface.** Static bundle on a domain the owner controls (Cloudflare Pages or GitHub Pages), with privacy and terms pages in the bundle. The product is free; no payments, no customer records. The owner's own instance moves to this app with a replica of his own, after which the Fly machine, Litestream and R2 are retired.
- **Release slices.** One: the local-only app (port, working copy, export/import, static deploy). Two: the Google Drive replica, the owner's migration, the Fly retirement. Three: Dropbox.

## Alternatives Considered

- **Accounts with plaintext at rest on the existing machine**: Rejected. Cheapest by far (the Python core and server survive whole, only sign-up and an `account_id` column are new) but it makes us custodian of identifiable health data, which is the one thing the constraint forbids.
- **Accounts with end-to-end encryption**: Rejected. Needs the same browser-side port as this decision, plus key handling, plus an email list on the server (itself personal data with breach-notification duties) or an anonymous recovery phrase. Strictly more work than a person-owned replica for the same liability outcome.
- **Local-only with no replica ever**: Rejected as the end state, kept as release one. Device loss loses the record and phone plus laptop cannot share one record.
- **Two editions from one repo (public static app plus a self-hosted edition keeping the Python API)**: Rejected. It keeps a server, a secret set, a Docker image and a replica adapter alive for one person, and the owner's durability is better served by a provider's thirty days of file version history than by the replica he has today.
- **Two cores (Python server for the owner, TypeScript for the public)**: Rejected. Every trend change lands twice and the glossary describes two systems.
- **Replica via the File System Access API into a folder a desktop sync client watches**: Rejected. Chromium desktop only; the app is mobile-first.
- **WebDAV or S3 with credentials pasted into the browser**: Deferred. CORS varies per server and secret keys in a browser are a bad habit to teach; technical people can wait for it.
- **Dropbox first**: Rejected in favour of Google Drive on reach: every Android phone has a Google account. Dropbox follows.
- **Hidden app-data folder instead of a visible file**: Rejected. A file the person can open is the stronger version of "it is your data"; a deleted file is simply recreated from the working copy.
- **Optimistic locking on the replica write**: Rejected for release one. The merge self-heals; a person weighs once a day.

## Consequences

- Positive: nothing we operate holds anyone's record; hosting costs nothing at any number of people; the trend math and its ADRs carry over unchanged; the owner's own data ends up in storage with version history; the app works offline by construction.
- Negative / disclosed: the whole shell is rebuilt in a new language and toolchain; the acceptance suite that drove HTTP through the production composition root is retired with the server and must be rebuilt at the new seam; app registration and verification with Google and Dropbox are external dependencies with waiting time; a person who attaches no replica and clears site data loses their record, and the app says so; iOS is unsupported until someone with an iPhone tests it.
- Estimated lift at the time of decision: seven to nine developer days against the original five.
