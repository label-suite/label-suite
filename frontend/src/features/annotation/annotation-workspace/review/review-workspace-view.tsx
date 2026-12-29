import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import type { SheetSide } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import {
  CONTENT_PLACE,
  DRAWER_ROOM,
  GUIDE_PLACE,
  LIST_HALF,
  LIST_PLACE,
  NAVIGATION_PLACE,
  WORKSPACE_COLUMNS,
  WORKSPACE_COLUMNS_WITHOUT_GUIDE,
} from "../dimensions";
import { GuidelineColumn } from "../guideline-column";
import { GuidelineDrawer } from "../guideline-drawer";
import { GuidelineLayer } from "../guideline-layer";
import { countText } from "../numbers";
import { retrying } from "../retrying";
import { SampleNavigation } from "../sample-navigation";
import { useSampleShortcuts, type SampleShortcut } from "../use-sample-shortcuts";
import { useScrollRoom } from "../use-scroll-room";
import { useStickyTops } from "../use-sticky-tops";
import {
  useArrival,
  useWasOpen,
  useWorkspaceFocus,
  type AttentionScreen,
  type RetryTarget,
} from "../use-workspace-attention";
import { WorkspaceBreadcrumb } from "../workspace-breadcrumb";
import { WorkspaceLoadError } from "../workspace-load-error";
import type { NotifyWorkspace } from "../workspace-notice";
import { WorkspaceRefusal } from "../workspace-refusal";
import { ReviewActions } from "./review-actions";
import { focusBlocked } from "./review-focus";
import { DECISION_WORDS, type Decision } from "./review-decisions";
import type { OpenReviewWorkspace, ReviewScreen } from "./review-model";
import { ReviewUnit } from "./review-unit";
import { UnitColumn } from "./unit-column";
import { useDecisionShortcuts } from "./use-decision-shortcuts";
import { useReviewWords } from "./use-review-words";
import type { ReviewWorkspaceModel } from "./use-review-workspace";

/** Props of {@link ReviewWorkspaceView}. */
export interface ReviewWorkspaceViewProps {
  /** What the workspace's hook decided. */
  model: ReviewWorkspaceModel;
  /** The page is about to go to the list: nothing but the skeleton is drawn. */
  leaving: boolean;
  /** Which edge a panel comes from: right from 768px, bottom below. */
  sheetSide: SheetSide;
  /** Shows a notice. */
  notify: NotifyWorkspace;
}

/** The screen as the focus and the status line go by it. */
function attentionOf(screen: ReviewScreen): AttentionScreen {
  if (screen.kind !== "open") return screen;
  const { unit, queue, title, unitId } = screen;
  const isThere = unit.kind !== "loading" && unit.kind !== "failed";
  return {
    kind: "open",
    sample: unitId ?? title.sampleId,
    question: isThere ? { kind: "ready", confirmed: true } : unit,
    queue,
  };
}

/** Takes the focus to the unit his review led to, or left him with, once it is there. */
function useArrivalOf(
  screen: ReviewScreen,
  ledTo: ReviewWorkspaceModel["ledTo"],
  ask: (target: RetryTarget) => void,
): void {
  const isThere = screen.kind === "open" && ledTo !== null && screen.unitId === ledTo.unitId;
  // Once: when he comes back to the unit himself, the focus stays where he pressed.
  const done = useRef<typeof ledTo>(null);
  useEffect(() => {
    if (!isThere || done.current === ledTo) return;
    done.current = ledTo;
    ask("question");
  }, [isThere, ledTo, ask]);
}

/** Says what a key decided for all output types: no button has the focus then. */
function useDecisionWords(key: string | null): string {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const [said, setSaid] = useState("");
  const say = useCallback(
    (decision: Decision | null) => {
      const words =
        decision === null
          ? t("review.decision.cleared")
          : t("review.decision.all", { decision: t(DECISION_WORDS[decision], { ns: "common" }) });
      // The same words again are read out only when the text changes.
      setSaid((now) => (now === words ? `${words} ` : words));
    },
    [t],
  );
  useDecisionShortcuts(key, say);
  return said;
}

/** Props of {@link ReviewColumns}. */
interface ReviewColumnsProps extends Pick<ReviewWorkspaceViewProps, "sheetSide" | "notify"> {
  /** The open workspace; null while its frame is read. */
  open: OpenReviewWorkspace | null;
  /** The buttons the keys press. */
  buttons: Readonly<Record<SampleShortcut, RefObject<HTMLButtonElement | null>>>;
  /** He left the field of a reason. */
  onReasonDone: () => void;
  /** 「送出審核」 was pressed. */
  onSubmit: ReviewWorkspaceModel["submit"];
  /** The question's title, which may get the focus. */
  questionTitle: RefObject<HTMLHeadingElement | null>;
  /** Tells that 「重試」 of a part was pressed. */
  onRetry: (target: RetryTarget) => void;
}

/** What stands in the columns while the frame is read. */
const NOTHING_YET = {
  outputTypes: [],
  itemNames: [],
  runType: "dry_run",
  roundNo: null,
  unitId: null,
  unit: { kind: "loading" },
  queue: { kind: "loading" },
  canGoBack: false,
  canGoOn: false,
} as const;

/** His progress over all his units, in the words of a reviewer. */
function useProgress(open: OpenReviewWorkspace | null) {
  const { t } = useTranslation("annotationWorkspace");
  if (open === null) return { progress: null };
  const { submittedCount: submitted, unitCount: total } = open;
  const progressText = t("review.progress", {
    done: countText(submitted),
    total: countText(total),
  });
  return { progress: { submitted, total }, progressText };
}

/** Props of {@link Actions}. */
interface ActionsProps extends Pick<ReviewColumnsProps, "onSubmit"> {
  /** What is open. */
  shown: Pick<OpenReviewWorkspace, "unit" | "runType">;
  /** 「送出審核」, for the keys that press it. */
  submitRef: RefObject<HTMLButtonElement | null>;
  /** The column with the cards, in which the focus goes to what keeps a review from going out. */
  column: RefObject<HTMLElement | null>;
}

/** The row at the end of the middle column; a unit that is not there has none. */
function Actions({ shown: { unit, runType }, submitRef, column, onSubmit }: ActionsProps) {
  if (unit.kind !== "ready") return null;
  return (
    <ReviewActions
      reviewKey={unit.key}
      runType={runType}
      submitRef={submitRef}
      onSubmit={() => {
        onSubmit((blocked) => {
          focusBlocked(column.current, blocked);
        });
      }}
    />
  );
}

/** The instructions, as the right column and the drawer show them. */
function guideOf({ taskName, guidelineGroups: groups }: OpenReviewWorkspace) {
  return { taskName, instructions: "", files: [], groups };
}

/**
 * The units, the open one and the guidelines, in the same places as an
 * annotator's columns. Whether the guidelines are open lives here, so moving on
 * never changes it.
 */
function ReviewColumns(props: ReviewColumnsProps) {
  const { open, buttons, sheetSide, notify, onReasonDone, onSubmit, questionTitle, onRetry } =
    props;
  const column = useRef<HTMLDivElement>(null);
  const [guideOpen, setGuideOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const shown = open ?? NOTHING_YET;
  const progress = useProgress(open);
  const guide = open === null ? null : guideOf(open);
  return (
    <GuidelineLayer
      guidelines={open?.guidelines ?? null}
      notify={notify}
      // Nothing has to be read first, so nothing is ever begun after it.
      onStarted={() => undefined}
    >
      <div className="@container/workspace">
        <div className={guideOpen ? WORKSPACE_COLUMNS : WORKSPACE_COLUMNS_WITHOUT_GUIDE}>
          <UnitColumn
            className={cn(LIST_PLACE, guideOpen && LIST_HALF)}
            queue={retrying(shown.queue, () => {
              onRetry("queue");
            })}
            unitCount={open?.unitCount ?? null}
            current={shown.unitId ?? ""}
            onPick={(unitId) => open?.pick(unitId)}
          />
          <div
            ref={column}
            data-testid="ws-content-scroll"
            className={cn(CONTENT_PLACE, DRAWER_ROOM[drawerOpen ? "open" : "closed"])}
          >
            <SampleNavigation
              className={NAVIGATION_PLACE}
              previousRef={buttons.previous}
              nextRef={buttons.next}
              canGoBack={shown.canGoBack}
              canGoOn={shown.canGoOn}
              {...progress}
              onStep={(by) => open?.step(by)}
              guideOpen={guideOpen}
              onToggleGuide={() => {
                setGuideOpen(!guideOpen);
              }}
            />
            <ReviewUnit
              unit={retrying(shown.unit, () => {
                onRetry("question");
              })}
              outputTypes={shown.outputTypes}
              itemNames={shown.itemNames}
              runType={shown.runType}
              roundNo={shown.roundNo}
              sheetSide={sheetSide}
              notify={notify}
              onReasonDone={onReasonDone}
              titleRef={questionTitle}
            />
            <Actions shown={shown} submitRef={buttons.submit} column={column} onSubmit={onSubmit} />
          </div>
          <GuidelineColumn className={GUIDE_PLACE} open={guideOpen} guide={guide} />
        </div>
      </div>
      <GuidelineDrawer
        guide={guide}
        open={drawerOpen}
        onToggle={() => {
          setDrawerOpen(!drawerOpen);
        }}
      />
    </GuidelineLayer>
  );
}

/**
 * The reviewer's workspace (spec 04-02; annotation-review-unit ui-design): the
 * breadcrumb, then his units, the open one and the guidelines, or one block
 * that says why there are none. It is laid out as an annotator's is and shares
 * its parts; what is in them is the reviewer's own.
 */
export function ReviewWorkspaceView(props: ReviewWorkspaceViewProps) {
  const { model, leaving, sheetSide, notify } = props;
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const screen: ReviewScreen = leaving ? { kind: "leave", notice: null } : model.screen;
  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const question = useRef<HTMLHeadingElement>(null);
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  // A reviewer has no draft to save, so its key only keeps the browser from its own action.
  const none = useRef<HTMLButtonElement>(null);
  const buttons = { previous, next, save: none, submit };
  const { root: crumb, trail, place, heading } = useReviewWords(screen, model.task);
  const attention = attentionOf(screen);
  const words = useArrival(attention, place);
  const ask = useWorkspaceFocus(attention, { root, title, question });
  useArrivalOf(screen, model.ledTo, ask);
  const wasOpen = useWasOpen(screen.kind);
  const unit = screen.kind === "open" ? screen.unit : null;
  const decided = useDecisionWords(unit?.kind === "ready" ? unit.key : null);
  useStickyTops(root, bar);
  useScrollRoom(bar, "top");
  useSampleShortcuts(buttons);

  const opening = screen.kind === "loading" || screen.kind === "leave";
  return (
    <div ref={root} data-testid="ws-root">
      <h1 ref={title} tabIndex={-1} className="sr-only">
        {heading}
      </h1>
      <p role="status" data-testid="ws-status" className="sr-only">
        {opening ? t("annotation.loading", { ns: "common" }) : words}
      </p>
      <p role="status" data-testid="ws-decision-status" className="sr-only">
        {decided}
      </p>
      <WorkspaceBreadcrumb
        ref={bar}
        root={crumb}
        trail={trail}
        className="sticky top-(--ws-top) z-[calc(var(--z-raised)+1)]"
      />
      {screen.kind === "open" || opening ? (
        <ReviewColumns
          open={screen.kind === "open" ? screen : null}
          buttons={buttons}
          sheetSide={sheetSide}
          notify={notify}
          onReasonDone={model.flush}
          onSubmit={model.submit}
          questionTitle={question}
          onRetry={ask}
        />
      ) : (
        <div className="p-(--space-md) md:p-(--space-lg)">
          {screen.kind === "failed" ? (
            <WorkspaceLoadError
              title={t("loadError.title")}
              description={t("loadError.description")}
              retrying={screen.retrying}
              onRetry={() => {
                ask("page");
                screen.retry();
              }}
            />
          ) : (
            <WorkspaceRefusal
              kind={screen.kind}
              taskId={model.task?.taskId ?? ""}
              focus={wasOpen}
            />
          )}
        </div>
      )}
    </div>
  );
}
