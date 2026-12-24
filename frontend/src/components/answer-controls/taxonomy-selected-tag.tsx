import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { REMOVES } from "./use-delete-focus";

/** Props of {@link TaxonomySelectedTag}. */
export interface TaxonomySelectedTagProps {
  /** The node's name, the only text shown (S108). */
  name: string;
  /** The full path, 「emotion › joy」, in the remove button's name. */
  path: string;
  /** The remove button, handed over, was pressed; without it there is none. */
  onRemove?: (button: HTMLElement) => void;
}

/** One selected label as a pill: the node's name and a remove button (ui-design §階層選擇器 第 1 條). */
export function TaxonomySelectedTag({ name, path, onRemove }: TaxonomySelectedTagProps) {
  const { t } = useTranslation("answerControls");
  return (
    <span
      data-testid="taxonomy-selected-path"
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full border border-ring/45 bg-accent py-0.5 pr-0.5 pl-2.5 text-(length:--text-label) font-semibold wrap-anywhere text-accent-foreground",
        onRemove === undefined && "pr-2.5",
      )}
    >
      {name}
      {onRemove === undefined ? null : (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="size-5 shrink-0 rounded-full p-0"
          aria-label={t("selector.remove", { path })}
          {...REMOVES}
          onClick={(event) => {
            onRemove(event.currentTarget);
          }}
        >
          <X aria-hidden="true" className="size-3" />
        </Button>
      )}
    </span>
  );
}
