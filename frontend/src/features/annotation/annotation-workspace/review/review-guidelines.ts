/**
 * The instructions of a reviewer's workspace (annotation-review-unit ui-design
 * §右欄; api-contract §getReviewGuidelineFile): both groups, read at his own
 * address. He never has to confirm them.
 */
import {
  getGetReviewGuidelineFileQueryKey,
  getReviewGuidelineFile,
} from "@/api/generated/label-suite";

import type { WorkspaceScope } from "../annotation-workspace-cache";
import type { GuidelineFile } from "../guideline-files-context";
import type { GuidelineSource, OpenGuidelines } from "../workspace-model";

const ROLE = "reviewer";

/** A file's group; every one of a reviewer's has it. */
function groupOf({ group = ROLE }: GuidelineFile) {
  return group;
}

/** Where a reviewer reads the files of both groups. */
const REVIEWER_SOURCE: GuidelineSource = {
  placeOf: (file) => `${groupOf(file)}/${String(file.index)}`,
  pathOf: (taskId, file) =>
    getGetReviewGuidelineFileQueryKey(taskId, ROLE, groupOf(file), String(file.index))[0],
  read: ({ taskId, runType }, file, guidelineId, options, signal) =>
    getReviewGuidelineFile(
      taskId,
      ROLE,
      groupOf(file),
      String(file.index),
      { runType, guidelineId },
      options,
      signal,
    ),
};

/**
 * What the files need to be opened over the workspace.
 *
 * @param scope The task, the role and the stage.
 * @param guidelineId The version the run was published with.
 * @param asks What a file that cannot be read may ask for.
 */
export function reviewerGuidelines(
  scope: WorkspaceScope,
  guidelineId: string | null,
  asks: Pick<OpenGuidelines, "recheck" | "deny">,
): OpenGuidelines {
  return {
    scope,
    guidelineId,
    text: "",
    files: [],
    isConfirmationRequired: false,
    source: REVIEWER_SOURCE,
    ...asks,
  };
}
