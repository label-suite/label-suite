import { useMemo } from "react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import {
  classificationFile,
  type ClassificationFile,
} from "../../dataset-classification/classification-files";
import {
  checkClassification,
  type ClassificationCheck,
} from "../../dataset-classification/classification-problems";
import { sourceKey } from "../dataset/record-source";
import { currentRoles, type TaskNewDraft } from "../draft-transitions";
import type { FieldRoles } from "../field-role";

/** What the classification step and its gate read of the draft. */
export interface DraftClassification {
  /** The files with records under the chosen source, in order. */
  files: readonly ClassificationFile[];
  /** The columns' roles under that source. */
  roles: FieldRoles;
  /** What is still missing; the screen and 「下一步」 read the same result (design D9). */
  check: ClassificationCheck;
}

/** The draft's files to classify; memoized, since a keystroke in a review changes the draft. */
export function useDraftClassification(
  draft: TaskNewDraft,
  options: TaskCreationOptionsData,
): DraftClassification {
  const { classification: state } = draft;
  const key = draft.sourcePath === null ? null : sourceKey(draft.sourcePath);
  const { roles } = currentRoles(draft);
  const basisMaxLength = options.limits.reviewBasisMaxLength;

  const files = useMemo(
    () =>
      draft.files.flatMap((file) => {
        const summary = key === null ? null : file.summaries.get(key);
        return summary == null || summary.count === 0
          ? []
          : [classificationFile(file.id, file.name, summary)];
      }),
    [draft.files, key],
  );
  const check = useMemo(
    () => checkClassification({ files, state, roles, basisMaxLength }),
    [files, state, roles, basisMaxLength],
  );
  return { files, roles, check };
}
