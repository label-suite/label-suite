import { Check, Circle, Info, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { ConditionLink, type ConditionTravel } from "./condition-link";

/** Where one condition stands. */
export type ConditionStatus = "met" | "unmet" | "reminder";

/** The button a row can end with. */
export interface ConditionAction {
  /** The button's id in the page. */
  id: string;
  /** Its name, translated. */
  label: string;
}

/** Where a condition can be dealt with: a section of the settings, or a tab. */
export type ConditionPlace = "basic" | "sampling" | "review" | "members" | "progress";

/** The link a row can end with. */
export interface ConditionTarget {
  /** Where it goes. */
  to: ConditionPlace;
  /** Its name, translated. */
  label: string;
}

/** One condition row; its texts come translated from the caller. */
export interface ConditionItem {
  /** The row's id in the page, for the `aria-describedby` of a button it disables. */
  id: string;
  /** Where it stands. */
  status: ConditionStatus;
  /** What is required. */
  label: string;
  /** The current value; none for a met condition that has nothing more to say. */
  value?: string;
  /** What can be done about it, right there; such a row has no link. */
  action?: ConditionAction;
  /** Where it can be dealt with, on another page of the task. */
  link?: ConditionTarget;
}

/** Which group it is, so a button can name the ones it needs. */
export type ConditionGroupKey = "thisAction" | "both" | "startOfficial" | "addRound" | "reminder";

/** One titled group of conditions. */
export interface ConditionGroup {
  /** Which group it is. */
  key: ConditionGroupKey;
  /** The group's title, translated. */
  title: string;
  /** Its rows. */
  items: readonly ConditionItem[];
}

/** Props of {@link ConditionList}. */
export interface ConditionListProps {
  /** The groups, in order. */
  groups: readonly ConditionGroup[];
  /** Whether a row's button can be pressed, is being sent, or waits for something else. */
  actionState?: "ready" | "busy" | "disabled";
  /** A row's button was pressed. */
  onAction?: () => void;
  /** How the rows' links travel; without it no row has one. */
  travel?: ConditionTravel;
}

const ICONS: Record<ConditionStatus, LucideIcon> = { met: Check, unmet: Circle, reminder: Info };

/** Met is the success colour, not met the muted one (never an error cross), a reminder the warning one. */
const TONES: Record<ConditionStatus, string> = {
  met: "text-success",
  unmet: "text-muted-foreground",
  reminder: "text-warning",
};

/** Props of {@link ConditionRow}. */
interface ConditionRowProps extends Omit<ConditionListProps, "groups"> {
  /** The row. */
  item: ConditionItem;
}

/** One row. Its id is on the text alone: neither a link nor a button is part of a description. */
function ConditionRow({ item, actionState = "ready", onAction, travel }: ConditionRowProps) {
  const { t } = useTranslation("taskDetail");
  const Icon = ICONS[item.status];
  return (
    <li data-status={item.status} className="text-muted-foreground">
      <span id={item.id}>
        <Icon
          aria-hidden="true"
          className={cn("inline size-3.5 align-[-2px]", TONES[item.status])}
        />{" "}
        <span data-testid="condition-status" className={cn("font-semibold", TONES[item.status])}>
          {t(`overview.conditions.status.${item.status}`)}
        </span>{" "}
        <span data-testid="condition-label" className="text-foreground">
          {item.label}
        </span>
        {item.value === undefined ? null : (
          <>
            {" "}
            <span data-testid="condition-value">{item.value}</span>
          </>
        )}
      </span>
      {item.link === undefined || travel === undefined ? null : (
        <>
          {" "}
          <ConditionLink target={item.link} travel={travel} />
        </>
      )}
      {item.action === undefined ? null : (
        <>
          {" "}
          <Button
            id={item.action.id}
            type="button"
            variant="outline"
            loading={actionState === "busy"}
            disabled={actionState === "disabled"}
            onClick={onAction}
            className="max-[640px]:mt-(--space-xs) max-[640px]:flex max-[640px]:w-fit"
          >
            {item.action.label}
          </Button>
        </>
      )}
    </li>
  );
}

/**
 * The next-step card's conditions (ui-design §元件樹 ConditionList; spec 03-03
 * §概覽 第 15–17 條): each row has an icon hidden from assistive technology,
 * the visible status word, the condition and its current value, and may end
 * with a link or a button. Each row has an id, so a disabled button can name the rows
 * that are not met. The rows come from `nextStepConditions`.
 */
export function ConditionList({ groups, ...ends }: ConditionListProps) {
  return (
    <div className="flex flex-col gap-2.5 text-(length:--text-meta) leading-(--leading-body-zh) tabular-nums">
      {groups.map((group) => (
        <div key={group.key}>
          <p
            data-testid="condition-group-title"
            className="mb-(--space-xs) font-semibold text-foreground"
          >
            {group.title}
          </p>
          <ul className="flex flex-col gap-(--space-xs)">
            {group.items.map((item) => (
              <ConditionRow key={item.id} item={item} {...ends} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
