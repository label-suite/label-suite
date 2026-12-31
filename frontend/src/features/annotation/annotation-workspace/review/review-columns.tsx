import { useRef, useState, type RefObject } from "react";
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
import type { SampleShortcut } from "../use-sample-shortcuts";
import type { RetryTarget } from "../use-workspace-attention";
import type { NotifyWorkspace } from "../workspace-notice";
import { ArbitrationActions } from "./arbitration/arbitration-actions";
import { ReviewActions } from "./review-actions";
import { focusBlocked, focusRuling } from "./review-focus";
import type { OpenReviewWorkspace } from "./review-model";
import { ReviewUnit } from "./review-unit";
import { UnitColumn } from "./unit-column";
import type { ReviewWorkspaceModel } from "./use-review-workspace";

/** Props of {@link ReviewColumns}. */
export interface ReviewColumnsProps {
  /** Which edge a panel comes from: right from 768px, bottom below. */
  sheetSide: SheetSide;
  /** Shows a notice. */
  notify: NotifyWorkspace;
  /** The open workspace; null while its frame is read. */
  open: OpenReviewWorkspace | null;
  /** The buttons the keys press. */
  buttons: Readonly<Record<SampleShortcut, RefObject<HTMLButtonElement | null>>>;
  /** He left the field of a reason. */
  onReasonDone: () => void;
  /** 「送出審核」 was pressed. */
  onSubmit: ReviewWorkspaceModel["submit"];
  /** 「送出仲裁」 was pressed. */
  onRule: ReviewWorkspaceModel["rule"];
  /** The question's title, which may get the focus. */
  questionTitle: RefObject<HTMLHeadingElement | null>;
  /** The title of what a review came to, which gets it first. */
  resultTitle: RefObject<HTMLHeadingElement | null>;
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
interface ActionsProps extends Pick<ReviewColumnsProps, "onSubmit" | "onRule"> {
  /** What is open. */
  shown: Pick<OpenReviewWorkspace, "unit" | "runType">;
  /** 「送出審核」 or 「送出仲裁」, for the keys that press it. */
  submitRef: RefObject<HTMLButtonElement | null>;
  /** The column with the cards, in which the focus goes to what keeps it from going out. */
  column: RefObject<HTMLElement | null>;
}

/** The row at the end of the middle column; a unit that is not there has none. */
function Actions(props: ActionsProps) {
  const { shown, submitRef, column, onSubmit, onRule } = props;
  const { unit, runType } = shown;
  if (unit.kind !== "ready") return null;
  // A unit is his to review or to rule on or neither, so one of the two is there at most.
  return (
    <>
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
      <ArbitrationActions
        reviewKey={unit.key}
        submitRef={submitRef}
        onSubmit={() => {
          onRule((item) => {
            focusRuling(column.current, item);
          });
        }}
      />
    </>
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
export function ReviewColumns(props: ReviewColumnsProps) {
  const { open, buttons, sheetSide, notify, onRetry } = props;
  const column = useRef<HTMLDivElement>(null);
  const [guideOpen, setGuideOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const shown = open ?? NOTHING_YET;
  const { outputTypes, itemNames, runType, roundNo } = shown;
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
              {...{ outputTypes, itemNames, runType, roundNo }}
              unit={retrying(shown.unit, () => {
                onRetry("question");
              })}
              sheetSide={sheetSide}
              notify={notify}
              onReasonDone={props.onReasonDone}
              titleRef={props.questionTitle}
              resultRef={props.resultTitle}
            />
            <Actions
              {...{ shown, column }}
              submitRef={buttons.submit}
              onSubmit={props.onSubmit}
              onRule={props.onRule}
            />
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
