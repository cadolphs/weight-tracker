// The owner's migration output, judged by the app that will import it: the
// document parses, and merging it (with nothing, with itself, with a later
// save) loses nothing. Builds a hosted-shaped SQLite with node:sqlite and
// runs the real script (needs `uv`, as the Python gates do).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { emptyDocument, parseDocument, type Document } from "../../../app/core/document";
import { merge } from "../../../app/core/merge";

const SCRIPT = join(import.meta.dirname, "../../../scripts/migrate/sqlite_to_document.py");

let dir: string;
let migrated: Document;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "owner-migration-"));
  const db = new DatabaseSync(join(dir, "weight.db"));
  db.exec(`
    CREATE TABLE entries (date TEXT PRIMARY KEY, weight_kg REAL NOT NULL, logged_at TEXT, entry_ms INTEGER);
    CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, name TEXT NOT NULL, payload TEXT NOT NULL);
    CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_ts TEXT NOT NULL);
    INSERT INTO schema_version VALUES (1, '2026-07-21T06:00:00+00:00');
  `);
  const entry = db.prepare("INSERT INTO entries VALUES (?, ?, ?, ?)");
  entry.run("2026-07-23", 82.4, "2026-07-23T06:45:00.123456+00:00", 4200);
  entry.run("2026-07-21", 82.6, null, null);
  entry.run("2026-07-22", 82.1, "2026-07-25T19:02:00+00:00", null);
  const event = db.prepare("INSERT INTO events (ts, name, payload) VALUES (?, ?, ?)");
  event.run("2026-07-21T06:45:00+00:00", "entry.saved", '{"date": "2026-07-21", "entry_ms": null}');
  event.run("2026-07-23T06:45:00.123456+00:00", "entry.saved", '{"date": "2026-07-23", "entry_ms": 4200, "backdated": false}');
  event.run("2026-07-23T06:45:01+00:00", "trend.view.opened", "{}");
  db.close();
  execFileSync("uv", ["run", "--frozen", "python", SCRIPT, join(dir, "weight.db"), join(dir, "owner.json")], { stdio: "pipe" });
  const parsed = parseDocument(JSON.parse(readFileSync(join(dir, "owner.json"), "utf8")));
  if (!parsed.ok) throw new Error(`the migrated document was refused: ${parsed.problem}`);
  migrated = parsed.document;
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the owner's migrated document (scripts/migrate/sqlite_to_document.py)", () => {
  test("parses as a format-1 document with the record keyed by day", () => {
    expect(migrated.format_version).toBe(1);
    expect(migrated.entries).toEqual([
      { day: "2026-07-21", weight_kg: 82.6, saved_at: "2026-07-21T00:00:00+00:00", entry_ms: null },
      { day: "2026-07-22", weight_kg: 82.1, saved_at: "2026-07-25T19:02:00+00:00", entry_ms: null },
      { day: "2026-07-23", weight_kg: 82.4, saved_at: "2026-07-23T06:45:00.123456+00:00", entry_ms: 4200 },
    ]);
    expect(migrated.events).toHaveLength(3);
  });

  test("round-trips through merge losslessly", () => {
    expect(merge(migrated, emptyDocument())).toEqual(migrated);
    expect(merge(emptyDocument(), migrated)).toEqual(migrated);
    expect(merge(migrated, migrated)).toEqual(migrated);
  });

  test("a newer save on any device beats the fallback stamp of a NULL logged_at", () => {
    const device: Document = {
      format_version: 1,
      entries: [{ day: "2026-07-21", weight_kg: 83.0, saved_at: "2026-07-21T00:00:01+00:00", entry_ms: 3000 }],
      events: [],
    };
    expect(merge(migrated, device).entries.find((e) => e.day === "2026-07-21")?.weight_kg).toBe(83.0);
  });
});
