/**
 * The create request built from the New Task draft (design D5; api-contract
 * §TaskCreateFields). Only names, roles, the declared record count, the
 * choices and the settings go out: no value of any record is read here
 * (clarification Q1; Hard Rule 6), so the dataset's answers never leave the
 * browser.
 */
import type {
  CreateTaskBody,
  TaskCreateFields,
  TaskThreadFields,
} from "@/api/generated/label-suite.schemas";

import { configDraftOf } from "../draft-settings";
import { currentRoles, type TaskNewDraft } from "../draft-transitions";
import { roleOf } from "../field-role";
import { toConfigDocument } from "../label-config/config-document";
import type { TaskConfigCatalog } from "../label-config/validate-task-config";

/** The startup settings' part of the request. */
export interface CreateStartupPart {
  /** The sample count as typed; it has passed `checkSampling` before sending. */
  samplingRaw: string;
  /** Whether data isolation is on. */
  isolationEnabled: boolean;
}

/** The guidelines' text part of the request. */
export interface CreateGuidelinesPart {
  /** The annotators' guideline text. */
  annotatorText: string;
  /** The reviewers' guideline text. */
  reviewerText: string;
  /** Whether the guideline is shown before annotating starts. */
  forceDisplay: boolean;
}

/** What the request is built from. */
export interface TaskCreateSource {
  /** The first three steps. */
  draft: TaskNewDraft;
  /** The startup settings. */
  startup: CreateStartupPart;
  /** The guidelines, without its files. */
  guidelines: CreateGuidelinesPart;
}

/** Each group's attachments, in the order added. */
export interface CreateAttachments {
  /** The annotators' group. */
  annotator: readonly File[];
  /** The reviewers' group. */
  reviewer: readonly File[];
}

function threadFieldsOf(draft: TaskNewDraft): TaskThreadFields | null {
  const { column, declined, mapping } = draft.dialogue;
  if (column === null || declined || mapping.text === null) return null;
  return {
    column,
    text: mapping.text,
    speaker: mapping.speaker,
    turnId: mapping.turnId,
    replyTo: mapping.replyTo,
  };
}

function fieldRolesOf(draft: TaskNewDraft): TaskCreateFields["fieldRoles"] {
  const { roles } = currentRoles(draft);
  const columns = draft.dataset.profile?.columns ?? [];
  return Object.fromEntries(columns.map((column) => [column, roleOf(roles, column)]));
}

/** The `payload` part: the steps as `TaskCreateFields`. */
export function buildTaskCreateFields(
  source: TaskCreateSource,
  catalog: TaskConfigCatalog,
): TaskCreateFields {
  const { draft, startup, guidelines } = source;
  return {
    name: draft.taskName,
    categories: [...draft.categoryKeys],
    inputType: draft.inputTypeKey ?? "",
    outputTypes: [...draft.outputTypeKeys],
    config: { ...toConfigDocument(configDraftOf(draft), catalog) },
    fieldRoles: fieldRolesOf(draft),
    listTitle: draft.listTitle.field,
    threadFields: threadFieldsOf(draft),
    rowSource: [...(draft.sourcePath ?? [])],
    datasetRecordCount: draft.dataset.profile?.total ?? 0,
    samplingValue: Number(startup.samplingRaw),
    isolationEnabled: startup.isolationEnabled,
    annotatorGuidelineText: guidelines.annotatorText,
    reviewerGuidelineText: guidelines.reviewerText,
    forceGuideline: guidelines.forceDisplay,
  };
}

/** The multipart body: the payload as JSON and each group's attachments in order. */
export function buildTaskCreateForm(
  fields: TaskCreateFields,
  attachments: CreateAttachments,
): CreateTaskBody {
  return {
    payload: JSON.stringify(fields),
    annotatorAttachments: [...attachments.annotator],
    reviewerAttachments: [...attachments.reviewer],
  };
}
