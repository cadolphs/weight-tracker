// Sync with the attached replica from any page that reads the working copy
// (ADR-016): on open, after each save or import, and when the browser
// reports coming back online. One sync at a time, the next queued behind
// it; never awaited by a save, never blocking the morning entry. After every
// attempt the page is told, so it can re-read the working copy and repaint.
import type { App } from "./composition";
import { syncOnce, type SyncState } from "./sync";

export interface Syncing {
  /** Queue a sync behind any in flight; resolves once it has run. */
  sync(): Promise<void>;
}

export function keepInSync(app: Pick<App, "clock" | "workingCopy" | "replica">, onSynced: (state: SyncState) => void | Promise<void>): Syncing {
  let syncing: Promise<void> = Promise.resolve();
  function sync(): Promise<void> {
    const replica = app.replica();
    if (replica === null) return Promise.resolve();
    syncing = syncing.then(async () => {
      const state = await syncOnce({ clock: app.clock, workingCopy: app.workingCopy, replica });
      await onSynced(state);
    });
    return syncing;
  }
  window.addEventListener("online", () => void sync());
  void sync();
  return { sync };
}
