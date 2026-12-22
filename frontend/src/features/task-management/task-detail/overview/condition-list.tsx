import { Check, Circle, Info, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

/** Where one condition stands. */
export type ConditionStatus = "met" | "unmet" | "reminder";

/** One condition row; its texts come translated from the caller. */
export interface ConditionItem {
  /** The row's id in the page, for the `aria-describedby` of a button it disables. */
  id: string;
  /** Where it stands. */
  status: ConditionStatus;
  /** What is required. */
  label: string;
  /** The current value. */
  value: string;
}

/** One titled group of conditions. */
export interface ConditionGroup {
  /** The group's title, translated. */
  title: string;
  /** Its rows. */
  items: readonly ConditionItem[];
}

/** Props of {@link ConditionList}. */
export interface ConditionListProps {
  /** The groups, in order. */
  groups: readonly ConditionGroup[];
}

const ICONS: Record<ConditionStatus, LucideIcon> = { met: Check, unmet: Circle, reminder: Info };

/** Met is the success colour, not met the muted one (never an error cross), a reminder the warning one. */
const TONES: Record<ConditionStatus, string> = {
  met: "text-success",
  unmet: "text-muted-foreground",
  reminder: "text-warning",
};

/**
 * The next-step card's conditions (ui-design §元件樹 ConditionList; spec 03-03
 * §概覽 第 15–17 條): each row has an icon hidden from assistive technology,
 * the visible status word, the condition and its current value. Each row has
 * an id, so a disabled button can name the rows that are not met. The rows
 * come from `nextStepConditions`.
 */
export function ConditionList({ groups }: ConditionListProps) {
  const { t } = useTranslation("taskDetail");

  return (
    <div className="flex flex-col gap-2.5 text-(length:--text-meta) tabular-nums">
      {groups.map((group) => (
        <div key={group.title}>
          <p
            data-testid="condition-group-title"
            className="mb-(--space-xs) font-semibold text-foreground"
          >
            {group.title}
          </p>
          <ul className="flex flex-col gap-(--space-xs)">
            {group.items.map((item) => {
              const Icon = ICONS[item.status];
              return (
                <li
                  key={item.id}
                  id={item.id}
                  data-status={item.status}
                  className="text-muted-foreground"
                >
                  <Icon
                    aria-hidden="true"
                    className={cn("inline size-3.5 align-[-2px]", TONES[item.status])}
                  />{" "}
                  <span
                    data-testid="condition-status"
                    className={cn("font-semibold", TONES[item.status])}
                  >
                    {t(`overview.conditions.status.${item.status}`)}
                  </span>{" "}
                  <span data-testid="condition-label" className="text-foreground">
                    {item.label}
                  </span>{" "}
                  <span data-testid="condition-value">{item.value}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
