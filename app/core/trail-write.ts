// The trail's ONE write entry point (ADR-015, carried into the document by
// ADR-016): a name from the closed vocabulary, a stamp, a payload -- appended,
// never edited. Free text cannot be marked: the type is the vocabulary gate.
import type { Document } from "./document";
import type { EventName } from "./trail";

export function markEvent(
  document: Document,
  name: EventName,
  ts: string,
  payload: Readonly<Record<string, unknown>> = {},
): Document {
  return { ...document, events: [...document.events, { ts, name, payload }] };
}
