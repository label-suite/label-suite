import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { StepCard, type StepCardProps } from "../basic-info-card";
import { ConfigToolsCard, type ConfigToolsCardProps } from "./config-tools/config-tools-card";
import type { PreviewPrefill } from "./draft-preview";
import type { PreviewRecord } from "./preview-text";
import { LabelConfigWorkspace } from "./label-config-workspace";
import { PrefillStatus } from "./prefill-status";
import type { PrefillStatus as PrefillState } from "./prefill/prefill-state";
import { LabelPreviewPanel } from "./preview/label-preview-panel";
import type { ItemPairNamesCardProps } from "./settings/item-pair-names-card";
import { LabelSettingsPanel } from "./settings/label-settings-panel";
import { StepTwoBlocker } from "./settings/step-two-blocker";
import type { StepTwoConditions } from "./step-two-conditions";
import type { ChosenOutputType } from "./step-two-state";

const BLOCKER_ID = "step-two-blocker";
const IDLE = { status: "idle", progress: 0 } as const;

/** Props of {@link StepTwoCard}. */
export interface StepTwoCardProps {
  /** The card title's `h2`, focused when step two is entered. */
  titleRef?: StepCardProps["titleRef"];
  /** The chosen output types, in tick order. */
  chosen: readonly ChosenOutputType[];
  /** The leave conditions and the first problem. */
  conditions: StepTwoConditions;
  /** The dataset's first record; null before any dataset. */
  record: PreviewRecord | null;
  /** The chosen input type's field count. */
  inputFieldCount: number;
  /** Sets one key of one output type's settings. */
  onChange: (outputType: string, key: string, value: unknown) => void;
  /** The item-name card; null (the default) for an input type without item names. */
  itemNames?: ItemPairNamesCardProps | null;
  /** The dataset prefill's status and progress; idle when absent. */
  prefill?: { status: PrefillState; progress: number };
  /** What the previews start from after a prefill; absent, the defaults. */
  previewPrefill?: PreviewPrefill;
  /** The config tool card under the columns; null (the default) leaves it out. */
  configTools?: ConfigToolsCardProps | null;
}

/**
 * Step two's card 「標記設定檔」 (ui-design §第二步各區塊): the two-column
 * workspace of settings and preview, the blocker line below the panels, and
 * the dataset prefill's line under the title, and the config tool card under
 * the columns. While the prefill reads, the workspace and the tool card are
 * inert and faded so nothing typed is overwritten (Q25).
 */
export function StepTwoCard({
  titleRef,
  chosen,
  conditions,
  record,
  inputFieldCount,
  onChange,
  itemNames = null,
  prefill = IDLE,
  previewPrefill,
  configTools = null,
}: StepTwoCardProps) {
  const { t, i18n } = useTranslation("taskNew");
  const reading = prefill.status === "reading";
  return (
    <StepCard title={t("cards.labelConfig")} titleRef={titleRef}>
      <PrefillStatus status={prefill.status} progress={prefill.progress} />
      <div
        inert={reading}
        data-testid="step-two-body"
        className={cn(
          "flex flex-col gap-(--space-md)",
          reading && "opacity-60 motion-safe:transition-opacity",
        )}
      >
        <LabelConfigWorkspace
          settings={
            <LabelSettingsPanel
              chosen={chosen}
              onChange={onChange}
              itemNames={itemNames}
              problems={{
                first: conditions.problem,
                all: conditions.problems,
                blockerId: BLOCKER_ID,
              }}
              footer={<StepTwoBlocker id={BLOCKER_ID} reason={conditions.reason} chosen={chosen} />}
            />
          }
          preview={
            <LabelPreviewPanel
              chosen={chosen}
              record={record}
              inputFieldCount={inputFieldCount}
              locale={i18n.language}
              itemNames={itemNames?.names ?? []}
              prefill={previewPrefill}
            />
          }
        />
        {configTools === null ? null : <ConfigToolsCard {...configTools} />}
      </div>
    </StepCard>
  );
}
