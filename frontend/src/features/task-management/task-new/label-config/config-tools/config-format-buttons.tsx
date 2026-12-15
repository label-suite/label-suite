import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import type { ConfigFormat } from "../config-document";

/** Props of {@link ConfigFormatButtons}. */
export interface ConfigFormatButtonsProps {
  /** The format shown. */
  format: ConfigFormat;
  /** False while the editor holds unsaved changes or a failed save (S170). */
  canSwitch: boolean;
  /** A format button was pressed while switching is possible. */
  onFormat: (format: ConfigFormat) => void;
}

const FORMATS: readonly { format: ConfigFormat; label: string }[] = [
  { format: "yaml", label: "YAML" },
  { format: "json", label: "JSON" },
];

/**
 * The 「YAML」「JSON」 buttons by the editor's 「Code」 heading (ui-design
 * §設定檔工具卡 第 3 點): the current one bold with `aria-pressed="true"`.
 * While the format cannot switch, both stay focusable with
 * `aria-disabled="true"`, the button's disabled look, and a description
 * pointing at 「請先儲存 Code 內容」 (clarification Q22).
 */
export function ConfigFormatButtons({ format, canSwitch, onFormat }: ConfigFormatButtonsProps) {
  const { t } = useTranslation("taskNew");
  const reasonId = useId();
  return (
    <div className="flex items-center gap-1.5">
      {FORMATS.map((entry) => {
        const pressed = entry.format === format;
        return (
          <Button
            key={entry.format}
            type="button"
            variant="ghost"
            size="xs"
            aria-pressed={pressed}
            aria-disabled={canSwitch ? undefined : true}
            aria-describedby={canSwitch ? undefined : reasonId}
            className={pressed ? "font-bold" : "font-medium"}
            onClick={() => {
              if (canSwitch && !pressed) onFormat(entry.format);
            }}
          >
            {entry.label}
          </Button>
        );
      })}
      <span id={reasonId} hidden>
        {t("labelConfig.blocker.saveFirst")}
      </span>
    </div>
  );
}
