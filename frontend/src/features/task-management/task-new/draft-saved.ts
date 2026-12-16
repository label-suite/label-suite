/**
 * What New Task saves for a reload (design D3): the content without its
 * `File`s, the open preview or the sending state, and the entries it is
 * stored in. Pure; `draft-persistence.ts` does the storing.
 */
import type { CreateAttempt } from "./create/create-attempt-store";
import type { DraftFile, TaskNewDraft } from "./draft-transitions";
import type {
  GuidelineFileKind,
  GuidelineGroup,
  GuidelinesState,
} from "./guidelines/task-new-guidelines-store";
import type { StartupState } from "./startup/task-new-startup-store";

/** The three kinds of file saved apart. */
export type FileGroup = "dataset" | "annotator" | "reviewer";

export const FILE_GROUPS: readonly FileGroup[] = ["dataset", "annotator", "reviewer"];

/** Everything the page holds, as the stores give it. */
export interface TaskNewSnapshot {
  /** Steps one and two. */
  draft: TaskNewDraft;
  /** Step three. */
  startup: StartupState;
  /** Step four. */
  guidelines: GuidelinesState;
  /** The create attempt. */
  attempt: CreateAttempt;
}

/** One saved attachment row, its `File` kept apart. */
export interface SavedGuidelineFile {
  /** The row's id. */
  id: string;
  /** Its kind. */
  kind: GuidelineFileKind;
  /** Its name. */
  name: string;
}

/** One saved guideline group. */
export interface SavedGuidelineGroup {
  /** The text as typed. */
  text: string;
  /** The rows, in order. */
  files: SavedGuidelineFile[];
}

/** The saved content: everything but the `File`s, the open preview and the sending state. */
export interface SavedDraft {
  /** Steps one and two; each file row without its `File`. */
  draft: Omit<TaskNewDraft, "files" | "preview"> & {
    /** Always null: a reload closes the preview. */
    preview: null;
    /** The file rows. */
    files: Omit<DraftFile, "file">[];
  };
  /** Step three. */
  startup: StartupState;
  /** Step four without its `File`s. */
  guidelines: {
    /** For annotators. */
    annotator: SavedGuidelineGroup;
    /** For reviewers. */
    reviewer: SavedGuidelineGroup;
    /** Force display. */
    forceDisplay: boolean;
  };
  /** The creation's key and expected account; a reload is always idle. */
  attempt: Pick<CreateAttempt, "key" | "expectedAccountId">;
}

/** One stored entry: a tab's content, or one group of its files. */
export type SavedEntry =
  | {
      /** The content entry. */
      type: "draft";
      /** The browser tab it belongs to. */
      tabId: string;
      /** The account that saved it. */
      ownerAccountId: string;
      /** When it was saved, in epoch milliseconds. */
      savedAt: number;
      /** The content. */
      draft: SavedDraft;
      /** How many files each group had. */
      fileCounts: Record<FileGroup, number>;
      /** Groups the browser refused to store. */
      unsaved: Record<FileGroup, boolean>;
    }
  | {
      /** One group's files. */
      type: "files";
      /** The browser tab it belongs to. */
      tabId: string;
      /** The account that saved it. */
      ownerAccountId: string;
      /** Which group. */
      group: FileGroup;
      /** The files, in order. */
      files: File[];
    };

function rowWithoutFile(row: DraftFile): Omit<DraftFile, "file"> {
  const { id, name, size, status, progress, candidates, summaries } = row;
  return { id, name, size, status, progress, candidates, summaries };
}

function savedGroup(group: GuidelineGroup): SavedGuidelineGroup {
  return {
    text: group.text,
    files: group.files.map(({ id, kind, file }) => ({ id, kind, name: file.name })),
  };
}

/** The saved content of `snapshot`: no `File`, no open preview, no sending state. */
export function toSavedDraft(snapshot: TaskNewSnapshot): SavedDraft {
  const { draft, startup, guidelines, attempt } = snapshot;
  return {
    draft: { ...draft, preview: null, files: draft.files.map(rowWithoutFile) },
    startup,
    guidelines: {
      annotator: savedGroup(guidelines.annotator),
      reviewer: savedGroup(guidelines.reviewer),
      forceDisplay: guidelines.forceDisplay,
    },
    attempt: { key: attempt.key, expectedAccountId: attempt.expectedAccountId },
  };
}

export function filesOf(snapshot: TaskNewSnapshot): Record<FileGroup, File[]> {
  const { draft, guidelines } = snapshot;
  return {
    dataset: draft.files.map((row) => row.file),
    annotator: guidelines.annotator.files.map((row) => row.file),
    reviewer: guidelines.reviewer.files.map((row) => row.file),
  };
}

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null;
}

/** The tab and owner of a stored entry; null for anything this file did not write. */
export function ownerOf(value: unknown): { tabId: string; ownerAccountId: string } | null {
  if (!isRecord(value)) return null;
  const { tabId, ownerAccountId } = value;
  return typeof tabId === "string" && typeof ownerAccountId === "string"
    ? { tabId, ownerAccountId }
    : null;
}

export function isFileList(value: unknown): value is File[] {
  return Array.isArray(value) && value.every((entry) => entry instanceof File);
}

export function sameFiles(a: readonly File[] | undefined, b: readonly File[]): boolean {
  return a !== undefined && a.length === b.length && a.every((file, i) => file === b[i]);
}

export function fileKey(tabId: string, group: FileGroup): string {
  return `${tabId}/${group}`;
}
