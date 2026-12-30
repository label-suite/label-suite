/**
 * The address of a project leader's workspace (final-exceptions ui-design
 * §頁面與路由): what it names, and the one way to put another exception in it.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";

import {
  readExceptionAddress,
  replaceException,
  tidyWorkspaceSearch,
  type ExceptionAddress,
} from "@/lib/annotation-address";

/**
 * Reads the address and keeps it tidy.
 *
 * @returns What it names, null without a task, and what puts another exception
 *   in it by replacing: going back a page leads out of the workspace.
 */
export function useExceptionAddress(): {
  task: ExceptionAddress | null;
  replace: (exceptionId: string) => void;
} {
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
  const task = useMemo(() => readExceptionAddress(search), [search]);
  useEffect(() => {
    if (task === null) return;
    const tidy = tidyWorkspaceSearch(latest.current);
    if (tidy.toString() !== latest.current.toString()) write(tidy);
  }, [task, write]);
  const replace = useCallback(
    (exceptionId: string) => {
      write(replaceException(latest.current, exceptionId));
    },
    [write],
  );
  return { task, replace };
}
