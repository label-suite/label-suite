import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Textarea } from "@/components/ui/textarea";

import { inputBlocks, outputPrefill } from "../preview-text";
import type { OutputPreviewProps } from "./output-preview-props";
import { prefilledText } from "./prefill-values";
import { PreviewContentView } from "./preview-content";

/** The declaration's two instruction texts (in field order) and its length limit. */
function freeTextSettings(props: OutputPreviewProps) {
  const { fields } = props.type.declaration;
  const { settings } = props.type;
  const texts = fields.filter((field) => field.kind === "text").map((field) => settings[field.key]);
  const limitKey = fields.find((field) => field.kind === "number")?.key;
  const limit = limitKey === undefined ? undefined : settings[limitKey];
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    input: text(texts[0]),
    output: text(texts[1]),
    maxLength: typeof limit === "number" && limit > 0 ? limit : null,
  };
}

/**
 * The free text preview (ui-design §八種預覽互動「自由文字」), top to bottom:
 * the input instruction as a heading, the input card, the response
 * instruction, the answer box and its count. The headings are the creator's
 * words, never column names (S122), and a cleared one stays empty (S155).
 * The input card is left out only beside an `entity_spans` preview, read from
 * the interaction kind (Q18; E6). The answer box starts from the dataset
 * prefill, the Output column matched to free text (S120, Q11); without one it
 * is empty (S121), and when that matched column's value was too large to
 * preview it is empty under the 「無法預覽」 notice (M13).
 */
export function FreeTextPreview(props: OutputPreviewProps) {
  const { t } = useTranslation("taskNew");
  const { t: tc } = useTranslation("answerControls");
  const id = useId();
  const { input, output, maxLength } = freeTextSettings(props);
  const withEntities = props.chosen.some((type) => type.declaration.preview === "entity_spans");
  // Only the Output column matched to free text decides 「無法預覽」 (Q11).
  const omitted = outputPrefill(props.record, props.prefill?.column ?? null).kind === "omitted";
  const [answer, setAnswer] = useState(() =>
    omitted ? "" : (prefilledText(props.prefill?.value) ?? ""),
  );
  const characters = Array.from(answer).length;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <h5
          data-testid="free-text-input-instruction"
          className="min-h-5 text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground"
        >
          {input}
        </h5>
        {withEntities ? null : (
          <div data-testid="free-text-input-content" className="flex flex-col gap-(--space-xs)">
            {inputBlocks(props.record).map((block, index) => (
              <PreviewContentView
                key={index}
                content={block.content}
                sample={t("labelConfig.preview.freeTextSample", { name: props.type.name })}
              />
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <h5
          id={`${id}-output`}
          data-testid="free-text-output-instruction"
          className="min-h-5 text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground"
        >
          {output}
        </h5>
        {omitted ? (
          <p className="text-(length:--text-meta) text-muted-foreground">
            {t("labelConfig.preview.omitted")}
          </p>
        ) : null}
        <div data-testid="free-text-response-area" className="flex flex-col gap-3.25">
          <Textarea
            className="border-[1.5px] px-3 py-2.5"
            data-testid="generation-answer-input"
            aria-labelledby={`${id}-output`}
            placeholder={tc("answerPlaceholder")}
            value={props.bypassed === true ? "" : answer}
            disabled={props.bypassed === true}
            onChange={(event) => {
              // The limit counts characters (code points), as the checker does, not UTF-16 units.
              const typed = Array.from(event.target.value);
              setAnswer(
                maxLength === null ? event.target.value : typed.slice(0, maxLength).join(""),
              );
            }}
          />
          <span className="self-end text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground">
            {maxLength === null
              ? String(characters)
              : tc("count", { count: characters, max: maxLength })}
          </span>
        </div>
      </div>
    </div>
  );
}
