import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import type { SheetSide } from "@/components/ui/sheet";
import { Tooltip, TooltipAnchor, TooltipContent } from "@/components/ui/tooltip";
import type { AnnotationRunType } from "@/lib/annotation-address";
import { cn } from "@/lib/utils";

import { BANNER_BUTTON } from "../dimensions";
import { ReviewFlowSheet } from "./review-flow-sheet";
import type { UnitState as UnitProgress } from "./review-status-track";

/** Props of {@link UnitContext}. */
export interface UnitContextProps {
  /** The stage. */
  runType: AnnotationRunType;
  /** The round of a dry run; null for the official one. */
  roundNo: number | null;
  /** How far the unit is; null when the annotator has not submitted anything. */
  state: UnitProgress | null;
  /** He can decide on it, so what the decisions do is explained. */
  isReviewable: boolean;
  /** Which edge the panel with its way comes from. */
  sheetSide: SheetSide;
}

const BADGE =
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-(length:--text-label) font-bold whitespace-nowrap";

const STATES = {
  pending: "border-border bg-card text-muted-foreground",
  disputed: "border-error-border bg-error-bg text-error",
  finalized: "border-success-border bg-success-bg text-success",
  none: "border-border bg-card text-muted-foreground",
} as const satisfies Record<UnitProgress | "none", string>;

/**
 * 「審核決策說明」: what each of the three does, once for the whole unit. It
 * shows under the pointer, with the focus and with a press, which is all a
 * finger has; Esc takes it away.
 */
function DecisionGuidance({ isDryRun }: { isDryRun: boolean }) {
  const { t } = useTranslation("annotationWorkspace");
  const [open, setOpen] = useState(false);
  /** Between the press and its click the tooltip would close and open again. */
  const isPressed = useRef(false);
  const text = t("review.guidance.text");
  return (
    <Tooltip
      open={open}
      onOpenChange={(next) => {
        if (!isPressed.current) setOpen(next);
      }}
    >
      <TooltipAnchor
        onPointerDown={() => {
          isPressed.current = true;
        }}
        onClick={(event) => {
          // The tooltip's own answer to a press is to go away.
          event.preventDefault();
          isPressed.current = false;
          setOpen(true);
        }}
        onPointerLeave={() => {
          isPressed.current = false;
        }}
      >
        <Button
          type="button"
          variant="outline"
          data-testid="ws-decision-guidance"
          className={BANNER_BUTTON}
        >
          {t("review.guidance.open")}
        </Button>
      </TooltipAnchor>
      <TooltipContent side="bottom" className="max-w-[min(520px,calc(100vw-48px))]">
        {isDryRun ? `${text} ${t("review.guidance.dryRun")}` : text}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The line that says which run a unit is of and how far it is
 * (annotation-review-unit ui-design §橫幅), without a frame. While the annotator
 * has not submitted anything, the unit has no way yet and nothing to decide.
 */
export function UnitContext(props: UnitContextProps) {
  const { runType, roundNo, state, isReviewable, sheetSide } = props;
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const isDryRun = runType === "dry_run";
  const shown = state ?? "none";
  return (
    <div data-testid="ws-unit-context" className="flex flex-wrap items-center gap-(--space-sm)">
      <span
        data-testid="ws-unit-run"
        className={cn(BADGE, "border-primary-border bg-accent text-primary")}
      >
        {isDryRun && roundNo !== null
          ? t("review.round", { round: roundNo })
          : t(`runStage.${runType}`, { ns: "common" })}
      </span>
      <span
        data-testid="ws-unit-state-pill"
        data-state={shown}
        className={cn(BADGE, STATES[shown])}
      >
        {t(`review.pill.${shown}`)}
      </span>
      {state === null ? null : <ReviewFlowSheet state={state} route={null} side={sheetSide} />}
      {isReviewable ? <DecisionGuidance isDryRun={isDryRun} /> : null}
    </div>
  );
}
