import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import type { RuledByRole } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  type SheetSide,
} from "@/components/ui/sheet";

import { BANNER_BUTTON } from "../dimensions";
import { knownRoute, type ReviewRoute } from "./review-route";
import { ReviewStatusTrack, type UnitState } from "./review-status-track";

/** Props of {@link ReviewFlowSheet}. */
export interface ReviewFlowSheetProps {
  /** How far the unit is. */
  state: UnitState;
  /** Which way it went; null until it is settled and that was read. */
  route: ReviewRoute | null;
  /** Who ruled on it, also while something of it is left; null while nobody has. */
  ruledAs?: RuledByRole | null;
  /** Which edge the panel comes from: right from 768px, bottom below. */
  side: SheetSide;
}

/** The sentence about its way; null while the way of a settled unit is not known. */
function routeKey(state: UnitState, route: ReviewRoute | null, ruledAs: RuledByRole | null) {
  if (state === "pending") return "review.flow.pending";
  // The platform says no way before a unit is settled, but only one leads into a dispute.
  if (state === "disputed") return "review.flow.disputed";
  if (route === null) return null;
  if (route === "arbitration" && ruledAs === "project_leader") return "review.flow.leader";
  return `review.flow.${route}` as const;
}

/**
 * 「流程與目前狀態」 (annotation-review-unit ui-design §橫幅): the button in the
 * banner and the panel with the way of the unit. On a phone the way is wider
 * than the screen, so it scrolls, also by keyboard, and begins at the node the
 * unit is at.
 */
export function ReviewFlowSheet({ state, route, ruledAs = null, side }: ReviewFlowSheetProps) {
  const { t } = useTranslation("annotationWorkspace");
  const key = routeKey(state, knownRoute(route), ruledAs);
  const showCurrent = useCallback((way: HTMLElement | null) => {
    way?.querySelector("[aria-current=step]")?.scrollIntoView({
      block: "nearest",
      inline: "center",
    });
  }, []);
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          data-testid="ws-flow-trigger"
          className={BANNER_BUTTON}
        >
          {t("review.flow.open")}
        </Button>
      </SheetTrigger>
      <SheetContent
        side={side}
        closeLabel={t("review.flow.close")}
        // 520px: the longest way in Chinese fits (leader-rulings clarification Q18).
        className={side === "right" ? "max-w-130" : undefined}
      >
        <SheetHeader>
          <SheetTitle>{t("review.flow.title")}</SheetTitle>
          <SheetDescription data-testid="ws-flow-description">
            {t("review.flow.description")}
          </SheetDescription>
        </SheetHeader>
        <SheetBody className="flex flex-col gap-(--space-lg)">
          <section
            ref={showCurrent}
            // A box that scrolls has to be reached by the keyboard.
            tabIndex={0}
            aria-label={t("review.track.label")}
            className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <ReviewStatusTrack {...{ state, route, ruledAs }} />
          </section>
          {key === null ? null : (
            <p
              data-testid="ws-flow-route"
              className="border-t border-border pt-(--space-md) text-(length:--text-meta) leading-(--leading-body-zh) text-foreground"
            >
              {t(key)}
            </p>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
