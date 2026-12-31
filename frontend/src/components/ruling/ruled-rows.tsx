import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Whose answer a settled item has, and who took it. */
export type RulingBasis =
  | "arbitration_annotator"
  | "arbitration_reviewer"
  | "leader_annotator_no_arbiter"
  | "leader_reviewer_no_arbiter"
  | "leader_annotator_arbiters_involved"
  | "leader_reviewer_arbiters_involved"
  | "exception_annotator"
  | "exception_reviewer"
  | "exception_custom";

/** What became of one item. */
export interface RuledRow {
  /** Which item it is: its output type, and which one of it when that may be told. */
  name: ReactNode;
  /** What holds now; null while it is left to the project leader. */
  value: ReactNode | null;
  /** What that rests on; null for one that has no answer. */
  basis: RulingBasis | null;
}

/** Props of {@link RuledRows}. */
export interface RuledRowsProps {
  /** The items, in the order they were ruled on. */
  rows: readonly RuledRow[];
}

/**
 * What a unit was ruled to, item by item (spec 04-02 §仲裁版面 第 21 條): what
 * holds and what that rests on, or that the project leader still has to settle
 * it. Whoever may open the unit reads the very same.
 */
export function RuledRows({ rows }: RuledRowsProps) {
  const { t } = useTranslation("common");
  return (
    <ul className="min-w-0">
      {rows.map(({ name, value, basis }, index) => (
        <li
          key={index}
          data-testid={value === null ? "ws-arbitration-awaiting" : "ws-arbitration-finalized"}
          className="min-w-0 border-t border-border py-2.5 text-(length:--text-label) [overflow-wrap:anywhere] whitespace-pre-line"
        >
          {name}
          {t("ruling.colon")}
          {value ?? t("ruling.awaiting")}
          {basis === null ? null : t("ruling.resting", { basis: t(`ruling.basis.${basis}`) })}
        </li>
      ))}
    </ul>
  );
}
