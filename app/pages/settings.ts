// Settings: where the record lives, the replica (attach, detach, sign in
// again, last sync), export, import (merged by the pure merge), the KPI
// report link.
import { parseDocument, type DocumentProblem } from "../core/document";
import { merge } from "../core/merge";
import { deviceLocalDay } from "../shell/clock";
import { composeApp } from "../shell/composition";
import { downloadDocument, readJsonFile } from "../shell/files";
import type { ReplicaProvider } from "../shell/replica";
import { clearSyncState, readSyncState, SYNC_STATE_KEY, syncOnce, type SyncState } from "../shell/sync";
import { isStoragePersisted } from "../shell/working-copy";

const app = composeApp();
const exportButton = document.getElementById("export-document") as HTMLButtonElement;
const importInput = document.getElementById("import-document") as HTMLInputElement;
const importFeedback = document.getElementById("import-feedback")!;
const storageState = document.getElementById("storage-state")!;
const recordSummary = document.getElementById("record-summary")!;
const disclosure = document.getElementById("replica-disclosure")!;
const replicaState = document.getElementById("replica-state")!;
const syncStateLine = document.getElementById("sync-state")!;
const attachedControls = document.getElementById("replica-attached")!;
const reauthoriseButton = document.getElementById("reauthorise-replica") as HTMLButtonElement;
const detachButton = document.getElementById("detach-replica") as HTMLButtonElement;
const providerList = document.getElementById("replica-providers")!;

const REFUSALS: Record<DocumentProblem, string> = {
  not_a_document: "That file is not a weight-tracker document. Nothing was changed.",
  newer_format: "That document was written by a newer version of the app. Nothing was changed.",
  malformed: "That document is damaged and cannot be read. Nothing was changed.",
};

const REPLICA_REFUSALS: Record<DocumentProblem, string> = {
  not_a_document: "the replica file is not a weight-tracker document",
  newer_format: "the replica file was written by a newer version of the app",
  malformed: "the replica file is damaged",
};

const DISCLOSURE_LOCAL_ONLY = disclosure.textContent ?? "";

function describeRecord(count: number): string {
  return count === 1 ? "1 entry" : `${count} entries`;
}

async function refreshSummary(): Promise<void> {
  const document = await app.workingCopy.read();
  recordSummary.textContent = `This browser holds ${describeRecord(document.entries.length)}.`;
  storageState.textContent = (await isStoragePersisted())
    ? "The browser has agreed to keep it."
    : "The browser has not yet promised to keep it; it may be cleared with site data.";
}

// ---- the replica ----------------------------------------------------------

function syncStateText(state: SyncState | null, provider: ReplicaProvider): string {
  if (state === null) return "Not synced yet.";
  const when = `${state.at.slice(11, 16)} UTC on ${state.at.slice(0, 10)}`;
  switch (state.result) {
    case "succeeded":
      return `Last sync at ${when}: succeeded.`;
    case "unreachable":
      return `Last sync attempt at ${when}: ${provider.name} could not be reached. Your entries are safe in this browser; sync will retry when you open the app or save next.`;
    case "session_expired":
      return `Last sync attempt at ${when}: your ${provider.name} session has expired. Sign in again to resume syncing; nothing you saved is lost.`;
    case "refused":
      return `Last sync attempt at ${when}: ${REPLICA_REFUSALS[state.problem ?? "malformed"]}, so it was left untouched. Fix or delete the file in ${provider.name} and sync will resume.`;
    case "provider_error":
      return `Last sync attempt at ${when}: ${provider.name} answered with an error. Your entries are safe in this browser; sync will retry.`;
  }
}

function renderProviderChoices(attached: ReplicaProvider | null): void {
  providerList.replaceChildren();
  providerList.hidden = attached !== null;
  if (attached !== null) return;
  for (const provider of app.providers) {
    const item = document.createElement("li");
    const explanation = document.createElement("p");
    explanation.dataset["replicaPermission"] = provider.kind;
    explanation.textContent = `${provider.name} will ask for one permission, "${provider.permission.scope}". ${provider.permission.reach} ${provider.permission.location}`;
    const button = document.createElement("button");
    button.type = "button";
    button.dataset["attachReplica"] = provider.kind;
    button.textContent = `Attach ${provider.name}`;
    if (!provider.available()) {
      button.disabled = true;
      const note = document.createElement("p");
      note.textContent = `${provider.name} is not set up on this site yet.`;
      item.append(explanation, button, note);
    } else {
      button.addEventListener("click", () => void attach(provider));
      item.append(explanation, button);
    }
    providerList.appendChild(item);
  }
}

function renderReplica(): void {
  const attached = app.replica();
  renderProviderChoices(attached);
  attachedControls.hidden = attached === null;
  if (attached === null) {
    replicaState.textContent = "No replica attached.";
    syncStateLine.textContent = "";
    disclosure.textContent = DISCLOSURE_LOCAL_ONLY;
    return;
  }
  replicaState.textContent = `${attached.name} is attached: the replica is the file ${attached.fileName} in your ${attached.name}.`;
  const state = readSyncState();
  syncStateLine.textContent = syncStateText(state, attached);
  reauthoriseButton.hidden = state?.result !== "session_expired";
  disclosure.textContent = `Your record and its trail live in this browser and in your ${attached.name}. Nothing the makers of this app operate ever holds them.`;
}

async function syncNow(provider: ReplicaProvider): Promise<void> {
  await syncOnce({ clock: app.clock, workingCopy: app.workingCopy, replica: provider });
  renderReplica();
  await refreshSummary();
}

async function attach(provider: ReplicaProvider): Promise<void> {
  try {
    await provider.attach();
  } catch {
    replicaState.textContent = `${provider.name} was not attached: the sign-in did not complete. Nothing was changed.`;
    return;
  }
  renderReplica();
  await syncNow(provider);
}

async function detach(): Promise<void> {
  const attached = app.replica();
  if (attached === null) return;
  await attached.detach();
  clearSyncState();
  renderReplica();
}

reauthoriseButton.addEventListener("click", () => {
  const attached = app.replica();
  if (attached !== null) void attach(attached);
});
detachButton.addEventListener("click", () => void detach());
window.addEventListener("storage", (event) => {
  if (event.key === SYNC_STATE_KEY || event.key === null) renderReplica();
});

// ---- export and import ----------------------------------------------------

async function exportDocument(): Promise<void> {
  downloadDocument(await app.workingCopy.read(), deviceLocalDay(app.clock));
}

async function importDocument(): Promise<void> {
  const file = importInput.files?.[0];
  if (file === undefined) return;
  importFeedback.hidden = false;
  const raw = await readJsonFile(file);
  const parsed = parseDocument(raw);
  if (!parsed.ok) {
    importFeedback.textContent = REFUSALS[parsed.problem];
    importInput.value = "";
    return;
  }
  const held = await app.workingCopy.read();
  const merged = merge(held, parsed.document);
  await app.workingCopy.write(merged);
  const added = merged.entries.length - held.entries.length;
  importFeedback.textContent = `Imported ${describeRecord(parsed.document.entries.length)}; the record now holds ${describeRecord(merged.entries.length)} (${added} new).`;
  importInput.value = "";
  await refreshSummary();
  const attached = app.replica();
  if (attached !== null) await syncNow(attached);
}

exportButton.addEventListener("click", () => void exportDocument());
importInput.addEventListener("change", () => void importDocument());
renderReplica();
void refreshSummary().then(() => {
  document.documentElement.dataset["ready"] = "true";
  // A provider whose consent lives on its own site sent the person back here
  // mid-attach: finish that attach (and the first sync) now.
  const returning = app.providers.find((provider) => provider.returningFromAttach());
  if (returning !== undefined) void attach(returning);
});
