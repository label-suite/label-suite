/**
 * The workspace's address (annotation-workspace-open ui-design §網址參數): what
 * it names, and the one way to put another item in it. The role and the stage
 * are written in full once; everything else in the query stays as it came.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";

import {
  readSample,
  readTaskAddress,
  replaceSample,
  replaceUnit,
  tidyWorkspaceSearch,
  type TaskAddress,
} from "@/lib/annotation-address";

/** What the address says. */
export interface WorkspaceAddress {
  /** The task, the role and the stage; null when it names no task. */
  task: TaskAddress | null;
  /** The item; null when it names none. */
  sample: string | null;
  /** Puts another item in the address, by replacing. */
  replace: (datasetItemId: string) => void;
  /** Puts another review unit in the address, by replacing: the item and its annotator together. */
  replaceUnit: (datasetItemId: string, annotatorId: string) => void;
}

/** Reads the workspace's address and keeps it tidy. */
export function useWorkspaceAddress(): WorkspaceAddress {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  // The address as it will be: several moves in a row each start from the last one.
  const latest = useRef(search);
  useEffect(() => {
    latest.current = search;
  }, [search]);

  const write = useCallback(
    (next: URLSearchParams) => {
      latest.current = next;
      void navigate({ search: `?${next.toString()}` }, { replace: true, preventScrollReset: true });
    },
    [navigate],
  );

  const task = useMemo(() => readTaskAddress(search), [search]);
  const sample = readSample(search);
  useEffect(() => {
    if (task === null || sample === null) return;
    const tidy = tidyWorkspaceSearch(latest.current);
    if (tidy.toString() !== latest.current.toString()) write(tidy);
  }, [task, sample, write]);

  const replace = useCallback(
    (datasetItemId: string) => {
      write(replaceSample(latest.current, datasetItemId));
    },
    [write],
  );
  const replaceBoth = useCallback(
    (datasetItemId: string, annotatorId: string) => {
      write(replaceUnit(latest.current, datasetItemId, annotatorId));
    },
    [write],
  );
  return { task, sample, replace, replaceUnit: replaceBoth };
}
