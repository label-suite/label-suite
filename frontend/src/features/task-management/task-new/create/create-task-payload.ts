/**
 * The create request built from the New Task draft (design D5; api-contract
 * §TaskCreateFields). The payload holds only names, roles, classifications,
 * the declared record count, the choices and the settings: no value of any
 * record is read here (Hard Rule 6). The records go out in the source files
 * themselves, as chosen, and only when 「建立任務」 is pressed.
 */
import type {
  CreateTaskBody,
  TaskCreateDataset,
  TaskCreateDatasetFileFields,
  TaskCreateFields,
  TaskThreadFields,
} from "@/api/generated/label-suite.schemas";

import {
  COLUMN_KINDS,
  fileClassification,
  type ColumnKind,
  type FileClassification,
} from "../../dataset-classification/classification-state";
import { sourceKey } from "../dataset/record-source";
import { configDraftOf } from "../draft-settings";
import { currentRoles, type DatasetDraft } from "../dataset-draft";
import type { TaskNewDraft } from "../draft-transitions";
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
  /** What is declared of the dataset's files, from {@link datasetParts}. */
  dataset: TaskCreateDataset;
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

/** The dataset's parts of the request. */
export interface DatasetParts {
  /** One declaration per file. */
  dataset: TaskCreateDataset;
  /** The source files, in the same order. */
  files: File[];
  /** The supporting documents, numbered by `evidenceIndex`. */
  evidence: File[];
}

/** A file's four lists; null while a column has no kind. */
function classificationOf(
  columns: readonly string[],
  { kinds }: FileClassification,
): TaskCreateDatasetFileFields["classification"] | null {
  if (columns.some((column) => !kinds.has(column))) return null;
  const of = (kind: ColumnKind) => columns.filter((column) => kinds.get(column) === kind);
  const [open, answer, split, other] = COLUMN_KINDS.map(of);
  if (!open || !answer || !split || !other) return null;
  return { public: open, answer, split, other };
}

/**
 * The files with their classification and review; null while something is
 * missing, which 「下一步」 of the classification does not let through. The
 * columns are listed in the field preview table's order: the platform keeps the
 * order of the first file's public ones (design D16).
 */
export function datasetParts(draft: DatasetDraft): DatasetParts | null {
  if (draft.sourcePath === null || draft.files.length === 0) return null;
  const key = sourceKey(draft.sourcePath);
  const order = draft.dataset.profile?.columns ?? [];
  const parts: DatasetParts = { dataset: { files: [] }, files: [], evidence: [] };
  for (const { id, file, summaries } of draft.files) {
    const filled = fileClassification(draft.classification, id);
    const own = summaries.get(key)?.columns ?? [];
    // Beside imported files the table leaves out columns the new file has.
    const listed = order.filter((column) => own.includes(column));
    const classification = classificationOf(
      [...listed, ...own.filter((column) => !order.includes(column))],
      filled,
    );
    const { outcome, basis, evidence } = filled.review;
    if (classification === null || outcome === null) return null;
    const evidenceIndex = evidence === null ? null : parts.evidence.length;
    if (evidence !== null) parts.evidence.push(evidence.file);
    parts.files.push(file);
    parts.dataset.files.push({
      classification,
      review: { outcome, basis: basis.trim(), evidenceIndex },
    });
  }
  return parts;
}

/** The confirmed dialogue mapping; null for none. */
export function threadFieldsOf(draft: DatasetDraft): TaskThreadFields | null {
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

/** Every listed column with its role, `unused` included. */
export function fieldRolesOf(draft: DatasetDraft): TaskCreateFields["fieldRoles"] {
  const { roles } = currentRoles(draft);
  const columns = draft.dataset.profile?.columns ?? [];
  return Object.fromEntries(columns.map((column) => [column, roleOf(roles, column)]));
}

/** The `payload` part: the steps as `TaskCreateFields`. */
export function buildTaskCreateFields(
  source: TaskCreateSource,
  catalog: TaskConfigCatalog,
): TaskCreateFields {
  const { draft, dataset, startup, guidelines } = source;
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
    dataset,
    datasetRecordCount: draft.dataset.profile?.total ?? 0,
    samplingValue: Number(startup.samplingRaw),
    isolationEnabled: startup.isolationEnabled,
    annotatorGuidelineText: guidelines.annotatorText,
    reviewerGuidelineText: guidelines.reviewerText,
    forceGuideline: guidelines.forceDisplay,
  };
}

/** The multipart body: the payload as JSON, the dataset's files and every attachment in order. */
export function buildTaskCreateForm(
  fields: TaskCreateFields,
  attachments: CreateAttachments,
  { files, evidence }: Pick<DatasetParts, "files" | "evidence">,
): CreateTaskBody {
  return {
    payload: JSON.stringify(fields),
    datasetFiles: files,
    reviewEvidence: evidence,
    annotatorAttachments: [...attachments.annotator],
    reviewerAttachments: [...attachments.reviewer],
  };
}
