import { cn } from "@/lib/utils";

import { opensElsewhere } from "../visible-tabs";
import type { ConditionPlace, ConditionTarget } from "./condition-list";

/** How the links of the conditions travel; the page knows its own addresses. */
export interface ConditionTravel {
  /** The address of a place. */
  hrefFor: (to: ConditionPlace) => string;
  /** Goes to a place without loading the page again. */
  onGo: (to: ConditionPlace) => void;
}

/** Props of {@link ConditionLink}. */
export interface ConditionLinkProps {
  /** Where it goes, and its name. */
  target: ConditionTarget;
  /** How it gets there. */
  travel: ConditionTravel;
}

/**
 * The link after the value of a condition that is dealt with elsewhere
 * (next-step-links ui-design §版面與控制項對照; prototype `.next-step-go`): always
 * underlined, and at 640px and below on a line of its own, level with the
 * status word. A click with a modifier opens it elsewhere.
 */
export function ConditionLink({ target: { to, label }, travel }: ConditionLinkProps) {
  return (
    <a
      data-testid="condition-link"
      href={travel.hrefFor(to)}
      onClick={(event) => {
        if (opensElsewhere(event)) return;
        event.preventDefault();
        travel.onGo(to);
      }}
      className={cn(
        "ml-1.5 font-semibold whitespace-nowrap text-primary underline underline-offset-[3px] outline-none hover:decoration-2",
        "focus-visible:rounded-(--radius-sm) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
        "max-[640px]:ml-4.5 max-[640px]:block max-[640px]:w-fit max-[640px]:max-w-[calc(100%-18px)] max-[640px]:py-1.5 max-[640px]:whitespace-normal",
      )}
    >
      {label}
    </a>
  );
}
