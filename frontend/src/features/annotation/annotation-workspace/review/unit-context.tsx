import { useTranslation } from "react-i18next";

import type { RuledByRole } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import type { SheetSide } from "@/components/ui/sheet";
import type { AnnotationRunType } from "@/lib/annotation-address";
import { cn } from "@/lib/utils";

import { BANNER_BUTTON } from "../dimensions";
import { PressTooltip } from "./press-tooltip";
import { ReviewFlowSheet } from "./review-flow-sheet";
import type { ReviewRoute } from "./review-route";
import type { UnitState as UnitProgress } from "./review-status-track";

/** Props of {@link UnitContext}. */
export interface UnitContextProps {
  /** The stage. */
  runType: AnnotationRunType;
  /** The round of a dry run; null for the official one. */
  roundNo: number | null;
  /** How far the unit is; null when the annotator has not submitted anything. */
  state: UnitProgress | null;
  /** All of it was ruled on and the rest is left to the project leader. */
  isWithLeader?: boolean;
  /** Which way it went; null while the platform has not said. */
  route?: ReviewRoute | null;
  /** Who ruled on it; null while nobody has. */
  ruledAs?: RuledByRole | null;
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
  const text = t("review.guidance.text");
  return (
    <PressTooltip told={isDryRun ? t("review.guidance.dryRun", { text }) : text}>
      <Button
        type="button"
        variant="outline"
        data-testid="ws-decision-guidance"
        className={BANNER_BUTTON}
      >
        {t("review.guidance.open")}
      </Button>
    </PressTooltip>
  );
}

/**
 * The line that says which run a unit is of and how far it is
 * (annotation-review-unit ui-design §橫幅), without a frame. While the annotator
 * has not submitted anything, the unit has no way yet and nothing to decide.
 */
export function UnitContext(props: UnitContextProps) {
  const { runType, roundNo, state, route = null, isReviewable, sheetSide } = props;
  const { isWithLeader = false, ruledAs = null } = props;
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
        // The longest words are wider than a small phone in English: there they take a second line.
        className={cn(BADGE, "whitespace-normal", STATES[shown])}
      >
        {t(
          shown === "disputed" && isWithLeader
            ? "review.pill.awaitingLeader"
            : `review.pill.${shown}`,
        )}
      </span>
      {state === null ? null : <ReviewFlowSheet {...{ state, route, ruledAs }} side={sheetSide} />}
      {isReviewable ? <DecisionGuidance isDryRun={isDryRun} /> : null}
    </div>
  );
}
