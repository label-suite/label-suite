/**
 * The instructions of a reviewer's workspace, and of a project leader's
 * (annotation-review-unit ui-design §右欄; api-contract §getReviewGuidelineFile;
 * final-exceptions Q2): both groups, read at his own address. Neither ever has
 * to confirm them.
 */
import {
  getGetReviewGuidelineFileQueryKey,
  getReviewGuidelineFile,
} from "@/api/generated/label-suite";

import type { WorkspaceRole } from "@/lib/annotation-address";

import type { WorkspaceScope } from "../annotation-workspace-cache";
import type { GuidelineFile } from "../guideline-files-context";
import type { GuidelineSource, OpenGuidelines } from "../workspace-model";

/** Who reads the files of both groups. */
type Reader = Exclude<WorkspaceRole, "annotator">;

/** A file's group; every one of theirs has it. */
function groupOf({ group = "reviewer" }: GuidelineFile) {
  return group;
}

/** Where one of them reads the files of both groups. */
const sourceOf = (role: Reader): GuidelineSource => ({
  placeOf: (file) => `${groupOf(file)}/${String(file.index)}`,
  pathOf: (taskId, file) =>
    getGetReviewGuidelineFileQueryKey(taskId, role, groupOf(file), String(file.index))[0],
  read: ({ taskId, runType }, file, guidelineId, options, signal) =>
    getReviewGuidelineFile(
      taskId,
      role,
      groupOf(file),
      String(file.index),
      { runType, guidelineId },
      options,
      signal,
    ),
});
const SOURCES: Readonly<Record<Reader, GuidelineSource>> = {
  reviewer: sourceOf("reviewer"),
  project_leader: sourceOf("project_leader"),
};

/**
 * What the files need to be opened over the workspace.
 *
 * @param scope The task, the role and the stage; the role says at whose address they are read.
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
    source: SOURCES[scope.role === "project_leader" ? scope.role : "reviewer"],
    ...asks,
  };
}
