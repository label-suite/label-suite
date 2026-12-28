/**
 * What the page asks of a dataset Worker, one request per job (task-new-basics
 * design D2); what it sends back is in worker-messages.ts.
 */
import type { ReadLimits } from "./analyze-dataset";
import type { PrefillLimits } from "./prefill-scan";
import type { AppendContext, SourcePath } from "./record-source";

/** What the page sends a Worker. */
export type DatasetWorkerRequest =
  | {
      /** Read the file, check it and summarize one source. */
      kind: "summarize";
      /** The job's id; every message back carries it. */
      requestId: number;
      file: File;
      append: AppendContext | null;
      sourcePath: SourcePath | null;
      /** The limits on what the file holds. */
      limits: ReadLimits;
    }
  | {
      /** Read the file and send one page of the single-file preview's record. */
      kind: "preview";
      /** The job's id; every message back carries it. */
      requestId: number;
      file: File;
      sourcePath: SourcePath | null;
      /** The page, from 0. */
      page: number;
      /** Only this column's value of the current source's first record; the whole record without it. */
      column?: string;
    }
  | {
      /** Read the file again and check the column chosen as the data split. */
      kind: "splitCheck";
      /** The job's id; every message back carries it. */
      requestId: number;
      file: File;
      /** The current record source. */
      sourcePath: SourcePath;
      /** The column to check. */
      column: string;
    }
  | {
      /** Read the file again and summarize its output columns for the prefill. */
      kind: "prefill";
      /** The job's id; every message back carries it. */
      requestId: number;
      file: File;
      /** The current record source. */
      sourcePath: SourcePath;
      /** The output columns' names; nothing else is read. */
      outputColumns: string[];
      /** The bounds of the summary. */
      limits: PrefillLimits;
    };
