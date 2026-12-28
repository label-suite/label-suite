import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Accordion } from "@/components/ui/accordion";

import type { ChosenOutputType } from "../step-two-state";
import type { PanelProblems } from "./field-a11y";
import { ItemPairNamesCard, type ItemPairNamesCardProps } from "./item-pair-names-card";
import { TaxonomyRowWrapContext } from "./taxonomy-row-layout";
import { OutputTypePanel } from "./output-type-panel";

/** Props of {@link LabelSettingsPanel}. */
export interface LabelSettingsPanelProps {
  /** The chosen output types, in tick order. */
  chosen: readonly ChosenOutputType[];
  /** Sets one key of one output type's settings. */
  onChange: (outputType: string, key: string, value: unknown) => void;
  /** The settings' problems: each is told under its field, the first also in the footer. */
  problems: PanelProblems;
  /** The blocker line, below the panels. */
  footer: ReactNode;
  /**
   * The item-name card above the panels; null (the default) for an input
   * type whose `itemNameFallbacks` is null, which has no card.
   */
  itemNames?: ItemPairNamesCardProps | null;
  /**
   * Lets label tree rows wrap in a narrow panel (task-settings-edit review
   * finding 3); New Task leaves it off and keeps one-line rows.
   */
  wrapTreeRows?: boolean;
}

/**
 * The type a `relation_triples` panel depends on: a chosen `entity_spans`
 * type (ui-design §設定面板; design D2 reads the interaction, not the key).
 */
function dependencyOf(type: ChosenOutputType, chosen: readonly ChosenOutputType[]): string | null {
  if (type.declaration.preview !== "relation_triples") return null;
  return chosen.find((other) => other.declaration.preview === "entity_spans")?.name ?? null;
}

/**
 * 「標記設定」 (ui-design §設定面板): one panel per chosen output type in tick
 * order. With two or fewer every panel starts open; with three or more only
 * the first does (S71). Panels open independently; which are open is not
 * kept, so it is worked out again on every visit.
 */
export function LabelSettingsPanel({
  chosen,
  onChange,
  problems,
  footer,
  itemNames = null,
  wrapTreeRows = false,
}: LabelSettingsPanelProps) {
  const { t } = useTranslation("taskNew");
  const open =
    chosen.length <= 2
      ? chosen.map((type) => type.key)
      : chosen.slice(0, 1).map((type) => type.key);

  return (
    <section aria-labelledby="label-settings-title" className="flex min-w-0 flex-col gap-1.5">
      <h3
        id="label-settings-title"
        className="text-(length:--text-meta) leading-(--leading-body-zh) font-semibold text-foreground"
      >
        {t("labelConfig.settingsTitle")}
      </h3>
      <div className="flex flex-col gap-(--space-md)">
        {itemNames === null ? null : <ItemPairNamesCard {...itemNames} />}
        <TaxonomyRowWrapContext value={wrapTreeRows}>
          <Accordion defaultValue={open}>
            {chosen.map((type) => (
              <OutputTypePanel
                key={type.key}
                type={type}
                dependsOn={dependencyOf(type, chosen)}
                onChange={(key, value) => {
                  onChange(type.key, key, value);
                }}
                problems={problems}
              />
            ))}
          </Accordion>
        </TaxonomyRowWrapContext>
        {footer}
      </div>
    </section>
  );
}
