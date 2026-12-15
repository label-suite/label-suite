import { useTranslation } from "react-i18next";

import { BypassArea } from "./bypass-area";
import { BypassTick } from "./bypass-tick";
import { OUTPUT_PREVIEWS, SELF_BYPASS } from "./output-preview-registry";
import type { OutputPreviewProps } from "./output-preview-props";

/** The shared switch every declaration ends with, 「允許無法判定 (Bypass)」. */
const BYPASS_KEY = "allow_bypass";

/**
 * One output type's preview (ui-design §預覽的共通規則 第 3 條, §無法判定勾選):
 * the type's name as the card title when its declaration says so
 * (`showsPreviewTitle`), then the component its `preview` kind maps to, with
 * the 「無法判定」 tick below it while the panel's switch is on.
 */
export function OutputPreview(props: OutputPreviewProps) {
  const { t } = useTranslation("taskNew");
  const { type } = props;
  const Preview = OUTPUT_PREVIEWS[type.declaration.preview];
  const label = t("labelConfig.bypass.label");
  return (
    <section
      aria-label={type.name}
      data-preview={type.declaration.preview}
      className="flex flex-col gap-(--space-sm)"
    >
      {type.declaration.showsPreviewTitle ? (
        <h4 className="text-(length:--text-caption) font-bold text-foreground">{type.name}</h4>
      ) : null}
      <BypassArea
        enabled={type.settings[BYPASS_KEY] === true}
        selfBypass={SELF_BYPASS.has(type.declaration.preview)}
        toggle={(state) => <BypassTick label={label} {...state} />}
      >
        {(bypassed) => <Preview {...props} bypassed={bypassed} />}
      </BypassArea>
    </section>
  );
}
