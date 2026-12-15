/**
 * The dataset prefill's place in the New Task draft (system-design §狀態
 * 從資料集帶入; ui-design §狀態管理). It lives only in the in-memory store,
 * like the step-one summaries, and is emptied by `clearTaskNewDraft()`.
 *
 * - `idle`: nothing read for the current data (or a read was cancelled);
 * - `reading`: one Worker job per file, in file order;
 * - `done`: read and applied (data errors may still block a type);
 * - `failed`: read, but the seeded config failed the check, so nothing applied;
 * - `unreadable`: a file could not be read again; the defaults stay (Q25).
 *
 * `basis` names the data it was read from; the same basis is never read twice
 * (S135), another one is read again on entering step two (Q4).
 */
import type { PrefillFileSummary } from "../../dataset/prefill-scan";
import type { CheckedPrefill } from "./check-prefill-positions";
import type { PrefillPlan } from "./plan-prefill";

/** Where the prefill stands. */
export type PrefillStatus = "idle" | "reading" | "done" | "failed" | "unreadable";

/** The prefill in the draft. */
export interface DraftPrefill {
  /** Where it stands. */
  status: PrefillStatus;
  /** The data it was read from; null when nothing was read. */
  basis: string | null;
  /** The files being read or read, in order. */
  fileIds: readonly string[];
  /** Each file's summary once it has answered. */
  summaries: ReadonlyMap<string, PrefillFileSummary>;
  /** The jobs still running, to cancel. */
  jobIds: readonly number[];
  /** The share read over every file, 0–100. */
  progress: number;
  /** The plan applied (or refused); null before it is read. */
  plan: PrefillPlan | null;
  /** The preview record's pre-annotations after the position check. */
  checked: CheckedPrefill | null;
  /** Grows each time a prefill finishes, so previews start over (design D8). */
  version: number;
}

/** No prefill. */
export const IDLE_PREFILL: DraftPrefill = {
  status: "idle",
  basis: null,
  fileIds: [],
  summaries: new Map(),
  jobIds: [],
  progress: 0,
  plan: null,
  checked: null,
  version: 0,
};
