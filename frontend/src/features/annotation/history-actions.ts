/**
 * The name and the tone of each action of the annotation history (spec 04-01
 * §處理狀況 第 54–59 條; annotator-list-view ui-design §處理狀況). This is the
 * only copy: the list shows the last action with it, and whatever else shows
 * an action reads it too.
 */
import type { StatusPillTone } from "@/components/ui/status-pill";

/** How one action is shown. */
export interface HistoryActionLook {
  /** The key of its name in `common`; null when it has none and the value itself is shown. */
  labelKey: string | null;
  /** The tone of its pill. */
  tone: StatusPillTone;
}

const NAMES = "annotation.historyActions";

const LOOKS: ReadonlyMap<string, HistoryActionLook> = new Map([
  ["draft_saved", { labelKey: `${NAMES}.draft_saved`, tone: "warning" }],
  ["submitted", { labelKey: `${NAMES}.submitted`, tone: "cta" }],
  ["modified", { labelKey: `${NAMES}.modified`, tone: "info" }],
  ["accepted", { labelKey: `${NAMES}.accepted`, tone: "success" }],
  // The review decision's own word, not a second copy of it (第 59 條).
  ["bypassed", { labelKey: "annotation.reviewDecisions.bypassed", tone: "error" }],
  ["adjudicated", { labelKey: `${NAMES}.adjudicated`, tone: "primary" }],
  ["exception_resolved", { labelKey: `${NAMES}.exception_resolved`, tone: "official" }],
  ["excluded", { labelKey: `${NAMES}.excluded`, tone: "ink" }],
  // The two retired values that keep a name (第 56 條).
  ["saved", { labelKey: `${NAMES}.draft_saved`, tone: "neutral" }],
  ["rejected", { labelKey: `${NAMES}.rejected`, tone: "neutral" }],
]);

/** Any other value is shown as it is, without a guessed name (第 55 條). */
const UNKNOWN: HistoryActionLook = { labelKey: null, tone: "neutral" };

/** How the action `action` is shown. */
export function historyActionLook(action: string): HistoryActionLook {
  return LOOKS.get(action) ?? UNKNOWN;
}
