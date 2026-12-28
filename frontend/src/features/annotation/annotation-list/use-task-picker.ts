/**
 * The tasks a person can pick (annotation-list-shell ui-design §挑任務, §資料來源):
 * `listAnnotationTasks` for the address's page, read again each time the
 * picker is shown, and folded into what the picker draws. An answer with no
 * rows past a first page sends the person back to the first page (S208).
 */
import { keepPreviousData, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import {
  getListAnnotationTasksQueryKey,
  listAnnotationTasks,
  useListAnnotationTasks,
} from "@/api/generated/label-suite";
import type { AnnotationTaskOptionData } from "@/api/generated/label-suite.schemas";
import { toApiRange } from "@/lib/use-page-params";

import { guardedRead } from "../guarded-read";
import type { AnnotationListParams } from "./use-annotation-list-params";

/** What the picker draws. */
export type TaskPickerArea =
  | { kind: "loading" }
  | { kind: "error"; retry: () => void; retrying: boolean }
  | { kind: "empty" }
  | {
      kind: "cards";
      /** This page's cards. */
      items: AnnotationTaskOptionData[];
      /** Every card across all pages. */
      total: number;
      /** How many pages they fill; at least 1. */
      totalPages: number;
      /** A newer read is on the way; the cards are the previous answer. */
      busy: boolean;
    };

/**
 * Reads the pickable tasks when `enabled`.
 *
 * @param params The address and its page controls.
 * @param enabled True while the picker is what the address asks for.
 */
export function useTaskPicker(params: AnnotationListParams, enabled: boolean): TaskPickerArea {
  const client = useQueryClient();
  const { i18n } = useTranslation("annotationList");
  const range = toApiRange(params.page.params);
  const query = useListAnnotationTasks(range, {
    query: {
      queryKey: [...getListAnnotationTasksQueryKey(range), { language: i18n.language }],
      queryFn: ({ signal }) =>
        guardedRead(client, signal, (guarded) => listAnnotationTasks(range, undefined, guarded)),
      enabled: enabled && params.ready,
      placeholderData: keepPreviousData,
      // Read again whenever the picker is shown (a role may have been added meanwhile).
      staleTime: 0,
      refetchOnMount: "always",
    },
  });
  const answer = query.data?.data;
  const { setPage } = params.page;
  const overflow =
    answer !== undefined &&
    !query.isPlaceholderData &&
    !query.isFetching &&
    answer.items.length === 0 &&
    answer.total > 0;

  useEffect(() => {
    if (overflow) setPage(1);
  }, [overflow, setPage]);

  if (query.isError) {
    return {
      kind: "error",
      retry: () => {
        void query.refetch();
      },
      retrying: query.isFetching,
    };
  }
  if (answer === undefined || overflow) return { kind: "loading" };
  if (answer.total === 0) return { kind: "empty" };
  return {
    kind: "cards",
    items: answer.items,
    total: answer.total,
    totalPages: Math.max(1, answer.totalPages),
    busy: query.isPlaceholderData || query.isFetching,
  };
}
