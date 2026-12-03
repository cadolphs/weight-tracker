// The Document -- the one shape in which a record and its trail are written
// down (ADR-016). The working copy, a replica and an export are all this.
import { parseIsoDay } from "./days";
import type { Event } from "./trail";
import { MAX_WEIGHT_KG, MIN_WEIGHT_KG, type Entry } from "./types";

export const FORMAT_VERSION = 1;

export interface Document {
  readonly format_version: number;
  readonly entries: readonly Entry[];
  readonly events: readonly Event[];
}

export function emptyDocument(): Document {
  return { format_version: FORMAT_VERSION, entries: [], events: [] };
}

/** Why a document was refused: not one at all, written by a newer app, or
 * shaped like one but holding something the record cannot carry. */
export const DOCUMENT_PROBLEMS = ["not_a_document", "newer_format", "malformed"] as const;
export type DocumentProblem = (typeof DOCUMENT_PROBLEMS)[number];

export type ParsedDocument =
  | { readonly ok: true; readonly document: Document }
  | { readonly ok: false; readonly problem: DocumentProblem };

/** Total parse of untrusted JSON data into a Document, or a refusal. */
export function parseDocument(raw: unknown): ParsedDocument {
  if (!isRecord(raw)) return refusal("not_a_document");
  const version = raw["format_version"];
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return refusal("not_a_document");
  }
  if (version > FORMAT_VERSION) return refusal("newer_format");
  const entries = raw["entries"];
  const events = raw["events"];
  if (!Array.isArray(entries) || !Array.isArray(events)) return refusal("malformed");
  const parsedEntries: Entry[] = [];
  const days = new Set<string>();
  for (const candidate of entries) {
    const entry = parseEntry(candidate);
    if (entry === null || days.has(entry.day)) return refusal("malformed");
    days.add(entry.day);
    parsedEntries.push(entry);
  }
  const parsedEvents: Event[] = [];
  for (const candidate of events) {
    const event = parseEvent(candidate);
    if (event === null) return refusal("malformed");
    parsedEvents.push(event);
  }
  return { ok: true, document: { format_version: FORMAT_VERSION, entries: parsedEntries, events: parsedEvents } };
}

function refusal(problem: DocumentProblem): ParsedDocument {
  return { ok: false, problem };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseEntry(candidate: unknown): Entry | null {
  if (!isRecord(candidate)) return null;
  const day = candidate["day"];
  const weight = candidate["weight_kg"];
  const savedAt = candidate["saved_at"];
  const entryMs = candidate["entry_ms"];
  if (typeof day !== "string" || parseIsoDay(day) === null) return null;
  if (typeof weight !== "number" || !Number.isFinite(weight)) return null;
  if (weight < MIN_WEIGHT_KG || weight > MAX_WEIGHT_KG) return null;
  if (typeof savedAt !== "string") return null;
  if (entryMs !== undefined && entryMs !== null && typeof entryMs !== "number") return null;
  return { day, weight_kg: weight, saved_at: savedAt, entry_ms: entryMs ?? null };
}

function parseEvent(candidate: unknown): Event | null {
  if (!isRecord(candidate)) return null;
  const ts = candidate["ts"];
  const name = candidate["name"];
  const payload = candidate["payload"] ?? {};
  if (typeof ts !== "string" || typeof name !== "string" || !isRecord(payload)) return null;
  return { ts, name, payload };
}
