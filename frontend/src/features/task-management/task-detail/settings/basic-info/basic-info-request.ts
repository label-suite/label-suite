/**
 * The basics' requests built from the edit (dataset-classify api-contract
 * §updateTaskDataset, §createTaskDatasetImpact): the kept files by their source
 * order, the new ones with their classification and review. Like New Task's,
 * the payload holds names, roles and declarations, never a record's value.
 */
import type {
  TaskCreationOptionsData,
  TaskDatasetImpactDraft,
  TaskDatasetUpdateFields,
} from "@/api/generated/label-suite.schemas";

import type { DatasetErrorContext } from "../../../dataset-classification/dataset-error-text";
import { datasetParts, type DatasetParts } from "../../../task-new/create/create-task-payload";
import { sourceKey } from "../../../task-new/dataset/record-source";
import type { BasicInfoValues } from "../settings-edit-store";
import { filesChanged } from "./basic-dataset";
import { basicFields, datasetDraftOf } from "./basic-info-form";
import type { SentSave } from "./use-basic-info-requests";

/** Everything one save sends. */
export interface BasicsRequest {
  /** What is compared with the stored state when the result is lost. */
  sent: SentSave;
  /** The new files' declarations and content; null when the files are left alone. */
  parts: DatasetParts | null;
}

const NO_FILES: DatasetParts = { dataset: { files: [] }, files: [], evidence: [] };

/** The save of `values`; the local checks have passed, so every new file is complete. */
export function basicsRequest(values: BasicInfoValues, revision: string): BasicsRequest {
  const fields = basicFields(values);
  const { data } = values;
  if (!data.read || !filesChanged(data)) {
    return { sent: { revision, fields, sources: null }, parts: null };
  }
  const kept = (data.content?.sources ?? []).filter(({ ordinal }) => data.kept.includes(ordinal));
  return {
    sent: {
      revision,
      fields,
      sources: {
        versionNo: data.content?.versionNo ?? null,
        files: [
          ...kept.map(({ name, byteSize }) => ({ name, size: byteSize })),
          ...data.files.map(({ name, size }) => ({ name, size })),
        ],
      },
    },
    parts: datasetParts(datasetDraftOf(values)) ?? NO_FILES,
  };
}

/** The impact check of a save with files. */
export function datasetImpactBody(
  { data }: BasicInfoValues,
  { revision, fields }: SentSave,
): TaskDatasetImpactDraft {
  const key = sourceKey(data.sourcePath ?? []);
  return {
    revision,
    ...fields,
    rowSource: [...(data.sourcePath ?? [])],
    dataset: {
      keptSources: [...data.kept],
      newFileCount: data.files.length,
      newRecordCount: data.files.reduce(
        (sum, file) => sum + (file.summaries.get(key)?.count ?? 0),
        0,
      ),
      newByteSize: data.files.reduce((sum, file) => sum + file.size, 0),
    },
  };
}

/** The payload of a save with files. */
export function datasetUpdateFields(
  { data }: BasicInfoValues,
  { fields }: SentSave,
  parts: DatasetParts,
): TaskDatasetUpdateFields {
  return {
    ...fields,
    rowSource: [...(data.sourcePath ?? [])],
    dataset: { keptSources: [...data.kept], files: parts.dataset.files },
    acknowledgeResets: true,
  };
}

/** What the platform's positions in this save are turned back into names with. */
export function refusalContext(
  { data }: BasicInfoValues,
  { sent, parts }: BasicsRequest,
  options: TaskCreationOptionsData,
): DatasetErrorContext {
  const { fieldRoles, inputType, listTitle, threadFields } = sent.fields;
  const type = options.inputTypes.find(({ key }) => key === inputType);
  const { dataset, files, evidence } = parts ?? NO_FILES;
  return {
    place: "basics",
    limits: options.limits,
    inputs: type === undefined ? null : { name: type.name, count: type.inputFieldCount },
    sent: { fieldRoles, listTitle, threadFields, dataset },
    fileNames: files.map((file) => file.name),
    evidenceNames: evidence.map((file) => file.name),
    imported: (data.content?.sources ?? []).filter(({ ordinal }) => data.kept.includes(ordinal)),
  };
}
