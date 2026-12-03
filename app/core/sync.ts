// Sync as the core sees it (ADR-016): given the working copy and what the
// replica held, the ONE document both sides must now carry -- the pure merge
// -- or a refusal when the replica's file is not a document the app can
// trust. The shell does the reading and the writing around this step.
import { parseDocument, type Document, type DocumentProblem } from "./document";
import { canonicalJson, merge } from "./merge";

/** What a replica read brought back: no file at all, or the file's content
 * as parsed JSON (judged here, never by the adapter). */
export type ReplicaContent = { readonly kind: "missing" } | { readonly kind: "content"; readonly raw: unknown };

export type Reconciled =
  | {
      readonly outcome: "merged";
      readonly document: Document;
      /** The replica already holds exactly this document: no write needed. */
      readonly replicaUpToDate: boolean;
    }
  | { readonly outcome: "refused"; readonly problem: DocumentProblem };

export function reconcile(held: Document, replica: ReplicaContent): Reconciled {
  if (replica.kind === "missing") return { outcome: "merged", document: held, replicaUpToDate: false };
  const parsed = parseDocument(replica.raw);
  if (!parsed.ok) return { outcome: "refused", problem: parsed.problem };
  const document = merge(held, parsed.document);
  return { outcome: "merged", document, replicaUpToDate: canonicalJson(document) === canonicalJson(parsed.document) };
}
