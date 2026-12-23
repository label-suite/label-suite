import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";

import { Button } from "@/components/ui/button";
import {
  consumeFresh,
  getWorkspaceTabsSnapshot,
  removeTab,
  reportBlocked,
  reportTaskName,
  useActiveTabFresh,
} from "@/features/app-shell";

import { FixtureBlocked } from "./fixture-blocked";
import {
  ITEM_COUNT,
  ITEM_LIST_HREF,
  ITEM_TASK_ID,
  UNREADABLE_ITEM,
  itemHref,
  itemNumber,
} from "./fixture-items";
import { FixtureRows } from "./fixture-rows";
import { FixtureSection } from "./fixture-section";
import { useFixtureTask, type FixtureRead } from "./fixture-store";
import { FixtureUnsaved } from "./fixture-unsaved";
import { useFixtureDocumentTitle } from "./use-fixture-document-title";

/** The read as this page takes it: a task that is seen, or none, never "no permission". */
function seenTask(data: FixtureRead | undefined, sample: string | null) {
  return data?.kind === "visible" && sample !== UNREADABLE_ITEM ? data : null;
}

/**
 * The tab side of the page: its task name, the blocked mark, and what a final
 * result means for a tab just opened. It goes back to the list and takes its
 * tab away when it cannot be entered; a tab already open stays where it is.
 *
 * @param seen The task on screen, or null when it cannot be read.
 * @param settled The read has finished; an earlier answer being checked again has not.
 * @returns Whether the tab was just opened and has no final result yet.
 */
function useItemTabMarks(seen: ReturnType<typeof seenTask>, settled: boolean): boolean {
  const navigate = useNavigate();
  const fresh = useActiveTabFresh();
  const leaving = settled && seen === null && fresh;

  useEffect(() => {
    if (!leaving) return;
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null) removeTab(activeId);
    void navigate(ITEM_LIST_HREF, { replace: true });
  }, [leaving, navigate]);

  useEffect(() => {
    if (seen === null) return;
    reportBlocked(false);
    reportTaskName(seen.nameUnavailable ? "unavailable" : { name: seen.task.name });
  }, [seen]);

  useEffect(() => {
    if (!fresh || !settled || seen === null) return;
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null) consumeFresh(activeId);
  }, [fresh, settled, seen]);

  return fresh;
}

/** Props of {@link ItemContent}. */
interface ItemContentProps {
  /** The heading: the task's name, or its id when the name is unavailable. */
  heading: string;
  /** The `sample_id` in the URL. */
  sample: string | null;
}

/** One item: what it shows follows the URL, what the user did stays while it changes. */
function ItemContent({ heading, sample }: ItemContentProps) {
  const { t } = useTranslation("devTabFixtures");
  const navigate = useNavigate();
  const [search] = useSearchParams();
  useFixtureDocumentTitle(heading);
  const current = itemNumber(sample);
  const at = (next: string) => {
    const query = new URLSearchParams(search);
    query.set("sample_id", next);
    return `?${query.toString()}`;
  };
  const go = (next: string) => {
    void navigate(at(next), { replace: true });
  };
  const step = (by: number) => {
    const next = current + by;
    if (next >= 1 && next <= ITEM_COUNT) go(String(next));
  };

  return (
    <div className="flex flex-col gap-(--space-lg) p-(--space-lg) md:p-(--space-2xl)">
      <h1 className="text-(length:--text-h1) font-bold">{heading}</h1>
      <p role="status" data-testid="fixture-item">
        {t("items.current", { n: String(current) })}
      </p>
      <div className="flex flex-wrap items-center gap-(--space-md)">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            step(-1);
          }}
        >
          {t("items.previous")}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            step(1);
          }}
        >
          {t("items.next")}
        </Button>
        <Link to={at(String(Math.min(ITEM_COUNT, current + 1)))}>{t("items.nextPushed")}</Link>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            go(UNREADABLE_ITEM);
          }}
        >
          {t("items.unreadable")}
        </Button>
        <Link to={itemHref(1, "T-1002")}>{t("items.otherTask")}</Link>
        <Link to={itemHref(1, ITEM_TASK_ID, "reviewer")}>{t("items.review")}</Link>
      </div>
      <FixtureSection />
      <FixtureUnsaved contentKey={String(current)} />
      <FixtureRows />
    </div>
  );
}

/**
 * The item workspace fixture (workspace-tab-content design D7): the task and
 * the mode are in the query and decide the tab; the item is its content.
 * Changing the item keeps the page, so the focus, the section and what was
 * typed stay. When it cannot be read, a tab just opened goes back to the list
 * and any other one says the task was not found.
 */
export function FixtureItemWorkspace() {
  const { t } = useTranslation("devTabFixtures");
  const [search] = useSearchParams();
  const taskId = search.get("task_id") ?? "";
  const sample = search.get("sample_id");
  const { data, isFetching } = useFixtureTask(taskId);
  const seen = seenTask(data, sample);
  const fresh = useItemTabMarks(seen, data !== undefined && !isFetching);

  if (seen !== null) {
    const heading = seen.nameUnavailable ? taskId : seen.task.name;
    return <ItemContent heading={heading} sample={sample} />;
  }
  if (data === undefined || fresh) {
    return (
      <p role="status" className="p-(--space-lg)">
        {t("view.loading")}
      </p>
    );
  }
  return <FixtureBlocked kind="notFound" taskId={taskId} />;
}
