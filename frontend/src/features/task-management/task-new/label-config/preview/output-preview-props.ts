/** What every output type's preview component receives (design D2). */
import type { PreviewRecord } from "../preview-text";
import type { ChosenOutputType } from "../step-two-state";

/** Props of an output type's preview. */
export interface OutputPreviewProps {
  /** The output type previewed, with its declaration and settings. */
  type: ChosenOutputType;
  /** Every chosen output type, for the rules that look at the others (Q18). */
  chosen: readonly ChosenOutputType[];
  /** The dataset's first record; null before any dataset. */
  record: PreviewRecord | null;
  /** The interface language, for word snapping. */
  locale: string;
  /**
   * The 「無法判定」 tick is on. Only a preview that disables its own answer
   * part reads it (`SELF_BYPASS`); every other one is made inert around it.
   */
  bypassed?: boolean;
}
