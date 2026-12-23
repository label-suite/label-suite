/**
 * The revision notes as typed and their checks (ui-design §發布的步驟 「修訂紀錄的
 * 檢查」; api-contract §createTaskPublication). Pure. Ticking 「本輪未變更指引」
 * swaps the second field; both texts are kept, and only the one on screen is
 * checked and sent.
 */
import type { TaskRevisionNotes } from "@/api/generated/label-suite.schemas";

import type { NoteError, NoteField, NoteProblem } from "./publication-errors";

/** The most characters (code points) one field may hold. */
const MAX_LENGTH = 10_000;

/** What the dialog holds while it is open. */
export interface RevisionDraft {
  /** Each field's text, the hidden one's included. */
  texts: Record<NoteField, string>;
  /** Whether 「本輪未變更指引」 is ticked. */
  unchanged: boolean;
}

/** An empty dialog. */
export const EMPTY_REVISION: RevisionDraft = {
  texts: { priorRoundFindings: "", guidelineChangeSummary: "", noChangeReason: "" },
  unchanged: false,
};

/** The two fields on screen, in order. */
export function shownFields(unchanged: boolean): [NoteField, NoteField] {
  return ["priorRoundFindings", unchanged ? "noChangeReason" : "guidelineChangeSummary"];
}

/** How many characters a text has, counted in code points as the backend does. */
export function noteLength(text: string): number {
  return Array.from(text).length;
}

function problemOf(text: string): NoteProblem | null {
  if (text.trim() === "") return "required";
  if (text.includes("\u0000")) return "invalidCharacters";
  return noteLength(text) > MAX_LENGTH ? "tooLong" : null;
}

/** Everything wrong with the fields on screen, in their order. */
export function checkRevision({ texts, unchanged }: RevisionDraft): NoteError[] {
  return shownFields(unchanged).flatMap((field) => {
    const problem = problemOf(texts[field]);
    return problem === null ? [] : [{ field, problem }];
  });
}

/** The notes to send: the field not on screen goes as null. */
export function revisionPayload({ texts, unchanged }: RevisionDraft): TaskRevisionNotes {
  return {
    priorRoundFindings: texts.priorRoundFindings,
    guidelineChangeSummary: unchanged ? null : texts.guidelineChangeSummary,
    noChangeReason: unchanged ? texts.noChangeReason : null,
  };
}
