import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { SheetSide } from "@/components/ui/sheet";

import { useSampleShortcuts } from "../use-sample-shortcuts";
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
import { ReviewColumns, type ReviewColumnsProps } from "./review-columns";
import { DECISION_WORDS, type Decision } from "./review-decisions";
import type { ReviewScreen } from "./review-model";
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

/** The titles that may get the focus. */
function useTitles() {
  const title = useRef<HTMLHeadingElement>(null);
  const question = useRef<HTMLHeadingElement>(null);
  const result = useRef<HTMLHeadingElement>(null);
  // What a review came to is the news; a unit without a result begins with its question.
  const unit = useMemo(
    () => ({
      get current() {
        return result.current ?? question.current;
      },
    }),
    [],
  );
  return { title, question, result, unit };
}

/** The buttons the keys press. */
function useButtons(): ReviewColumnsProps["buttons"] {
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  // A reviewer has no draft to save, so its key only keeps the browser from its own action.
  const save = useRef<HTMLButtonElement>(null);
  return { previous, next, save, submit };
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
  const { title, question, result, unit: unitTitle } = useTitles();
  const buttons = useButtons();
  const { root: crumb, trail, place, heading } = useReviewWords(screen, model.task);
  const attention = attentionOf(screen);
  const words = useArrival(attention, place);
  const ask = useWorkspaceFocus(attention, { root, title, question: unitTitle });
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
          onRule={model.rule}
          questionTitle={question}
          resultTitle={result}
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
