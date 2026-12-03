// The shell's sync step over the working copy (ADR-016): whatever the sync
// does, a save that lands while it runs survives in the working copy. The
// working copy here is an in-memory stand-in that serialises its operations
// the way IndexedDB does, with a hook to land a save between any two of them.
import { beforeEach, describe, expect, test } from "vitest";
import { emptyDocument, type Document } from "../../../app/core/document";
import { applySave } from "../../../app/core/save";
import type { ReplicaContent } from "../../../app/core/sync";
import type { ReplicaProvider } from "../../../app/shell/replica";
import { syncOnce } from "../../../app/shell/sync";
import type { WorkingCopy } from "../../../app/shell/working-copy";

const NOW = "2026-07-21T06:45:00+00:00";
const REPLICA_ENTRY = { day: "2026-07-19", weight_kg: 82.6, saved_at: "2026-07-19T06:45:00+00:00", entry_ms: null };

class SerialWorkingCopy implements WorkingCopy {
  held: Document = emptyDocument();
  /** Runs after each operation completes, before the next one starts. */
  afterEach: (() => Promise<void>) | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  private serialised<T>(operation: () => T): Promise<T> {
    const turn = this.queue.then(async () => {
      const result = operation();
      const between = this.afterEach;
      this.afterEach = null;
      if (between !== null) await between();
      return result;
    });
    this.queue = turn.catch(() => {});
    return turn;
  }

  read(): Promise<Document> {
    return this.serialised(() => this.held);
  }

  update(step: (held: Document) => Document): Promise<Document> {
    return this.serialised(() => {
      this.held = step(this.held);
      return this.held;
    });
  }
}

function replicaHolding(content: ReplicaContent): ReplicaProvider & { written: Document[] } {
  const written: Document[] = [];
  return {
    written,
    kind: "google-drive",
    name: "Fake",
    fileName: "weight-tracker.json",
    permission: { scope: "", reach: "", location: "" },
    available: () => true,
    attached: () => true,
    returningFromAttach: () => false,
    attach: () => Promise.resolve(),
    detach: () => Promise.resolve(),
    read: () => Promise.resolve(content),
    write: (document) => {
      written.push(document);
      return Promise.resolve();
    },
  };
}

const clock = { now: () => new Date(NOW) };

function saveToday(held: Document): Document {
  const outcome = applySave(held, { weight: "82.4", date: "2026-07-21", today: "2026-07-21", entry_ms: 4200, now: NOW });
  if (outcome.outcome !== "saved") throw new Error(outcome.reason);
  return outcome.document;
}

beforeEach(() => {
  const held = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    removeItem: (key: string) => void held.delete(key),
  } as unknown as Storage;
});

describe("syncOnce never drops a save that lands while it runs", () => {
  test("a save landing between the sync's working-copy operations survives in the working copy", async () => {
    const workingCopy = new SerialWorkingCopy();
    const replica = replicaHolding({ kind: "content", raw: { format_version: 1, entries: [REPLICA_ENTRY], events: [] } });
    workingCopy.afterEach = async () => {
      await new SerialWorkingCopy().read(); // a tick, as a click handler would take
      workingCopy.held = saveToday(workingCopy.held);
    };

    const state = await syncOnce({ clock, workingCopy, replica });

    expect(state.result).toBe("succeeded");
    expect(workingCopy.held.entries.map((entry) => [entry.day, entry.weight_kg])).toEqual([
      ["2026-07-19", 82.6],
      ["2026-07-21", 82.4],
    ]);
  });

  test("the next sync carries that save to the replica", async () => {
    const workingCopy = new SerialWorkingCopy();
    const replica = replicaHolding({ kind: "content", raw: { format_version: 1, entries: [REPLICA_ENTRY], events: [] } });
    workingCopy.afterEach = async () => {
      workingCopy.held = saveToday(workingCopy.held);
    };
    await syncOnce({ clock, workingCopy, replica });
    await syncOnce({ clock, workingCopy, replica });

    const last = replica.written.at(-1)!;
    expect(last.entries.map((entry) => entry.day)).toEqual(["2026-07-19", "2026-07-21"]);
  });

  test("a replica file that cannot be trusted leaves the working copy exactly as it was", async () => {
    const workingCopy = new SerialWorkingCopy();
    workingCopy.held = saveToday(emptyDocument());
    const before = workingCopy.held;
    const replica = replicaHolding({ kind: "content", raw: "a shopping list" });

    const state = await syncOnce({ clock, workingCopy, replica });

    expect(state).toMatchObject({ result: "refused", problem: "not_a_document" });
    expect(workingCopy.held).toBe(before);
    expect(replica.written).toEqual([]);
  });
});
