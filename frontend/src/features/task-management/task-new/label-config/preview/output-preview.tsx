import { useTranslation } from "react-i18next";

import { BypassTick } from "@/components/answer-controls/bypass-tick";

import { BypassArea } from "./bypass-area";
import { BYPASS_KEY, OUTPUT_PREVIEWS, SELF_BYPASS } from "./output-preview-registry";
import { prefillWhile, type OutputPreviewProps } from "./output-preview-props";

/**
 * One output type's preview (ui-design §預覽的共通規則 第 3 條, §無法判定勾選):
 * the type's name as the card title when its declaration says so
 * (`showsPreviewTitle`), then the component its `preview` kind maps to, with
 * the 「無法判定」 tick below it while the panel's switch is on.
 */
export function OutputPreview(props: OutputPreviewProps) {
  const { t: tc } = useTranslation("answerControls");
  const { type } = props;
  const Preview = OUTPUT_PREVIEWS[type.declaration.preview];
  const label = tc("bypass.label");
  return (
    <section
      aria-label={type.name}
      data-preview={type.declaration.preview}
      className="flex flex-col gap-4.5"
    >
      {type.declaration.showsPreviewTitle ? (
        <h4 className="text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground">
          {type.name}
        </h4>
      ) : null}
      <BypassArea
        enabled={type.settings[BYPASS_KEY] === true}
        selfBypass={SELF_BYPASS.has(type.declaration.preview)}
        toggle={(state) => <BypassTick label={label} {...state} />}
      >
        {(bypassed) => (
          <Preview {...props} bypassed={bypassed} prefill={prefillWhile(props.prefill, bypassed)} />
        )}
      </BypassArea>
    </section>
  );
}
