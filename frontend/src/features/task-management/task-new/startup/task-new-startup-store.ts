/**
 * Step three's state (design D4, D6; ui-design §狀態管理; clarification Q10):
 * the sample count exactly as typed, whether it was edited by hand, the
 * prefill it was last set to, and data isolation. Entering step three sets
 * the count from the total and the chosen categories' ratios again unless it
 * was edited, so an edited count is never overwritten.
 */
import { useSyncExternalStore } from "react";

import { createSliceStore } from "../slice-store";
import { prefillSampling } from "./startup-rules";

/** Step three's content. */
export interface StartupState {
  /** The sample count as typed; never turned into a number behind the user's back. */
  samplingRaw: string;
  /** The count was typed by hand, so entering step three keeps it. */
  edited: boolean;
  /** The prefilled count it was last set to; null before step three is first entered. */
  prefilled: number | null;
  /** Data isolation; on at first (S187). */
  isolationEnabled: boolean;
}

const INITIAL: StartupState = {
  samplingRaw: "",
  edited: false,
  prefilled: null,
  isolationEnabled: true,
};

const store = createSliceStore(INITIAL);

/** The current content. */
export const getStartupState = store.get;

/** Subscribes to changes; returns the unsubscribe function. */
export const subscribeStartup = store.subscribe;

/** The content, re-rendering on every change. */
export function useStartupState(): StartupState {
  return useSyncExternalStore(store.subscribe, store.get);
}

/** Entering step three: an unedited count is prefilled from `total` and `ratios` again. */
export function enterStartup(total: number, ratios: readonly number[]): void {
  store.set((current) => {
    if (current.edited) return current;
    const prefilled = prefillSampling(total, ratios);
    if (current.prefilled === prefilled && current.samplingRaw === String(prefilled)) {
      return current;
    }
    return { ...current, prefilled, samplingRaw: String(prefilled) };
  });
}

/** The count as typed; it now counts as edited by hand. */
export function setSamplingRaw(samplingRaw: string): void {
  store.set((current) => ({ ...current, samplingRaw, edited: true }));
}

/** Turns data isolation on or off; no confirmation is asked (Q9). */
export function setIsolationEnabled(isolationEnabled: boolean): void {
  store.set((current) => ({ ...current, isolationEnabled }));
}

/** True when the count differs from its prefill or isolation is off. */
export function isStartupDirty(): boolean {
  const { samplingRaw, prefilled, isolationEnabled } = store.get();
  return (prefilled !== null && samplingRaw !== String(prefilled)) || !isolationEnabled;
}

/** Puts a reload's step three back as it was saved. */
export function restoreStartup(state: StartupState): void {
  store.set(() => state);
}

/** Back to the start. */
export const clearStartup = store.reset;
