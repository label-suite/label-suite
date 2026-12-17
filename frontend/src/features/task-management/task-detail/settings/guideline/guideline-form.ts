/**
 * The guideline section's stored values, draft and checks (task-members-settings
 * design D4, D14; ui-design §元件樹 GuidelineEditor; spec task-settings
 * 「標記說明的編輯」). A draft keeps each group's text, the stored attachments
 * still kept (by index) and the files added this time; the files stay in
 * memory only. Pure functions: the section and the save hook call them.
 */
import { readApiConfig } from "@/api/config";
import { getGetTaskGuidelineAttachmentQueryKey } from "@/api/generated/label-suite";
import type {
  TaskGuidelineAttachmentData,
  TaskGuidelineFields,
  TaskGuidelineGroupData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";
import { buildRequestUrl } from "@/api/mutator";

import { extensionOf, guidelineTextTooLong } from "../../../task-new/guidelines/attachment-rules";
import type {
  GuidelineFile,
  GuidelineFileKind,
  GuidelineGroupKey,
} from "../../../task-new/guidelines/task-new-guidelines-store";

/** The two groups, in screen order. */
export const GUIDELINE_GROUPS: readonly GuidelineGroupKey[] = ["annotator", "reviewer"];

/** One group as edited. */
export interface GuidelineGroupValues {
  /** The text as typed. */
  text: string;
  /** The stored attachments still kept, by their index, in order. */
  kept: readonly number[];
  /** The files added in this edit, in the order added. */
  added: readonly GuidelineFile[];
}

/** The guideline section's editable values. */
export interface GuidelineValues {
  /** For annotators. */
  annotator: GuidelineGroupValues;
  /** For reviewers. */
  reviewer: GuidelineGroupValues;
  /** Show the guideline before annotating starts. */
  forceGuideline: boolean;
}

/** The stored values an edit starts from. */
export function guidelineValuesOf(detail: TaskSettingsDetailData): GuidelineValues {
  const group = (key: GuidelineGroupKey): GuidelineGroupValues => ({
    text: detail.guideline[key].text,
    kept: detail.guideline[key].attachments.map((attachment) => attachment.index),
    added: [],
  });
  return {
    annotator: group("annotator"),
    reviewer: group("reviewer"),
    forceGuideline: detail.guideline.forceGuideline,
  };
}

/** The stored attachments of `key` that `values` still keeps, in their kept order. */
export function keptAttachments(
  detail: TaskSettingsDetailData,
  key: GuidelineGroupKey,
  values: GuidelineGroupValues,
): TaskGuidelineAttachmentData[] {
  const stored = new Map(detail.guideline[key].attachments.map((item) => [item.index, item]));
  return values.kept.flatMap((index) => {
    const found = stored.get(index);
    return found === undefined ? [] : [found];
  });
}

/** The kind tag of a file named `name`, as task creation shows it. */
export function attachmentKind(name: string): GuidelineFileKind {
  const extension = extensionOf(name);
  if (extension === "pdf") return "pdf";
  return extension === "md" || extension === "markdown" ? "markdown" : "image";
}

/** How many attachments a group holds now, kept and added. */
export function attachmentCount(values: GuidelineGroupValues): number {
  return values.kept.length + values.added.length;
}

/** True when the text, the attachments or the switch differ from what was stored. */
export function guidelineChanged(base: GuidelineValues, draft: GuidelineValues): boolean {
  if (base.forceGuideline !== draft.forceGuideline) return true;
  return GUIDELINE_GROUPS.some((key) => {
    const before = base[key];
    const after = draft[key];
    return (
      before.text !== after.text ||
      after.added.length > 0 ||
      before.kept.length !== after.kept.length ||
      before.kept.some((index, at) => after.kept[at] !== index)
    );
  });
}

/** The first group whose text is over `max`, or null when both fit. */
export function firstTooLong(draft: GuidelineValues, max: number): GuidelineGroupKey | null {
  return GUIDELINE_GROUPS.find((key) => guidelineTextTooLong(draft[key].text, max)) ?? null;
}

/** The save's `payload` part. */
export function guidelinePayload(draft: GuidelineValues, revision: string): TaskGuidelineFields {
  return {
    revision,
    annotatorGuidelineText: draft.annotator.text,
    reviewerGuidelineText: draft.reviewer.text,
    keptAnnotatorAttachments: [...draft.annotator.kept],
    keptReviewerAttachments: [...draft.reviewer.kept],
    forceGuideline: draft.forceGuideline,
  };
}

/** The two text fields' ids, so a failed check can put focus on one. */
export const GUIDELINE_TEXT_IDS: Readonly<Record<GuidelineGroupKey, string>> = {
  annotator: "guideline-annotator-text",
  reviewer: "guideline-reviewer-text",
};

/** The force-display switch's id; the locked reason's id derives from it. */
export const FORCE_GUIDELINE_ID = "guideline-force-display";

/** How many characters of the text the summary shows. */
export const SUMMARY_LENGTH = 80;

/** The status word of a group: text and files, text, files, or none. */
export function guidelineState(group: TaskGuidelineGroupData): "both" | "text" | "files" | "none" {
  const text = group.text.trim() !== "";
  const files = group.attachments.length > 0;
  if (text && files) return "both";
  if (text) return "text";
  return files ? "files" : "none";
}

/**
 * The first {@link SUMMARY_LENGTH} characters of `text`, counted in code
 * points, with 「…」 when cut; null for an empty text.
 */
export function guidelineSummary(text: string, ellipsis: string): string | null {
  const characters = Array.from(text.trim());
  if (characters.length === 0) return null;
  if (characters.length <= SUMMARY_LENGTH) return characters.join("");
  return `${characters.slice(0, SUMMARY_LENGTH).join("")}${ellipsis}`;
}

/**
 * The download address of one attachment (api-contract
 * §getTaskGuidelineAttachment): the file streams straight to a new tab, so it
 * is a link, not a JSON read through the generated hook (design D4).
 */
export function attachmentHref(
  taskId: string,
  versionNo: number,
  group: GuidelineGroupKey,
  index: number,
): string {
  const [path] = getGetTaskGuidelineAttachmentQueryKey(
    encodeURIComponent(taskId),
    String(versionNo),
    group,
    String(index),
  );
  return buildRequestUrl(readApiConfig().baseUrl, path);
}
