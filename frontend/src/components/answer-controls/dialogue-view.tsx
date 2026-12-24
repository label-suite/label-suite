import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { DialogueWords } from "./dialogue-sources";

/** Props of {@link DialogueView}. */
export interface DialogueViewProps {
  /** What the page says. */
  words: Pick<DialogueWords, "view" | "showMarks" | "showPlain">;
  /** The marks are not drawn. */
  isPlain: boolean;
  /** One of the two was pressed. */
  onView: (isPlain: boolean) => void;
}

/**
 * The two ways to show a dialogue (dialogue-answering ui-design §兩個顯示按鈕):
 * one is always on. It changes only what is drawn, never the answer.
 */
export function DialogueView({ words, isPlain, onView }: DialogueViewProps) {
  const views = [
    { name: words.showMarks, plain: false, testId: "dialogue-view-entities" },
    { name: words.showPlain, plain: true, testId: "dialogue-view-plain" },
  ];
  return (
    <div
      role="group"
      aria-label={words.view}
      className="mb-(--space-sm) flex flex-wrap gap-(--space-xs)"
    >
      {views.map(({ name, plain, testId }) => (
        <Button
          key={testId}
          type="button"
          variant="ghost"
          size="xs"
          data-testid={testId}
          aria-pressed={plain === isPlain}
          onClick={() => {
            onView(plain);
          }}
          className={cn(
            "rounded-full py-0.5 text-(length:--text-meta)",
            plain === isPlain
              ? "border-ring bg-accent font-semibold text-accent-foreground"
              : "border-border bg-transparent font-normal text-muted-foreground",
          )}
        >
          {name}
        </Button>
      ))}
    </div>
  );
}
