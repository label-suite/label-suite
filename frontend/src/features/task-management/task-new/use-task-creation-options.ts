/**
 * Reads the New Task creation options (task-new-basics design D10; ui-design
 * §資料來源). The read decides whether the page may be used at all, so it is
 * never taken from an earlier visit: it is read again on every mount
 * (`refetchOnMount: "always"`, `staleTime: 0`). The key carries the interface
 * language; while a new language is read the previous names stay (S60).
 *
 * - `loading`: nothing to show yet (first arrival).
 * - `denied`: the read was refused for a lost permission (`403 PERMISSION_DENIED`). A `401`
 *   is not one: the HTTP boundary has asked for the session by then, so it is a failure.
 * - `error`: any other failure with nothing kept to show.
 * - `ready`: options to show, possibly from the last read while this one fails.
 */
import { keepPreviousData } from "@tanstack/react-query";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { classifyRejection } from "@/api/api-error";
import {
  getGetTaskCreationOptionsQueryKey,
  useGetTaskCreationOptions,
} from "@/api/generated/label-suite";
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

/** What the page draws from the read. */
export type CreationOptionsStatus = "loading" | "error" | "denied" | "ready";

/** The read's state. */
export interface TaskCreationOptionsState {
  /** What the page draws. */
  status: CreationOptionsStatus;
  /** The options to show; null before the first answer. */
  options: TaskCreationOptionsData | null;
  /** This mount's read has answered, with options or a failure. */
  settled: boolean;
  /** Reads again after a failure. */
  retry: () => void;
  /** A retry is under way. */
  retrying: boolean;
}

/** Reads the creation options for the current interface language. */
export function useTaskCreationOptions(): TaskCreationOptionsState {
  const { i18n } = useTranslation("taskNew");
  const language = i18n.language;
  const queryKey = useMemo(
    () => [...getGetTaskCreationOptionsQueryKey(), { language }],
    [language],
  );
  const query = useGetTaskCreationOptions({
    query: {
      queryKey,
      staleTime: 0,
      refetchOnMount: "always",
      placeholderData: keepPreviousData,
    },
  });
  const options = query.data?.data ?? null;
  const { error, refetch } = query;

  let status: CreationOptionsStatus = "loading";
  if (classifyRejection(error) === "denied") status = "denied";
  else if (options !== null) status = "ready";
  else if (error !== null) status = "error";

  return {
    status,
    options,
    settled: !query.isFetching && (query.isFetchedAfterMount || error !== null),
    retry: () => {
      void refetch();
    },
    retrying: query.isFetching && error !== null,
  };
}
