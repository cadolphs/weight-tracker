// Sync in the shell (ADR-016): read the replica, reconcile with the working
// copy by the pure rule, write the working copy, write the replica. No
// preconditions on the replica write. The last outcome is kept in browser
// storage so the settings can show it, whichever page ran the sync.
import { emptyDocument, type Document, type DocumentProblem } from "../core/document";
import { canonicalJson, merge } from "../core/merge";
import { reconcile } from "../core/sync";
import { type Clock, stampNow } from "./clock";
import { ReplicaFailure, type ReplicaFailureReason, type ReplicaProvider } from "./replica";
import type { WorkingCopy } from "./working-copy";

export const SYNC_STATE_KEY = "weight-tracker.sync";

export type SyncResult = "succeeded" | ReplicaFailureReason | "refused";

export interface SyncState {
  /** When the attempt finished, in the stamp grammar. */
  readonly at: string;
  readonly result: SyncResult;
  readonly problem?: DocumentProblem;
}

export function readSyncState(): SyncState | null {
  try {
    const raw = localStorage.getItem(SYNC_STATE_KEY);
    return raw === null ? null : (JSON.parse(raw) as SyncState);
  } catch {
    return null;
  }
}

function writeSyncState(state: SyncState): void {
  localStorage.setItem(SYNC_STATE_KEY, JSON.stringify(state));
}

export function clearSyncState(): void {
  localStorage.removeItem(SYNC_STATE_KEY);
}

export interface SyncDependencies {
  readonly clock: Clock;
  readonly workingCopy: WorkingCopy;
  readonly replica: ReplicaProvider;
  /** The document the page holds in memory, merged in so a save that landed
   * while the replica was being read is never written over. */
  readonly inMemory?: Document;
}

export interface SyncOutcome {
  readonly state: SyncState;
  /** The document both sides now carry (null when nothing was reconciled). */
  readonly document: Document | null;
}

export async function syncOnce(deps: SyncDependencies): Promise<SyncOutcome> {
  const finish = (result: SyncResult, document: Document | null, problem?: DocumentProblem): SyncOutcome => {
    const state: SyncState = { at: stampNow(deps.clock), result, ...(problem !== undefined ? { problem } : {}) };
    writeSyncState(state);
    return { state, document };
  };
  const failureOf = (failure: unknown): ReplicaFailureReason =>
    failure instanceof ReplicaFailure ? failure.reason : "provider_error";

  let content;
  try {
    content = await deps.replica.read();
  } catch (failure) {
    return finish(failureOf(failure), null);
  }
  const held = merge(await deps.workingCopy.read(), deps.inMemory ?? emptyDocument());
  const reconciled = reconcile(held, content);
  if (reconciled.outcome === "refused") return finish("refused", null, reconciled.problem);
  if (canonicalJson(reconciled.document) !== canonicalJson(held)) await deps.workingCopy.write(reconciled.document);
  try {
    if (!reconciled.replicaUpToDate) await deps.replica.write(reconciled.document);
  } catch (failure) {
    return finish(failureOf(failure), reconciled.document);
  }
  return finish("succeeded", reconciled.document);
}
