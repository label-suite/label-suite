import { useTranslation } from "react-i18next";

import { SampleContent, type SampleContentValue } from "@/components/sample-content/sample-content";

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

/**
 * One preview text block (ui-design §預覽的共通規則): a string or JSON text
 * (with 「…」 when cut), the sample, an empty block for an empty value, the
 * muted 「這一欄內容太大，無法預覽」 for an omitted one (M13), or a dialogue.
 */
export function PreviewContentView({ content, sample, testId }: PreviewContentViewProps) {
  const { t } = useTranslation("taskNew");
  if (content.kind === "dialogue") {
    return <DialogueThread turns={content.turns} hidden={content.hidden} />;
  }
  const shown = (): SampleContentValue => {
    switch (content.kind) {
      case "sample":
        return { kind: "text", text: sample };
      case "text":
        return { kind: "text", text: content.truncated ? `${content.text}…` : content.text };
      case "empty":
        return { kind: "empty" };
      case "omitted":
        return { kind: "omitted", note: t("labelConfig.preview.omitted") };
    }
  };
  return <SampleContent content={shown()} testId={testId} />;
}
