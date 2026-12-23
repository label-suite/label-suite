/**
 * The single-file preview's actions of the New Task store (task-new-basics
 * design D2): a fresh Worker reads the file and sends the preview record a
 * page at a time. Kept apart from `task-new-draft-store.ts`, which re-exports
 * them, to keep that file within its size limit; they change the same draft
 * through the store's internals.
 */
import { getTaskNewDraft, taskNewStoreInternals as store } from "./task-new-draft-store";

/** Asks a Worker for page `page` of the open preview's record. */
function askPreviewPage(fileId: string, column: string | null, page: number): number | null {
  const draft = getTaskNewDraft();
  const file = draft.files.find((entry) => entry.id === fileId);
  if (file === undefined) return null;
  const queued = store.reader().enqueue(fileId, file.file, {
    kind: "preview",
    sourcePath: draft.sourcePath,
    page,
    ...(column === null ? {} : { column }),
  });
  return "jobId" in queued ? queued.jobId : null;
}

/**
 * Opens the single-file preview: a fresh Worker reads the file and sends the
 * first page of the first record under the current source, else the file's
 * own (the fallback of spec 「預覽單一檔案的第一筆紀錄」). The page holds no
 * record of its own to show. With `column`, only that column of the current
 * source's first record is shown (「看內容」).
 */
export function openDatasetPreview(fileId: string, column: string | null = null): void {
  const open = getTaskNewDraft().preview;
  if (open?.jobId != null) store.reader().cancelJob(open.jobId);
  const jobId = askPreviewPage(fileId, column, 0);
  store.update((current) => ({
    ...current,
    preview: { fileId, column, pages: [], count: null, jobId },
  }));
}

/** Asks for the open preview's next page, unless one is on its way or none is left. */
export function loadMoreDatasetPreview(): void {
  const open = getTaskNewDraft().preview;
  if (open === null || open.jobId !== null || open.count === null) return;
  if (open.pages.length >= open.count) return;
  const jobId = askPreviewPage(open.fileId, open.column, open.pages.length);
  store.update((current) =>
    current.preview === null ? current : { ...current, preview: { ...current.preview, jobId } },
  );
}

/** Closes the single-file preview and stops the page it was waiting for. */
export function closeDatasetPreview(): void {
  const open = getTaskNewDraft().preview;
  if (open?.jobId != null) store.reader().cancelJob(open.jobId);
  store.update((current) => ({ ...current, preview: null }));
}
