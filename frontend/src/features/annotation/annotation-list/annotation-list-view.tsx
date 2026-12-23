import { useEffect, useRef } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useLocation } from "react-router";

import { BlockedIdentifier, BlockedScreen } from "@/components/blocked-screen";
import { dropListFocus, peekListFocus, requestListFocus } from "@/lib/list-focus";
import { DASHBOARD_HREF } from "@/lib/route-paths";

import { AnnotationListCard } from "./annotation-list-card";
import { AnnotationListHeader, type TrailEnd } from "./annotation-list-header";
import { AnnotationLoadError } from "./annotation-load-error";
import { LIST_FOCUS_KEY } from "./list-focus-key";
import { isSameMountTarget, RETRY_TITLE_TARGET } from "./pagination-focus";
import { TaskInfoCard, TaskInfoCardSkeleton } from "./task-info-card";
import { TaskPicker } from "./task-picker";
import type { AnnotationListModel, AnnotationListScreen } from "./use-annotation-list";

/** Props of {@link AnnotationListView}. */
export interface AnnotationListViewProps {
  /** What the annotation list hook decided. */
  model: AnnotationListModel;
}

/**
 * A request belongs to one action: it ends when the read fails again, when the page turns into
 * a final screen, and, for a target of this mount, when the page goes away.
 */
function useEndFocusRequests(screen: AnnotationListScreen): void {
  const failedFor = screen.kind === "failed" && !screen.retrying;
  const final =
    screen.kind === "notFound" || screen.kind === "denied" || screen.kind === "notSelected";
  useEffect(() => {
    if (failedFor || final) dropListFocus(LIST_FOCUS_KEY);
  }, [failedFor, final]);
  useEffect(
    () => () => {
      const pending = peekListFocus(LIST_FOCUS_KEY);
      if (pending !== null && isSameMountTarget(pending)) dropListFocus(LIST_FOCUS_KEY);
    },
    [],
  );
}

/** The breadcrumb's second level for a screen. */
function trailEnd(screen: AnnotationListScreen, stage: (runType: string) => string): TrailEnd {
  if (screen.kind === "loading") return { kind: "loading" };
  if (screen.kind === "task") {
    return { kind: "task", name: screen.task.taskName, stage: stage(screen.task.runType) };
  }
  return { kind: "none" };
}

/** The words for a screen that is not the task, in the one block under the header. */
function Refusal({
  screen,
  focus,
}: {
  screen: Extract<AnnotationListScreen, { kind: "notFound" | "denied" }>;
  focus: boolean;
}) {
  const { t } = useTranslation("annotationList");
  if (screen.kind === "denied") {
    return (
      <BlockedScreen
        kind="denied"
        headingLevel={2}
        focusOnMount={focus}
        title={t("denied.title")}
        description={t("denied.description")}
        backTo={DASHBOARD_HREF}
        backLabel={t("denied.back")}
      />
    );
  }
  return (
    <BlockedScreen
      kind="notFound"
      headingLevel={2}
      focusOnMount={focus}
      title={t("notFound.title")}
      description={
        <Trans
          t={t}
          i18nKey="notFound.description"
          components={{ identifier: <BlockedIdentifier value={screen.taskId} /> }}
        />
      }
      backTo={DASHBOARD_HREF}
      backLabel={t("notFound.back")}
    />
  );
}

/**
 * The words 「快速審核」 was pressed and nothing is left, for screen readers: one
 * region that is always there, its text set when the notice shows. Each press
 * writes the address again, so the text is set again and read again.
 */
function NoticeStatus({ shown }: { shown: boolean }) {
  const { t } = useTranslation("common");
  const location = useLocation();

  return (
    <div role="status" className="sr-only">
      {shown ? <span key={location.key}>{t("noActionableReview.announcement")}</span> : null}
    </div>
  );
}

/**
 * The annotation list under its header (annotation-list-shell ui-design
 * §各畫面): the picker for the entry mark, 「尚未選擇任務」 for an address that
 * names nothing, and for one that names a task: the information card and the
 * list, or why there are none (loading, failure, not found, denied). The
 * address alone decides which, never anything remembered.
 */
export function AnnotationListView({ model }: AnnotationListViewProps) {
  const { t } = useTranslation("annotationList");
  const { t: tCommon } = useTranslation("common");
  const { params, screen } = model;
  const { address } = params;
  const guide = screen.kind === "picker" ? "picker" : address.role;
  const end = trailEnd(screen, (runType) => tCommon(`runStage.${runType}`));

  // An open page that turns into not found or denied moves focus to the heading; one opened on it does not.
  const before = useRef<string | null>(null);
  const focusRefusal = before.current === "task" || before.current === "failed";
  useEffect(() => {
    before.current = screen.kind;
  });
  // A retry that works moves focus to the task's name; one that fails again leaves no request behind.
  const retry = screen.kind === "failed" ? screen.retry : undefined;
  const retryWithFocus = () => {
    requestListFocus(LIST_FOCUS_KEY, RETRY_TITLE_TARGET);
    retry?.();
  };
  useEndFocusRequests(screen);

  return (
    <>
      <AnnotationListHeader guide={guide} role={address.role} end={end} />
      {screen.kind === "picker" ? <TaskPicker params={params} /> : null}
      {screen.kind === "notSelected" ? (
        <BlockedScreen
          kind="notFound"
          headingLevel={2}
          focusOnMount={focusRefusal}
          title={t("notSelected.title")}
          description={t("notSelected.description")}
          backTo={DASHBOARD_HREF}
          backLabel={t("notSelected.back")}
        />
      ) : null}
      {screen.kind === "notFound" || screen.kind === "denied" ? (
        <Refusal screen={screen} focus={focusRefusal} />
      ) : null}
      {screen.kind === "loading" ? (
        <>
          <TaskInfoCardSkeleton />
          <AnnotationListCard
            area={{ kind: "skeleton" }}
            address={screen.address}
            limit={params.page.params.limit}
            noActionable={false}
            onPageChange={params.page.setPage}
            onLimitChange={params.page.setLimit}
            onClearFilters={params.page.setPage.bind(null, 1)}
          />
        </>
      ) : null}
      {screen.kind === "failed" ? (
        <AnnotationLoadError onRetry={retryWithFocus} retrying={screen.retrying} />
      ) : null}
      {screen.kind === "task" ? (
        <>
          <TaskInfoCard task={screen.task} address={screen.address} />
          <NoticeStatus shown={screen.noActionable} />
          <AnnotationListCard
            area={screen.area}
            address={screen.address}
            limit={params.page.params.limit}
            noActionable={screen.noActionable}
            onPageChange={params.page.setPage}
            onLimitChange={params.page.setLimit}
            onClearFilters={screen.clearFilters}
          />
        </>
      ) : null}
    </>
  );
}
