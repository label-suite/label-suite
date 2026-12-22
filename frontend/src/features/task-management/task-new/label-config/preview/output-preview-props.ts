/** What every output type's preview component receives (design D2). */
import type { PrefillValue } from "../../dataset/prefill-scan";
import type { RejectedAnnotation } from "../prefill/check-prefill-positions";
import type { PreviewRecord } from "../preview-text";
import type { DataProblem } from "../step-two-conditions";
import type { ChosenOutputType } from "../step-two-state";

/** What the dataset prefill gives one output type's preview (ui-design §從資料集帶入). */
export interface TypePrefill {
  /** The preview record's value, positions checked; null when nothing was prefilled. */
  value: PrefillValue | null;
  /** The pre-annotations the position check rejected (S162). */
  rejected: readonly RejectedAnnotation[];
  /** The data problems blocking this type's prefill (S157–S159). */
  problems: readonly DataProblem[];
  /** The Output column the prefill matched to this type (Q11); null when none. */
  column: string | null;
}

/** No prefill: the defaults, nothing rejected, no problem, no column. */
export const NO_PREFILL: TypePrefill = { value: null, rejected: [], problems: [], column: null };

/** The prefill a preview starts from: without its value while 「無法判定」 is ticked (S124). */
export function prefillWhile(
  prefill: TypePrefill | undefined,
  bypassed: boolean,
): TypePrefill | undefined {
  return bypassed && prefill !== undefined ? { ...prefill, value: null } : prefill;
}

/** Props of an output type's preview. */
export interface OutputPreviewProps {
  /** The output type previewed, with its declaration and settings. */
  type: ChosenOutputType;
  /** Every chosen output type, for the rules that look at the others (Q18). */
  chosen: readonly ChosenOutputType[];
  /** The dataset's first record; null before any dataset. */
  record: PreviewRecord | null;
  /** The chosen input type's field count; more than one draws one text per input column. */
  inputFieldCount: number;
  /** The item-name card's names as typed, for the texts' small titles. */
  itemNames: readonly string[];
  /** The interface language, for word snapping. */
  locale: string;
  /**
   * The 「無法判定」 tick is on. Only a preview that disables its own answer
   * part reads it (`SELF_BYPASS`); every other one is made inert around it.
   */
  bypassed?: boolean;
  /**
   * What the dataset prefill gives this type; read once, when the preview
   * starts, so a restart (unticking 「無法判定」, a new prefill) applies it again.
   */
  prefill?: TypePrefill;
  /**
   * Words the entity-source notice in the page's own terms; absent, New
   * Task's 「回到第一步」 sentence.
   */
  entityNotice?: (name: string, source: string) => string;
}
