import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { ExceptionAction } from "./exception-outcome";

/** Props of {@link ExceptionChoices}. */
export interface ExceptionChoicesProps {
  /** The id of the item's name, which is the group's. */
  nameId: string;
  /** What is chosen; null while nothing is. */
  action: ExceptionAction | null;
  /** He may write an answer of his own. */
  hasCustom: boolean;
  /** The id of what is wrong with the choice. */
  problemId?: string;
  /** It can only be read: the decision is on its way. */
  readOnly?: boolean;
  /** One of them was pressed. */
  onChoose: (action: ExceptionAction) => void;
  /** The group, for the page that keeps it in its place. */
  ref?: Ref<HTMLDivElement>;
}

const ACTIONS = [
  { action: "annotator", testId: "ws-exception-pool-action-adopt_annotator" },
  { action: "reviewer", testId: "ws-exception-pool-action-adopt_reviewer" },
  { action: "custom", testId: "ws-exception-pool-action-custom_answer" },
  { action: "exclude", testId: "ws-exception-pool-action-exclude_from_dataset" },
] as const satisfies readonly { action: ExceptionAction; testId: string }[];

/** The one that leaves the item out is red whether it is taken or not, and taken it has one line more. */
const EXCLUDED = "shadow-[0_0_0_1px_var(--color-error)]";

/**
 * The four decisions as one group (spec 04-02 §例外處置畫面的外殼 第 3 條). A press
 * only marks it. On a phone each has a line of its own.
 */
export function ExceptionChoices(props: ExceptionChoicesProps) {
  const { nameId, action, hasCustom, problemId, readOnly = false, onChoose } = props;
  const { t } = useTranslation("annotationWorkspace");
  return (
    <div
      ref={props.ref}
      role="group"
      aria-labelledby={nameId}
      aria-describedby={problemId}
      className="flex min-w-0 flex-wrap gap-1.5 max-md:flex-col"
    >
      {ACTIONS.filter((each) => hasCustom || each.action !== "custom").map((each) => {
        const isChosen = action === each.action;
        const isExclude = each.action === "exclude";
        return (
          <Button
            key={each.action}
            type="button"
            size="xs"
            variant={isExclude ? "error-soft" : isChosen ? "success-soft" : "neutral-outline"}
            data-testid={each.testId}
            aria-pressed={isChosen}
            aria-describedby={problemId}
            // It keeps its look and the focus while the decision is on its way.
            onClick={() => {
              if (!readOnly) onChoose(each.action);
            }}
            className={cn(
              "h-auto min-h-7.5 max-w-full min-w-0 shrink whitespace-normal",
              isExclude && isChosen && EXCLUDED,
            )}
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {t(`exception.action.${each.action}`)}
            </span>
          </Button>
        );
      })}
    </div>
  );
}
