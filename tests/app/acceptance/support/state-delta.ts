// Universe / state-delta assertions, ported from tests/common/state_delta.py:
// every mutating scenario names what may change; every slot it does not name
// must be unchanged (fail-closed).
import { expect } from "@playwright/test";

export type Predicate<T> = (before: T, after: T) => void;

export const unchanged = <T>(): Predicate<T> => (before, after) => expect(after as unknown).toEqual(before);
export const setTo = <T>(value: T): Predicate<T> => (_before, after) => expect(after as unknown).toEqual(value);
export const changedBy = (delta: number): Predicate<number> => (before, after) => expect(after).toBe(before + delta);
export const satisfying = <T>(check: (after: T, before: T) => void): Predicate<T> => (before, after) => check(after, before);

export function assertStateDelta<U extends object>(
  before: U,
  after: U,
  expected: Partial<{ [K in keyof U]: Predicate<U[K]> }>,
): void {
  for (const slot of Object.keys(before) as (keyof U)[]) {
    const predicate = expected[slot] ?? unchanged<U[keyof U]>();
    predicate(before[slot], after[slot]);
  }
  for (const slot of Object.keys(expected)) expect(slot in before, `unknown universe slot ${slot}`).toBe(true);
}
