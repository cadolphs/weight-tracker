// The Dropbox adapter of the replica port (ADR-016, slice 3).
import type { ReplicaContent } from "../core/sync";
import type { Clock } from "./clock";
import { readStoredSession, ReplicaFailure, type ReplicaProvider } from "./replica";

export const DROPBOX_FILE_NAME = "weight-tracker.json";

export function dropboxProvider(appKey: string, _clock: Clock): ReplicaProvider {
  const kind = "dropbox" as const;
  return {
    kind,
    name: "Dropbox",
    fileName: DROPBOX_FILE_NAME,
    permission: {
      scope: "App folder",
      reach: "It reaches only files this app created, inside the app's own folder under Apps in your Dropbox, never your other files.",
      location: `The replica is one file named ${DROPBOX_FILE_NAME} in that folder, which you can open and read.`,
    },
    available: () => appKey !== "",
    attached: () => readStoredSession(kind) !== null,
    async attach() {
      throw new ReplicaFailure("provider_error", "not implemented");
    },
    async detach() {},
    async read(): Promise<ReplicaContent> {
      throw new ReplicaFailure("provider_error", "not implemented");
    },
    async write() {
      throw new ReplicaFailure("provider_error", "not implemented");
    },
  };
}
