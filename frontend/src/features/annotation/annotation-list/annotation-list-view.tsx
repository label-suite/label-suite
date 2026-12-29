import { useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useLocation } from "react-router";

import { BlockedIdentifier, BlockedScreen } from "@/components/blocked-screen";
import { Card } from "@/components/ui/card";
import {
  ANNOTATOR_STATUSES,
  REVIEW_STATES,
  type AnnotatorStatus,
  type ReviewState,
} from "@/lib/annotation-address";
import { dropListFocus, useRequestListFocus } from "@/lib/list-focus";
import { DASHBOARD_HREF } from "@/lib/route-paths";

import type { NotifyWorkspace } from "../annotation-workspace/workspace-notice";
import { NoActionableReview } from "../no-actionable-review";
import { OwnAnnotationFirst } from "../own-annotation-first";
import { AnnotationListCard } from "./annotation-list-card";
import { AnnotationListHeader, type TrailEnd } from "./annotation-list-header";
import { AnnotationLoadError } from "./annotation-load-error";
import { AnnotationToolbar } from "./annotation-toolbar";
import { useCompletionStatusWord } from "./completion-status-word";
import { useFocusDestinations } from "./focus-destination";
import { LIST_FOCUS_KEY } from "./list-focus-key";
import { ListStatus } from "./list-status";
import { RETRY_TITLE_TARGET, TABLE_TARGET } from "./pagination-focus";
import { useReviewStateWords } from "./review/review-state-word";
import { TaskInfoCard, TaskInfoCardSkeleton } from "./task-info-card";
import { TaskPicker } from "./task-picker";
import type { AnnotationListModel, AnnotationListScreen } from "./use-annotation-list";
import type { AnnotationListParams } from "./use-annotation-list-params";

/** Props of {@link AnnotationListView}. */
export interface AnnotationListViewProps {
  /** What the annotation list hook decided. */
  model: AnnotationListModel;
  /** Shows a notice; the page hands it in, for a feature may not import the shell. */
  notify: NotifyWorkspace;
}

/**
 * A request belongs to one action and one address: it ends when the page turns into a final screen
 * (not found, denied, no task chosen); a retry that fails again is served by the new error itself.
 */
function useEndFocusRequests(screen: AnnotationListScreen): void {
  const final =
    screen.kind === "notFound" || screen.kind === "denied" || screen.kind === "notSelected";
  useEffect(() => {
    if (final) dropListFocus(LIST_FOCUS_KEY);
  }, [final]);
}

/** Clears the conditions and hands the focus to the table: both buttons that do it are gone after. */
function useClearWithFocus(clear: () => void): () => void {
  const request = useRequestListFocus(LIST_FOCUS_KEY);
  const where = useFocusDestinations();
  return () => {
    request(TABLE_TARGET, { to: where.cleared() });
    clear();
  };
}

/** Props of {@link FilterRow}. */
interface FilterRowProps {
  /** The address, the search box and the ways to change them. */
  params: AnnotationListParams;
  /** Clears the conditions. */
  onClear: () => void;
}

/** The filter row: the acting role's three states and the search. */
function FilterRow({ params, onClear }: FilterRowProps) {
  const { t } = useTranslation("annotationList");
  const completion = useCompletionStatusWord();
  const review = useReviewStateWords();
  const isReviewer = params.address.role === "reviewer";
  const own = isReviewer ? "review.toolbar" : "toolbar";
  // Only the names of the review states: the notes behind them are the pill's.
  const statuses = isReviewer
    ? REVIEW_STATES.map((value) => ({ value, label: review(value).name }))
    : ANNOTATOR_STATUSES.map((value) => ({ value, label: completion(value) }));
  return (
    <AnnotationToolbar<AnnotatorStatus | ReviewState>
      statuses={statuses}
      allStatuses={t(`${own}.allStatuses`)}
      statusLabel={t(`${own}.statusFilter`)}
      searchLabel={t(`${own}.search`)}
      status={params.status}
      text={params.text}
      composition={params.composition}
      showClear={params.showClear}
      onStatusChange={params.setStatus}
      onTextChange={params.setText}
      onClear={onClear}
    />
  );
}

/** A notice over a list that has rows (reviewer-list-rows ui-design §元件樹): it does not replace them. */
function NoticeOverRows({ screen }: { screen: AnnotationListScreen }) {
  if (screen.kind !== "task" || screen.area.kind !== "rows") return null;
  if (!screen.noActionable && !screen.isOwnFirst) return null;
  return (
    <Card className="py-0 shadow-none">
      {screen.noActionable ? <NoActionableReview /> : <OwnAnnotationFirst />}
    </Card>
  );
}

/** Props of {@link ListControls}. */
interface ListControlsProps extends FilterRowProps {
  /** What the page draws. */
  screen: AnnotationListScreen;
}

/** What stands over the list: a notice when there are rows, the filter row, and what is read out. */
function ListControls({ params, screen, onClear }: ListControlsProps) {
  const area = screen.kind === "task" ? screen.area : null;
  // A notice that replaces the empty words is read instead of them.
  const isReplaced =
    screen.kind === "task" &&
    screen.area.kind === "empty" &&
    (screen.noActionable || screen.isOwnFirst);
  return (
    <>
      <NoticeOverRows screen={screen} />
      <FilterRow params={params} onClear={onClear} />
      <ListStatus area={isReplaced ? null : area} view={params.address.view} />
    </>
  );
}

/** The screens the filter row stands on: a task is open, whatever the reads say. */
const FILTERED_SCREENS: readonly AnnotationListScreen["kind"][] = ["loading", "failed", "task"];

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
  const { t: tCommon } = useTranslation("common");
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
      title={tCommon("annotation.notFound.title")}
      description={
        <Trans
          t={tCommon}
          i18nKey="annotation.notFound.description"
          components={{ identifier: <BlockedIdentifier value={screen.taskId} /> }}
        />
      }
      backTo={DASHBOARD_HREF}
      backLabel={tCommon("annotation.notFound.back")}
    />
  );
}

/** 「尚未選擇任務」: the address names no task. */
function NotSelected({ focus }: { focus: boolean }) {
  const { t } = useTranslation("annotationList");
  return (
    <BlockedScreen
      kind="notFound"
      headingLevel={2}
      focusOnMount={focus}
      title={t("notSelected.title")}
      description={t("notSelected.description")}
      backTo={DASHBOARD_HREF}
      backLabel={t("notSelected.back")}
    />
  );
}

/**
 * The words of a notice, for screen readers: one region that is always there,
 * its text set once the page is, so a page that opens with a notice reads it
 * too. Each press of 「快速審核」 writes the address again, so the text is set
 * again and read again.
 */
function NoticeStatus({ words }: { words: string | null }) {
  const { key } = useLocation();
  const [told, setTold] = useState<string | null>(null);
  useEffect(() => {
    setTold(key);
  }, [key]);

  return (
    <div role="status" className="sr-only">
      {words === null || told === null ? null : <span key={told}>{words}</span>}
    </div>
  );
}

/** What the region says of the notice in the address; null without one. */
function useNoticeWords(screen: AnnotationListModel["screen"]): string | null {
  const { t } = useTranslation("common");
  if (screen.kind !== "task") return null;
  if (screen.noActionable) return t("noActionableReview.announcement");
  return screen.isOwnFirst ? t("annotation.ownAnnotationFirst") : null;
}

/**
 * The annotation list under its header (annotation-list-shell ui-design
 * §各畫面): the picker for the entry mark, 「尚未選擇任務」 for an address that
 * names nothing, and for one that names a task: the information card, the
 * filter row and the list, or why there are none (loading, failure, not found, denied). The
 * address alone decides which, never anything remembered.
 */
export function AnnotationListView({ model, notify }: AnnotationListViewProps) {
  const { t: tCommon } = useTranslation("common");
  const { params, screen } = model;
  const { address } = params;
  const guide = screen.kind === "picker" ? "picker" : address.role;
  const noticeWords = useNoticeWords(screen);
  const end = trailEnd(screen, (runType) => tCommon(`runStage.${runType}`));

  // An open page that turns into not found or denied moves focus to the heading; one opened on it does not.
  const before = useRef<string | null>(null);
  const focusRefusal = before.current === "task" || before.current === "failed";
  useEffect(() => {
    before.current = screen.kind;
  });
  useEndFocusRequests(screen);
  const clear = useClearWithFocus(params.clearFilters);
  const filters = FILTERED_SCREENS.includes(screen.kind);

  return (
    <>
      <AnnotationListHeader guide={guide} role={address.role} end={end} />
      {screen.kind === "picker" ? <TaskPicker params={params} /> : null}
      {screen.kind === "notSelected" ? <NotSelected focus={focusRefusal} /> : null}
      {screen.kind === "notFound" || screen.kind === "denied" ? (
        <Refusal screen={screen} focus={focusRefusal} />
      ) : null}
      {screen.kind === "loading" ? <TaskInfoCardSkeleton /> : null}
      {screen.kind === "task" ? (
        <TaskInfoCard
          task={screen.task}
          address={screen.address}
          review={screen.review}
          notify={notify}
        />
      ) : null}
      {filters ? <ListControls params={params} screen={screen} onClear={clear} /> : null}
      {screen.kind === "loading" ? (
        <AnnotationListCard
          area={{ kind: "skeleton" }}
          address={screen.address}
          limit={params.page.params.limit}
          noActionable={false}
          onPageChange={params.page.setPage}
          onLimitChange={params.page.setLimit}
          keyword={params.keyword}
          onClearFilters={clear}
        />
      ) : null}
      {screen.kind === "failed" ? (
        <AnnotationLoadError
          onRetry={screen.retry}
          retrying={screen.retrying}
          focusTarget={RETRY_TITLE_TARGET}
        />
      ) : null}
      {screen.kind === "task" ? (
        <>
          <NoticeStatus words={noticeWords} />
          <AnnotationListCard
            area={screen.area}
            address={screen.address}
            outputTypes={screen.task.outputTypes}
            limit={params.page.params.limit}
            noActionable={screen.noActionable}
            isOwnFirst={screen.isOwnFirst}
            onPageChange={params.page.setPage}
            onLimitChange={params.page.setLimit}
            keyword={params.keyword}
            onClearFilters={clear}
          />
        </>
      ) : null}
    </>
  );
}
