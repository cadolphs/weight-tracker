// The composition root: the one place effects are wired (ADR-005 in the
// browser). Production wires the system clock, the IndexedDB working copy and
// the pure picture; the acceptance seam may hand in a clock and a failing
// picture through `window.__weightTrackerHooks` BEFORE the app boots -- the
// same two doors the Tier A driver had (clock, picture_of), nothing else.
import { pictureOf as purePictureOf, trendlessPictureOf, type Picture } from "../core/picture";
import type { Entry } from "../core/types";
import { type Clock, systemClock } from "./clock";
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
  /** The picture, or the trendless picture when the smoothing fails: ADR-014's
   * one degrade boundary. The morning entry is never blocked by the trend. */
  pictureOrDegrade(entries: readonly Entry[]): Picture;
}

export function composeApp(): App {
  const hooks = window.__weightTrackerHooks ?? {};
  const pictureOf = hooks.pictureOf ?? purePictureOf;
  return {
    clock: hooks.clock ?? systemClock,
    workingCopy: indexedDbWorkingCopy,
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
