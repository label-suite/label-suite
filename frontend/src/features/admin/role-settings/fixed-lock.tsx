import { Lock } from "lucide-react";
import { useTranslation } from "react-i18next";

/** Props of {@link FixedLock}. */
export interface FixedLockProps {
  /** The fixed cell's value: on reads 「固定開啟」, off 「固定關閉」. */
  allowed: boolean;
}

/**
 * The lock of a fixed cell (role-settings ui-design §元件樹 FixedLock; spec
 * 06-02 §固定格不能改 第 2 條, Q21): a Lucide Lock as an image whose name and
 * mouse hint say which way the cell is fixed, chosen by the cell's value
 * (clarification P2). Native `title` rather than tooltip.md: that one is a
 * field label's help trigger, a different structure.
 */
export function FixedLock({ allowed }: FixedLockProps) {
  const { t } = useTranslation("admin");
  const label = t(allowed ? "roleSettings.matrix.fixedOn" : "roleSettings.matrix.fixedOff");

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-fixed-lock=""
      className="inline-flex shrink-0 text-muted-foreground"
    >
      <Lock aria-hidden="true" className="size-3" />
    </span>
  );
}
