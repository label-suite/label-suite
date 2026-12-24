import type { ReactNode } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";

/** Props of {@link SelectionTray}. */
export interface SelectionTrayProps {
  /** Why the last selection was not taken, in the page's words; null for no reason. */
  refusal: string | null;
  /** What is said when there is no such reason, such as that marks are in the way. */
  children?: ReactNode;
  /** What is selected, where the text does not show it; null for nothing to say. */
  selected: string | null;
  /** How to select with the keyboard, which each turn refers to; absent, it cannot. */
  help?: {
    /** The element's id. */
    id: string;
    /** The sentence. */
    text: string;
    /** The keyboard is used, so it is shown where nothing else is said. */
    isUsed: boolean;
  };
}

const NOTE =
  "rounded-(--radius-md) border border-border px-3 py-1.5 text-(length:--text-label) text-muted-foreground [overflow-wrap:anywhere]";

/**
 * What is said about selecting in a dialogue, one sentence at a time
 * (dialogue-answering ui-design §圈選提示放在哪裡). A dialogue may be far longer
 * than the screen, so it stays at the bottom of the part that shows and comes
 * to rest at the dialogue's end. It lies under the page's own bars; a page
 * with a bar at the bottom says how high it is in `--selection-tray-bottom`.
 */
export function SelectionTray(props: SelectionTrayProps) {
  const { refusal, children = null, selected, help } = props;
  const note = selected === null ? null : <p className={NOTE}>{selected}</p>;
  const said =
    refusal === null ? (
      (children ?? note)
    ) : (
      <Alert variant="error" role="alert" data-testid="dialogue-selection-error">
        <AlertDescription>{refusal}</AlertDescription>
      </Alert>
    );
  if (said === null && help === undefined) return null;
  const isHelpShown = said === null && help?.isUsed === true;
  return (
    <div
      data-testid="dialogue-selection-tray"
      hidden={said === null && !isHelpShown}
      className="sticky bottom-(--selection-tray-bottom,var(--space-sm)) mt-(--space-sm) rounded-(--radius-md) bg-card leading-(--leading-body-zh)"
    >
      {said}
      {help === undefined ? null : (
        <p id={help.id} hidden={!isHelpShown} className={NOTE}>
          {help.text}
        </p>
      )}
    </div>
  );
}
