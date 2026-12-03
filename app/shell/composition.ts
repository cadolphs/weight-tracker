// The composition root: the one place effects are wired (ADR-005 in the
// browser). Production wires the system clock, the IndexedDB working copy and
// the pure picture; the acceptance seam may hand in a clock and a failing
// picture through `window.__weightTrackerHooks` BEFORE the app boots -- the
// same two doors the Tier A driver had (clock, picture_of), nothing else.
import { pictureOf as purePictureOf, trendlessPictureOf, type Picture } from "../core/picture";
import type { Entry } from "../core/types";
import { type Clock, systemClock } from "./clock";
import { dropboxProvider } from "./dropbox";
import { googleDriveProvider } from "./google-drive";
import { attachedProvider, type ReplicaProvider } from "./replica";
import { indexedDbWorkingCopy, type WorkingCopy } from "./working-copy";

export interface TestHooks {
  clock?: Clock;
  pictureOf?: (entries: readonly Entry[]) => Picture;
}

declare global {
  interface Window {
    __weightTrackerHooks?: TestHooks;
  }
}

export interface App {
  readonly clock: Clock;
  readonly workingCopy: WorkingCopy;
  /** Every replica kind this build offers, in the order the settings list them. */
  readonly providers: readonly ReplicaProvider[];
  /** The provider holding the attached session, if any (one replica at a time). */
  replica(): ReplicaProvider | null;
  /** The picture, or the trendless picture when the smoothing fails: ADR-014's
   * one degrade boundary. The morning entry is never blocked by the trend. */
  pictureOrDegrade(entries: readonly Entry[]): Picture;
}

export function composeApp(): App {
  const hooks = window.__weightTrackerHooks ?? {};
  const pictureOf = hooks.pictureOf ?? purePictureOf;
  const clock = hooks.clock ?? systemClock;
  const providers = [
    googleDriveProvider(import.meta.env["VITE_GOOGLE_CLIENT_ID"] ?? "", clock),
    dropboxProvider(import.meta.env["VITE_DROPBOX_APP_KEY"] ?? "", clock),
  ];
  return {
    clock,
    workingCopy: indexedDbWorkingCopy,
    providers,
    replica: () => attachedProvider(providers),
    pictureOrDegrade(entries) {
      try {
        return pictureOf(entries);
      } catch (failure) {
        console.warn("picture.degraded", failure);
        return trendlessPictureOf(entries);
      }
    },
  };
}

export function registerServiceWorker(): void {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  }
}
