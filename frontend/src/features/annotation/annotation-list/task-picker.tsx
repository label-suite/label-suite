import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import { RefreshCw } from "lucide-react";

import { ListPagination } from "@/components/list-pagination";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { requestListFocus, useRestoreListFocus } from "@/lib/list-focus";
import { DEFAULT_PAGE_SIZE } from "@/lib/use-page-params";

import { LIST_FOCUS_KEY } from "./list-focus-key";
import { TaskPickerCard } from "./task-picker-card";
import { TaskPickerEmpty } from "./task-picker-empty";
import { useTaskPicker } from "./use-task-picker";
import type { AnnotationListParams } from "./use-annotation-list-params";
import { usePaginationWords } from "./use-pagination-words";

/** Props of {@link TaskPicker}. */
export interface TaskPickerProps {
  /** The address and its page controls. */
  params: AnnotationListParams;
}

/** Where focus returns after a page change: the page button just pressed, or the select. */
function findFocusTarget(target: string): HTMLElement | null {
  if (target === "limit") {
    return document.querySelector<HTMLElement>("[data-testid='list-task-picker'] select");
  }
  const page = target.startsWith("page:") ? target.slice("page:".length) : null;
  if (page === null) return null;
  const buttons = document.querySelectorAll<HTMLElement>(
    "[data-testid='list-task-picker'] nav button",
  );
  return Array.from(buttons).find((button) => button.textContent === page) ?? null;
}

/**
 * The tasks to pick, one card per task and role (annotation-list-shell
 * ui-design §挑任務): three skeleton cards with one 「載入中」 while reading, the
 * cards with a page bar past twenty, the empty panel, or the load error.
 */
export function TaskPicker({ params }: TaskPickerProps) {
  const { t } = useTranslation("annotationList");
  const area = useTaskPicker(params, true);
  const words = usePaginationWords();
  const find = useCallback((target: string) => findFocusTarget(target), []);
  useRestoreListFocus(LIST_FOCUS_KEY, find, area.kind === "cards");

  if (area.kind === "empty") return <TaskPickerEmpty />;
  if (area.kind === "error") {
    return (
      <Empty
        title={<span className="text-error">{t("picker.loadError.title")}</span>}
        description={t("picker.loadError.description")}
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={area.retrying}
            onClick={area.retry}
          >
            {area.retrying ? null : <RefreshCw aria-hidden="true" />}
            {t("picker.loadError.retry")}
          </Button>
        }
      />
    );
  }
  if (area.kind === "loading") {
    return (
      <div aria-busy="true" className="flex flex-col gap-(--space-sm)">
        <p role="status" className="sr-only">
          {t("loading")}
        </p>
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} animation="shimmer" className="h-24 w-full rounded-md" />
        ))}
      </div>
    );
  }

  return (
    <section
      aria-label={t("picker.label")}
      data-testid="list-task-picker"
      aria-busy={area.busy ? true : undefined}
      className="flex flex-col gap-(--space-sm)"
    >
      <ul className="m-0 flex list-none flex-col gap-(--space-sm) p-0">
        {area.items.map((option) => (
          <TaskPickerCard
            key={`${option.taskId}:${option.actingRole}:${option.runType}`}
            option={option}
          />
        ))}
      </ul>
      {area.total > DEFAULT_PAGE_SIZE ? (
        <ListPagination
          total={area.total}
          page={params.page.params.page}
          pageCount={area.totalPages}
          limit={params.page.params.limit}
          onPageChange={(page) => {
            requestListFocus(LIST_FOCUS_KEY, `page:${String(page)}`);
            params.page.setPage(page);
          }}
          onLimitChange={(limit) => {
            requestListFocus(LIST_FOCUS_KEY, "limit");
            params.page.setLimit(limit);
          }}
          {...words}
        />
      ) : null}
    </section>
  );
}
