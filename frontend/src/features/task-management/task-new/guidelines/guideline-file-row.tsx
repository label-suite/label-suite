import { File as FileIcon, X } from "lucide-react";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import type { GuidelineFileKind } from "./task-new-guidelines-store";

/** What a row shows: a file added now, or a stored one known only by its name. */
export interface GuidelineFileEntry {
  /** The row's id. */
  id: string;
  /** The file, or just its name for a stored attachment. */
  file: { name: string };
  /** Its kind tag. */
  kind: GuidelineFileKind;
}

/** Props of {@link GuidelineFileRow}. */
export interface GuidelineFileRowProps {
  /** The attachment. */
  entry: GuidelineFileEntry;
  /** Called when its remove button is pressed. */
  onRemove: () => void;
  /** While a creation is being sent: the row cannot be removed. */
  disabled: boolean;
  /** The remove button, for moving focus after another row goes. */
  removeRef?: Ref<HTMLButtonElement>;
  /** A stored attachment's address: its name becomes a link that opens in a new tab. */
  href?: string;
  /** Read after the link's name by screen readers, such as 「（在新分頁開啟）」; none by default. */
  hrefNote?: string;
}

/**
 * One attachment row (ui-design §第四步「標記說明」 第 4 條; the prototype's
 * `.guideline-item`): the file icon, the name cut short when long, the kind
 * tag in the interface language (E6) and the remove button at the far right,
 * named with the file (C4). The remove button is the ghost Button with an
 * icon only (M2).
 */
export function GuidelineFileRow({
  entry,
  onRemove,
  disabled,
  removeRef,
  href,
  hrefNote,
}: GuidelineFileRowProps) {
  const { t } = useTranslation("taskNew");
  const name = entry.file.name;
  return (
    <li className="flex min-w-0 items-center gap-(--space-sm) rounded-md border border-border bg-card px-(--space-md) py-(--space-sm)">
      <FileIcon aria-hidden="true" className="size-4 shrink-0 text-icon-accent" />
      <span
        data-file-name
        title={name}
        className="min-w-0 flex-1 truncate text-(length:--text-label) text-foreground"
      >
        {href === undefined ? (
          name
        ) : (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            {name}
            {hrefNote === undefined ? null : <span className="sr-only">{hrefNote}</span>}
          </a>
        )}
      </span>
      <Badge
        variant="neutral"
        data-testid="guideline-file-kind"
        className="shrink-0 rounded-(--radius-sm) text-(length:--text-meta)"
      >
        {t(`guidelines.kind.${entry.kind}`)}
      </Badge>
      <Button
        ref={removeRef}
        type="button"
        variant="ghost"
        size="sm"
        className="shrink-0 text-muted-foreground"
        aria-label={t("guidelines.remove", { name })}
        title={t("guidelines.remove", { name })}
        disabled={disabled}
        onClick={onRemove}
      >
        <X aria-hidden="true" />
      </Button>
    </li>
  );
}
