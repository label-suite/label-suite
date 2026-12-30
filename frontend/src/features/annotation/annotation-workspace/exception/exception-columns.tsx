import { useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/card";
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
import { WorkspaceLoadError } from "../workspace-load-error";
import type { NotifyWorkspace } from "../workspace-notice";
import { ExceptionArea } from "./exception-area";
import { ExceptionColumn } from "./exception-column";
import type { ExceptionQueueState, OpenExceptionWorkspace } from "./exception-model";
import type { ExceptionWorkspaceModel } from "./use-exceptions";

/** Props of {@link ExceptionColumns}. */
export interface ExceptionColumnsProps {
  /** The open workspace; null while its frame is read. */
  open: OpenExceptionWorkspace | null;
  /** Shows a notice. */
  notify: NotifyWorkspace;
  /** The buttons the keys press. */
  buttons: Readonly<Record<SampleShortcut, RefObject<HTMLButtonElement | null>>>;
  /** 「確認處置」 was pressed. */
  onConfirm: ExceptionWorkspaceModel["confirm"];
  /** The item's name, which may get the focus. */
  titleRef: RefObject<HTMLHeadingElement | null>;
  /** Tells that 「重試」 of a part was pressed. */
  onRetry: (target: RetryTarget) => void;
}

/** What stands in the columns while the frame is read. */
const NOTHING_YET = {
  outputTypes: [],
  itemNames: [],
  runType: "official_run",
  exceptionId: null,
  exception: { kind: "loading" },
  queue: { kind: "loading" },
  canGoBack: false,
  canGoOn: false,
} as const;

/** Props of {@link PhoneQueueFailure}. */
interface PhoneQueueFailureProps {
  /** The left column's state. */
  queue: ExceptionQueueState;
}

/**
 * A phone has no left column to say that it could not be read, and without it
 * nothing leads on: it stands with the two moves, which stay in sight.
 */
function PhoneQueueFailure({ queue }: PhoneQueueFailureProps) {
  const { t } = useTranslation("annotationWorkspace");
  if (queue.kind !== "failed") return null;
  return (
    <Card className="mt-(--space-sm) min-w-0 p-(--space-sm) md:hidden">
      <WorkspaceLoadError
        title={t("samples.loadError")}
        onRetry={queue.retry}
        retrying={queue.retrying}
      />
    </Card>
  );
}

/** How many are left, in place of a progress: he annotates nothing here. */
function useCount(open: OpenExceptionWorkspace | null) {
  const { t } = useTranslation("annotationWorkspace");
  if (open === null) return { progress: null };
  const { pendingCount: total } = open;
  const progressText = t(total === 1 ? "exception.progressOne" : "exception.progress", {
    n: countText(total),
  });
  return { progress: { submitted: 0, total }, progressText };
}

/**
 * What is left, the open one and the guidelines, in the same places as a
 * reviewer's columns. On a phone there is no list, and nothing in its place.
 */
export function ExceptionColumns(props: ExceptionColumnsProps) {
  const { open, buttons, notify, titleRef, onRetry } = props;
  const { t } = useTranslation("annotationWorkspace");
  const [guideOpen, setGuideOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const shown = open ?? NOTHING_YET;
  const { outputTypes, itemNames, runType } = shown;
  const count = useCount(open);
  const guide =
    open === null
      ? null
      : { taskName: open.taskName, instructions: "", files: [], groups: open.guidelineGroups };
  return (
    <GuidelineLayer
      guidelines={open?.guidelines ?? null}
      notify={notify}
      // Nothing has to be read first, so nothing is ever begun after it.
      onStarted={() => undefined}
    >
      <div className="@container/workspace">
        <div className={guideOpen ? WORKSPACE_COLUMNS : WORKSPACE_COLUMNS_WITHOUT_GUIDE}>
          <ExceptionColumn
            className={cn(LIST_PLACE, guideOpen && LIST_HALF)}
            queue={retrying(shown.queue, () => {
              onRetry("queue");
            })}
            pendingCount={open?.pendingCount ?? null}
            outputTypes={outputTypes}
            current={shown.exceptionId ?? ""}
            onPick={(exceptionId) => open?.pick(exceptionId)}
          />
          <div
            data-testid="ws-content-scroll"
            className={cn(CONTENT_PLACE, DRAWER_ROOM[drawerOpen ? "open" : "closed"])}
          >
            <div className={cn(NAVIGATION_PLACE, "bg-background")}>
              <SampleNavigation
                previousRef={buttons.previous}
                nextRef={buttons.next}
                words={{ previous: t("exception.previous"), next: t("exception.next") }}
                canGoBack={shown.canGoBack}
                canGoOn={shown.canGoOn}
                {...count}
                hasBar={false}
                onStep={(by) => open?.step(by)}
                guideOpen={guideOpen}
                onToggleGuide={() => {
                  setGuideOpen(!guideOpen);
                }}
              />
              <PhoneQueueFailure
                queue={retrying(shown.queue, () => {
                  // What it brings is not to be seen on a phone, so the focus goes to the item.
                  onRetry("question");
                })}
              />
            </div>
            <ExceptionArea
              {...{ outputTypes, itemNames, runType, titleRef }}
              onConfirm={props.onConfirm}
              onReload={() => open?.reload()}
              isReloading={open?.isReloading ?? false}
              exception={retrying(shown.exception, () => {
                onRetry("question");
              })}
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
