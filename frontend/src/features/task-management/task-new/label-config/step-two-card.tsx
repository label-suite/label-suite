import { useTranslation } from "react-i18next";

import { StepCard, type StepCardProps } from "../basic-info-card";
import type { PreviewRecord } from "./preview-text";
import { LabelConfigWorkspace } from "./label-config-workspace";
import { LabelPreviewPanel } from "./preview/label-preview-panel";
import type { ItemPairNamesCardProps } from "./settings/item-pair-names-card";
import { LabelSettingsPanel } from "./settings/label-settings-panel";
import { StepTwoBlocker } from "./settings/step-two-blocker";
import type { StepTwoConditions } from "./step-two-conditions";
import type { ChosenOutputType } from "./step-two-state";

const BLOCKER_ID = "step-two-blocker";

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
}

/**
 * Step two's card 「標記設定檔」 (ui-design §第二步各區塊): the two-column
 * workspace of settings and preview, the blocker line below the panels. The
 * settings file tools card is #761's and is not drawn (M6).
 */
export function StepTwoCard({
  titleRef,
  chosen,
  conditions,
  record,
  inputFieldCount,
  onChange,
  itemNames = null,
}: StepTwoCardProps) {
  const { t, i18n } = useTranslation("taskNew");
  return (
    <StepCard title={t("cards.labelConfig")} titleRef={titleRef}>
      <LabelConfigWorkspace
        settings={
          <LabelSettingsPanel
            chosen={chosen}
            onChange={onChange}
            itemNames={itemNames}
            blocker={{ problem: conditions.problem, blockerId: BLOCKER_ID }}
            footer={<StepTwoBlocker id={BLOCKER_ID} problem={conditions.problem} chosen={chosen} />}
          />
        }
        preview={
          <LabelPreviewPanel
            chosen={chosen}
            record={record}
            inputFieldCount={inputFieldCount}
            locale={i18n.language}
            itemNames={itemNames?.names ?? []}
          />
        }
      />
    </StepCard>
  );
}
