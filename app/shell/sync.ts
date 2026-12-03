// Sync in the shell (ADR-016): read the replica, reconcile with the working
// copy by the pure rule INSIDE the working copy's one atomic step, then write
// the replica. No preconditions on the replica write. The last outcome is
// kept in browser storage so the settings can show it, whichever page ran
// the sync.
import type { DocumentProblem } from "../core/document";
import { DOCUMENT_PROBLEMS } from "../core/document";
import { reconcile, type Reconciled } from "../core/sync";
import { type Clock, stampNow } from "./clock";
import { ReplicaFailure, type ReplicaFailureReason, type ReplicaProvider } from "./replica";
import type { WorkingCopy } from "./working-copy";

export const SYNC_STATE_KEY = "weight-tracker.sync";

export type SyncResult = "succeeded" | ReplicaFailureReason | "refused";
const SYNC_RESULTS: readonly SyncResult[] = ["succeeded", "unreachable", "session_expired", "provider_error", "refused"];

export interface SyncState {
  /** When the attempt finished, in the stamp grammar. */
  readonly at: string;
  readonly result: SyncResult;
  readonly problem?: DocumentProblem;
}

function isSyncState(value: unknown): value is SyncState {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (typeof record["at"] !== "string") return false;
  if (!(SYNC_RESULTS as readonly unknown[]).includes(record["result"])) return false;
  const problem = record["problem"];
  return problem === undefined || (DOCUMENT_PROBLEMS as readonly unknown[]).includes(problem);
}

export function readSyncState(): SyncState | null {
  try {
    const raw = localStorage.getItem(SYNC_STATE_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return isSyncState(parsed) ? parsed : null;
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
}

/** One sync attempt. The working copy is the one source of truth: the merge
 * runs inside its atomic step, so nothing saved before or during the
 * attempt is ever lost; a page re-reads the working copy afterwards. */
export async function syncOnce(deps: SyncDependencies): Promise<SyncState> {
  const finish = (result: SyncResult, problem?: DocumentProblem): SyncState => {
    const state: SyncState = { at: stampNow(deps.clock), result, ...(problem !== undefined ? { problem } : {}) };
    writeSyncState(state);
    return state;
  };
  const failureOf = (failure: unknown): ReplicaFailureReason =>
    failure instanceof ReplicaFailure ? failure.reason : "provider_error";

  let content;
  try {
    content = await deps.replica.read();
  } catch (failure) {
    return finish(failureOf(failure));
  }
  let reconciled: Reconciled | undefined;
  const held = await deps.workingCopy.update((current) => {
    reconciled = reconcile(current, content);
    return reconciled.outcome === "merged" ? reconciled.document : current;
  });
  if (reconciled === undefined) throw new Error("the working copy ran no step");
  if (reconciled.outcome === "refused") return finish("refused", reconciled.problem);
  try {
    if (!reconciled.replicaUpToDate) await deps.replica.write(held);
  } catch (failure) {
    return finish(failureOf(failure));
  }
  return finish("succeeded");
}
