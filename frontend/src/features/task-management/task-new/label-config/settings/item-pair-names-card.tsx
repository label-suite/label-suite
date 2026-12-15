import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Props of {@link ItemPairNamesCard}. */
export interface ItemPairNamesCardProps {
  /** The names as typed, one per input field. */
  names: readonly string[];
  /** A name was typed. */
  onChange: (index: number, name: string) => void;
}

/**
 * 「項目對名稱」 (ui-design §項目對名稱卡; spec task-label-config 「項目對名稱」):
 * above the panels for an input type with item names, framed like a panel
 * (the Card surface without its shadow and padding) but with no chevron and a
 * title row that is not a button. One box per name;
 * a blank box stays blank and the preview falls back to the default title.
 */
export function ItemPairNamesCard({ names, onChange }: ItemPairNamesCardProps) {
  const { t } = useTranslation("taskNew");
  return (
    <Card
      role="region"
      aria-labelledby="item-pair-labels-title"
      data-testid="item-pair-labels-card"
      className="gap-0 overflow-hidden rounded-(--radius-md) py-0 shadow-none"
    >
      <h4
        id="item-pair-labels-title"
        className="border-b border-border bg-surface-subtle px-(--space-md) py-3 text-(length:--text-caption) font-semibold text-foreground"
      >
        {t("labelConfig.itemPair.title")}
      </h4>
      <div className="flex flex-col gap-(--space-md) p-(--space-md)">
        {names.map((name, index) => {
          const id = `item-pair-label-input-${String(index + 1)}`;
          return (
            <div key={id} className="flex flex-col gap-(--space-xs)">
              <Label
                htmlFor={id}
                className="text-(length:--text-label) font-medium text-foreground"
              >
                {index === 0 ? t("labelConfig.itemPair.first") : t("labelConfig.itemPair.second")}
              </Label>
              <Input
                id={id}
                data-testid={id}
                value={name}
                className="h-9"
                onChange={(event) => {
                  onChange(index, event.target.value);
                }}
              />
            </div>
          );
        })}
      </div>
    </Card>
  );
}
