import { useRef, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import type { NamedOutputType } from "./config-error-text";
import { readConfigFile, type UploadResult } from "./read-config-file";

/** Props of {@link TemplateRow}. */
export interface TemplateRowProps {
  /** The chosen output types, in tick order; one template button each. */
  types: readonly NamedOutputType[];
  /** The largest config file read, in bytes. */
  maxFileBytes: number;
  /** A template button was pressed. */
  onTemplate: (key: string) => void;
  /** An upload was read, or refused. */
  onUpload: (result: UploadResult) => void;
}

const PILL = "rounded-full font-medium";

/**
 * The tool card's first row (ui-design §設定檔工具卡 第 1 點): the title on the
 * left, then one 「套用預設範本：{name}」 per chosen type and the upload button,
 * wrapping when there is no room. The file input stays hidden behind the
 * upload button.
 */
export function TemplateRow({ types, maxFileBytes, onTemplate, onUpload }: TemplateRowProps) {
  const { t } = useTranslation("taskNew");
  const input = useRef<HTMLInputElement>(null);

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file !== undefined) onUpload(await readConfigFile(file, maxFileBytes));
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-(--space-md) gap-y-(--space-sm)">
      <p className="text-(length:--text-label) font-semibold tracking-wide text-muted-foreground uppercase">
        {t("labelConfig.configTools.title")}
      </p>
      <div className="flex flex-wrap items-center gap-(--space-sm)">
        {types.map((type) => (
          <Button
            key={type.key}
            type="button"
            variant="neutral-outline"
            size="xs"
            className={PILL}
            onClick={() => {
              onTemplate(type.key);
            }}
          >
            {t("labelConfig.configTools.template", { name: type.name })}
          </Button>
        ))}
        <Button
          type="button"
          variant="neutral-outline"
          size="xs"
          className={PILL}
          onClick={() => input.current?.click()}
        >
          {t("labelConfig.configTools.upload")}
        </Button>
        <input
          ref={input}
          type="file"
          hidden
          aria-hidden="true"
          tabIndex={-1}
          accept=".yaml,.yml,.json,application/json,text/yaml,text/x-yaml"
          onChange={(event) => {
            void choose(event);
          }}
        />
      </div>
    </div>
  );
}
