// The save flow as a pure function of the document (the POST /entries route,
// now on the device): validate the weight, then the date, classify the save
// as a morning or a repair (ADR-011), replace the day's entry, mark ONE
// entry.saved event with the verdict as a payload word.
import type { IsoDay } from "./days";
import type { Document } from "./document";
import { markEvent } from "./trail-write";
import type { Entry, RejectionReason } from "./types";
import { isRejected } from "./types";
import { isBackdated, validateEntryDate, validateWeight } from "./validation";
import { confirmationText, REJECTION_MESSAGES } from "./views";

export interface SaveRequest {
  /** The typed weight, as typed. */
  readonly weight: string;
  /** The picked day (the date row's value). */
  readonly date: string;
  /** The device's own calendar day. */
  readonly today: IsoDay;
  /** KPI-1 duration from screen-interactive to the save tap, in ms. */
  readonly entry_ms: number | null;
  /** The save instant, stamped by the shell's clock. */
  readonly now: string;
}

export type SaveOutcome =
  | {
      readonly outcome: "saved";
      readonly confirmation: string;
      readonly day: IsoDay;
      readonly weight_kg: number;
      readonly document: Document;
    }
  | {
      readonly outcome: "rejected";
      readonly reason: RejectionReason;
      readonly message: string;
      readonly echo: string;
    };

export function applySave(document: Document, request: SaveRequest): SaveOutcome {
  const weightKg = validateWeight(request.weight);
  if (isRejected(weightKg)) return rejectedSave(weightKg.reason, request.weight);
  const day = validateEntryDate(request.date, request.today);
  if (isRejected(day)) return rejectedSave(day.reason, request.weight);
  const backdated = isBackdated(day, request.today);
  const entry: Entry = {
    day,
    weight_kg: weightKg,
    saved_at: request.now,
    entry_ms: backdated ? null : request.entry_ms,
  };
  const withEntry: Document = { ...document, entries: upsert(document.entries, entry) };
  return {
    outcome: "saved",
    confirmation: confirmationText(day, weightKg),
    day,
    weight_kg: weightKg,
    document: markEvent(withEntry, "entry.saved", request.now, {
      date: day,
      entry_ms: entry.entry_ms,
      backdated,
    }),
  };
}

function rejectedSave(reason: RejectionReason, echo: string): SaveOutcome {
  return { outcome: "rejected", reason, message: REJECTION_MESSAGES[reason], echo };
}

function upsert(entries: readonly Entry[], entry: Entry): Entry[] {
  return [...entries.filter((held) => held.day !== entry.day), entry].sort((a, b) =>
    a.day < b.day ? -1 : a.day > b.day ? 1 : 0,
  );
}
