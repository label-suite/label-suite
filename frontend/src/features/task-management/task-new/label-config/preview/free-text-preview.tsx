import { useState } from "react";
import { useTranslation } from "react-i18next";

import { instructionSettings, numberSetting } from "@/components/answer-controls/answer-settings";
import { FreeTextControl } from "@/components/answer-controls/free-text-control";

import { inputBlocks, outputPrefill } from "../preview-text";
import type { OutputPreviewProps } from "./output-preview-props";
import { prefilledText } from "./prefill-values";
import { PreviewContentView } from "./preview-content";

/**
 * The free text preview (ui-design §八種預覽互動「自由文字」). The input card is
 * left out only beside an `entity_spans` preview, read from the interaction
 * kind (Q18; E6). The answer box starts from the dataset prefill, the Output
 * column matched to free text (S120, Q11); without one it is empty (S121), and
 * when that matched column's value was too large to preview it is empty under
 * the 「無法預覽」 notice (M13). The answer is trial state.
 */
export function FreeTextPreview(props: OutputPreviewProps) {
  const { t } = useTranslation("taskNew");
  const { fields } = props.type.declaration;
  const limit = numberSetting(fields, props.type.settings);
  const withEntities = props.chosen.some((type) => type.declaration.preview === "entity_spans");
  // Only the Output column matched to free text decides 「無法預覽」 (Q11).
  const omitted = outputPrefill(props.record, props.prefill?.column ?? null).kind === "omitted";
  const [answer, setAnswer] = useState(() =>
    omitted ? "" : (prefilledText(props.prefill?.value) ?? ""),
  );

  return (
    <FreeTextControl
      instructions={instructionSettings(fields, props.type.settings)}
      content={
        withEntities ? null : (
          <div data-testid="free-text-input-content" className="flex flex-col gap-(--space-xs)">
            {inputBlocks(props.record).map((block, index) => (
              <PreviewContentView
                key={index}
                content={block.content}
                sample={t("labelConfig.preview.freeTextSample", { name: props.type.name })}
              />
            ))}
          </div>
        )
      }
      value={props.bypassed === true ? "" : answer}
      onChange={setAnswer}
      maxLength={limit > 0 ? limit : null}
      notice={
        omitted ? (
          <p className="text-(length:--text-meta) text-muted-foreground">
            {t("labelConfig.preview.omitted")}
          </p>
        ) : null
      }
      disabled={props.bypassed === true}
    />
  );
}
