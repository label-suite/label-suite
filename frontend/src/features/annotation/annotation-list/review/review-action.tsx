import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import type { ReviewListUnitDataAction } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";

/** Props of {@link ReviewAction}. */
export interface ReviewActionProps {
  /** What the reviewer can do with the unit. */
  action: ReviewListUnitDataAction;
  /** The item and the annotator, which tell the buttons apart for a screen reader. */
  names: { id: string; name: string };
  /** The unit in the workspace. */
  href: string;
  /** He has not submitted his own annotation of the item yet: the button only says why. */
  isBlocked: boolean;
  /** The blocked button, where a click on the row leaves the focus. */
  blockedRef: Ref<HTMLButtonElement>;
}

/**
 * The one button of a row: 「編輯」 or 「仲裁」, which lead to the same address
 * (spec 04-01 §每列的動作 第 24–32 條). A blocked one can still be focused, and
 * its reason is written under it and read with it (第 90 條).
 */
export function ReviewAction({ action, names, href, isBlocked, blockedRef }: ReviewActionProps) {
  const { t } = useTranslation("annotationList");
  const { t: tCommon } = useTranslation("common");
  const reasonId = useId();
  const word = t(action === "arbitrate" ? "review.arbitrate" : "table.edit");
  const label = t(action === "arbitrate" ? "review.arbitrateName" : "review.editName", names);

  if (!isBlocked) {
    return (
      <Button asChild variant="default" size="xs" data-testid="list-review-action">
        <Link to={href} aria-label={label}>
          {word}
        </Link>
      </Button>
    );
  }
  return (
    <>
      <Button
        ref={blockedRef}
        type="button"
        variant="default"
        size="xs"
        data-testid="list-review-action"
        aria-disabled="true"
        aria-label={label}
        aria-describedby={reasonId}
      >
        {word}
      </Button>
      <span
        id={reasonId}
        data-testid="list-own-pending-reason"
        className="mt-1 block w-28 text-(length:--text-label) leading-(--leading-body-zh) text-balance text-muted-foreground"
      >
        {tCommon("annotation.ownAnnotationFirst")}
      </span>
    </>
  );
}
