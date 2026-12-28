/**
 * Editing a dataset's files, roles and classification (task-new-basics design
 * D2, D4; dataset-classify design D8): the same for New Task and for a draft
 * task's basics, each of which keeps the content in its own store and hands
 * this class a way to read and replace it. It owns the Worker reader and the
 * summaries asked for; it never holds a record.
 */
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import {
  startSplitCheck,
  uncheckedSplits,
  type ClassificationState,
} from "../dataset-classification/classification-state";
import {
  columnsBlock,
  fileColumns,
  recordsBlock,
  toggleDialogue,
  withPreviewPage,
  withSplitCheck,
} from "./dataset-changes";
import type { FileSummary } from "./dataset/analyze-dataset";
import { blockWithLimit, overFileLimits, type DatasetBlock } from "./dataset/dataset-limits";
import {
  createDatasetReader,
  precheckDatasetFile,
  type DatasetJob,
  type DatasetReader,
  type DatasetReaderEvents,
  type DatasetWorkerFactory,
  type TrackedJob,
} from "./dataset/dataset-worker-client";
import { sourceKey, type SourcePath } from "./dataset/record-source";
import {
  acceptFile,
  assignRole,
  chooseSource,
  releaseProtectedTitle,
  removeFile,
  type BlockedNote,
  type DatasetDraft,
  type DraftFile,
} from "./dataset-draft";
import { missingSummaries, pendingKey, readsFile, type SummaryJob } from "./draft-jobs";
import { setDialogueMapping, type DialogueMapping } from "./field-preview/dialogue-detect";
import type { FieldRole } from "./field-role";

/** Where the content lives and what goes with it. */
export interface DatasetHost<D extends DatasetDraft> {
  /** The current content; null once it is gone, when nothing changes any more. */
  get: () => D | null;
  /** Replaces the content. */
  set: (next: D) => void;
  /** The options the guesses and limits come from; null before they are read. */
  options: () => TaskCreationOptionsData | null;
  /** Creates a Worker; the browser one unless a test passes a stand-in. */
  createWorker?: DatasetWorkerFactory;
  /** Brings what the page derives itself up to date after a change. */
  sync?: (before: D, after: D) => D;
  /** Takes the answers of the label settings' prefill. */
  prefill?: {
    /** The share read of one file. */
    progress: (fileId: string, percent: number) => void;
    /** A file's answer. */
    answer: NonNullable<DatasetReaderEvents["prefill"]>;
  };
}

let nextId = 0;

function newId(prefix: string): string {
  nextId += 1;
  return `${prefix}-${String(nextId)}`;
}

/** The dataset file `fileName` kept out, as a line below the list. */
function blockedNote(fileName: string, block: DatasetBlock): BlockedNote {
  return { id: newId("note"), fileName, ...block };
}

/** The actions on one page's dataset. */
export class DatasetEditing<D extends DatasetDraft> {
  /** Reads the files; a page's own jobs (the prefill) go through it too. */
  readonly reader: DatasetReader;
  readonly #host: DatasetHost<D>;
  /** Summaries asked of a Worker and not yet answered, by `pendingKey`. */
  readonly #pending = new Set<string>();

  constructor(host: DatasetHost<D>) {
    this.#host = host;
    this.reader = createDatasetReader({
      createWorker: host.createWorker,
      maxBytes: () => this.#maxFileBytes(),
      readLimits: () => ({
        maxColumns: host.options()?.limits.datasetMaxColumns ?? Number.POSITIVE_INFINITY,
        maxRecordBytes: host.options()?.limits.datasetRecordMaxBytes ?? Number.POSITIVE_INFINITY,
      }),
      appendContext: () => {
        const draft = host.get();
        const columns = draft?.dataset.profile?.columns;
        return draft === null || draft.sourcePath === null || columns === undefined
          ? null
          : { sourcePath: draft.sourcePath, columns };
      },
      events: this.#events(),
    });
  }

  /**
   * Applies a change, then asks for any summary the chosen source still lacks.
   * The jobs are queued only after the change is published, since a Worker may
   * answer at once and change the content again.
   */
  update(change: (current: D) => D): void {
    const before = this.#host.get();
    if (before === null) return;
    const changed = change(before);
    const synced = this.#host.sync?.(before, changed) ?? changed;
    const { draft: next, jobs } = missingSummaries(synced, this.#pending);
    if (next === before) return;
    this.#host.set(next);
    for (const job of jobs) this.#askSummary(job);
  }

  /** Terminates every Worker and forgets what was asked. */
  stop(): void {
    this.reader.cancelAll();
    this.#pending.clear();
  }

  /** Queues the chosen files; the previous selection's blocked notes go away. */
  addFiles(files: readonly File[]): void {
    this.update((current) => ({ ...current, blockedNotes: [] }));
    for (const file of files) this.#addFile(file);
  }

  /** Removes a file, cancelling it if it is still being read. */
  removeFile(fileId: string): void {
    this.reader.cancel(fileId);
    this.#forgetPending(fileId);
    this.update((current) => removeFile(current, fileId, this.#host.options()));
  }

  /** Chooses a record source; a source seen before gets its roles back. */
  setSource(path: SourcePath): void {
    this.update((current) =>
      current.sourcePath !== null && sourceKey(current.sourcePath) === sourceKey(path)
        ? current
        : chooseSource(current, path, this.#host.options()),
    );
  }

  /** Sets a column's role in the current source. */
  setRole(column: string, role: FieldRole): void {
    this.update((current) => assignRole(current, column, role, this.#host.options()));
  }

  /** Chooses the list title field (null for auto); the fall-back notice goes away. */
  selectTitle(field: string | null): void {
    this.update((current) => ({ ...current, listTitle: { field, stale: false } }));
  }

  /** The platform takes the chosen column no more: back to auto, with the fall-back notice. */
  revertTitle(): void {
    this.update((current) => ({ ...current, listTitle: { field: null, stale: true } }));
  }

  /** Ticks or unticks the dialogue proposal. */
  setDialogueEnabled(enabled: boolean): void {
    this.update((current) => toggleDialogue(current, enabled, this.#host.options()));
  }

  /** Changes one dialogue mapping by hand. */
  setDialogueField(part: keyof DialogueMapping, value: string | null): void {
    this.update((current) => ({
      ...current,
      dialogue: setDialogueMapping(current.dialogue, part, value),
    }));
  }

  /**
   * Applies a change to the classification. A list title whose column became
   * protected goes back to auto (spec 03-02 §清單標題 第 11 條), and a column
   * chosen as the data split is checked in the background.
   */
  classify(change: (state: ClassificationState) => ClassificationState): void {
    this.update((current) => {
      const classification = change(current.classification);
      return classification === current.classification
        ? current
        : releaseProtectedTitle({ ...current, classification });
    });
    this.checkSplits();
  }

  /** Reads every data split column nobody has checked yet, one job per column (S239). */
  checkSplits(): void {
    const draft = this.#host.get();
    if (draft === null || draft.sourcePath === null) return;
    const { sourcePath } = draft;
    for (const target of uncheckedSplits(draft.classification, fileColumns(draft))) {
      const file = draft.files.find((entry) => entry.id === target.fileId);
      if (file === undefined) continue;
      const job = { kind: "splitCheck", sourcePath, column: target.column } as const;
      const queued = this.reader.enqueue(file.id, file.file, job);
      if (!("jobId" in queued)) continue;
      this.update((current) => ({
        ...current,
        classification: startSplitCheck(current.classification, target, queued.jobId),
      }));
    }
  }

  /**
   * Opens the single-file preview: a fresh Worker reads the file and sends the
   * first page of the first record under the current source, else the file's
   * own (the fallback of spec 「預覽單一檔案的第一筆紀錄」). The page holds no
   * record of its own to show. With `column`, only that column of the current
   * source's first record is shown (「看內容」).
   */
  openPreview(fileId: string, column: string | null = null): void {
    this.#stopPreviewJob();
    const jobId = this.#askPreviewPage(fileId, column, 0);
    this.update((current) => ({
      ...current,
      preview: { fileId, column, pages: [], count: null, jobId },
    }));
  }

  /** Asks for the open preview's next page, unless one is on its way or none is left. */
  loadMorePreview(): void {
    const open = this.#host.get()?.preview ?? null;
    if (open === null || open.jobId !== null || open.count === null) return;
    if (open.pages.length >= open.count) return;
    const jobId = this.#askPreviewPage(open.fileId, open.column, open.pages.length);
    this.update((current) =>
      current.preview === null ? current : { ...current, preview: { ...current.preview, jobId } },
    );
  }

  /** Closes the single-file preview and stops the page it was waiting for. */
  closePreview(): void {
    this.#stopPreviewJob();
    this.update((current) => ({ ...current, preview: null }));
  }

  #maxFileBytes(): number {
    return this.#host.options()?.limits.datasetFileMaxBytes ?? Number.POSITIVE_INFINITY;
  }

  #stopPreviewJob(): void {
    const open = this.#host.get()?.preview;
    if (open?.jobId != null) this.reader.cancelJob(open.jobId);
  }

  #askPreviewPage(fileId: string, column: string | null, page: number): number | null {
    const draft = this.#host.get();
    const file = draft?.files.find((entry) => entry.id === fileId);
    if (draft === null || file === undefined) return null;
    const queued = this.reader.enqueue(fileId, file.file, {
      kind: "preview",
      sourcePath: draft.sourcePath,
      page,
      ...(column === null ? {} : { column }),
    });
    return "jobId" in queued ? queued.jobId : null;
  }

  #askSummary(job: SummaryJob): void {
    this.#pending.add(pendingKey(job.fileId, job.sourcePath));
    this.reader.enqueue(job.fileId, job.file, { kind: "summarize", sourcePath: job.sourcePath });
  }

  /** The job's pending mark, cleared once it has answered. */
  #settle(fileId: string, job: DatasetJob): void {
    if (job.kind === "summarize") this.#pending.delete(pendingKey(fileId, job.sourcePath));
  }

  #forgetPending(fileId: string): void {
    for (const key of this.#pending) {
      if (key.startsWith(`${fileId}|`)) this.#pending.delete(key);
    }
  }

  #updateFile(fileId: string, change: Partial<DraftFile>): void {
    this.update((current) => ({
      ...current,
      files: current.files.map((file) => (file.id === fileId ? { ...file, ...change } : file)),
    }));
  }

  /** Queues one chosen file; one that is refused before it is read is only named. */
  #addFile(file: File): void {
    const draft = this.#host.get();
    if (draft === null) return;
    const { name, size } = file;
    const limits = this.#host.options()?.limits ?? null;
    const reason = precheckDatasetFile(file, this.#maxFileBytes());
    const others = [...(draft.imported?.files ?? []), ...draft.files];
    const block = reason === null ? overFileLimits(file, others, limits) : { reason };
    if (block !== null) {
      this.update((current) => ({
        ...current,
        blockedNotes: [...current.blockedNotes, blockedNote(name, block)],
      }));
      return;
    }
    const id = newId("file");
    const row = { id, file, name, size, status: "queued" as const, progress: 0 };
    this.update((current) => ({
      ...current,
      files: [...current.files, { ...row, candidates: null, summaries: new Map() }],
    }));
    // Beside imported files a new one is read under their record source only.
    const path = draft.imported?.path;
    this.reader.enqueue(
      id,
      file,
      path === undefined ? undefined : { kind: "summarize", sourcePath: path },
    );
  }

  /** Takes a file out after a Worker looked at it, and says why. */
  #blockFile(fileId: string, block: DatasetBlock): void {
    this.#forgetPending(fileId);
    this.update((current) => {
      const file = current.files.find((entry) => entry.id === fileId);
      if (file === undefined) return current;
      // A file not read yet leaves no trace; a read one starts the roles over.
      const removed =
        file.candidates === null
          ? { ...current, files: current.files.filter((entry) => entry.id !== fileId) }
          : removeFile(current, fileId, this.#host.options());
      return { ...removed, blockedNotes: [...removed.blockedNotes, blockedNote(file.name, block)] };
    });
  }

  #accept(fileId: string, summary: FileSummary, job: TrackedJob): void {
    this.#settle(fileId, job);
    const draft = this.#host.get();
    const block =
      draft === null
        ? null
        : (columnsBlock(draft, fileId, summary) ??
          recordsBlock(draft, fileId, summary, this.#host.options()));
    if (block !== null) {
      this.#blockFile(fileId, block);
      return;
    }
    this.update((current) =>
      acceptFile(current, fileId, summary, job.kind === "read", this.#host.options()),
    );
  }

  #events(): DatasetReaderEvents {
    const { prefill } = this.#host;
    return {
      progress: (fileId, progress, job) => {
        if (job.kind === "prefill") prefill?.progress(fileId, progress);
        else if (readsFile(job)) this.#updateFile(fileId, { status: "reading", progress });
      },
      analyzing: (fileId, job) => {
        if (readsFile(job)) this.#updateFile(fileId, { status: "analyzing", progress: 100 });
      },
      accepted: (fileId, summary, job) => {
        this.#accept(fileId, summary, job);
      },
      blocked: (fileId, reason, job, n) => {
        this.#settle(fileId, job);
        const limits = this.#host.options()?.limits ?? null;
        this.#blockFile(fileId, blockWithLimit(reason, limits, n));
      },
      prefill: prefill?.answer,
      splitCheck: (fileId, result, job) => {
        this.update((current) => withSplitCheck(current, fileId, result, job));
      },
      preview: (fileId, page, job) => {
        this.update((current) => withPreviewPage(current, fileId, page, job));
      },
    };
  }
}
