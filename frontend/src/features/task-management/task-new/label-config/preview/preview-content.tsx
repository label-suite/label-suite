import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import type { PreviewContent } from "../preview-text";
import { DialogueThread } from "./dialogue-thread";

/** Props of {@link PreviewContentView}. */
export interface PreviewContentViewProps {
  /** What to show. */
  content: PreviewContent;
  /** The sample text for `sample`. */
  sample: string;
  /** The prototype's data-testid of the text block. */
  testId?: string;
}

const BLOCK =
  "min-h-10 rounded-(--radius-md) border border-border bg-card px-4 py-3.5 text-(length:--text-caption) leading-(--leading-body) whitespace-pre-wrap break-words text-foreground";

/**
 * One preview text block (ui-design §預覽的共通規則): a string or JSON text
 * (with 「…」 when cut), the sample, an empty block for an empty value, the
 * muted 「這一欄內容太大，無法預覽」 for an omitted one (M13), or a dialogue.
 */
export function PreviewContentView({ content, sample, testId }: PreviewContentViewProps) {
  const { t } = useTranslation("taskNew");
  switch (content.kind) {
    case "sample":
      return (
        <p data-testid={testId} className={BLOCK}>
          {sample}
        </p>
      );
    case "text":
      return (
        <p data-testid={testId} className={BLOCK}>
          {content.truncated ? `${content.text}…` : content.text}
        </p>
      );
    case "empty":
      return <p data-testid={testId} data-empty="true" className={BLOCK} />;
    case "omitted":
      return (
        <p data-testid={testId} data-omitted="true" className={cn(BLOCK, "text-muted-foreground")}>
          {t("labelConfig.preview.omitted")}
        </p>
      );
    case "dialogue":
      return <DialogueThread turns={content.turns} hidden={content.hidden} />;
  }
}
