import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/** Props of {@link WizardActionBar}. */
export interface WizardActionBarProps {
  /** The current step, 1-based; step one has no Back. */
  step: number;
  /** 「下一步」 may be pressed. */
  canProceed: boolean;
  /** 「取消」 was pressed. */
  onCancel: () => void;
  /** 「上一步」 was pressed. */
  onBack: () => void;
  /** 「下一步」 was pressed. */
  onNext: () => void;
}

/**
 * The action bar (ui-design §操作列; spec S02): 「取消」 on the left; 「上一步」
 * (from step two) and 「下一步」 on the right. A Next that may not be pressed
 * is natively `disabled`, so neither the mouse nor the keyboard reaches it.
 */
export function WizardActionBar({
  step,
  canProceed,
  onCancel,
  onBack,
  onNext,
}: WizardActionBarProps) {
  const { t } = useTranslation("taskNew");

  return (
    <div className="flex flex-wrap items-center justify-between gap-(--space-sm) rounded-lg border border-border bg-card p-(--space-md)">
      <Button type="button" variant="ghost" className="text-primary" onClick={onCancel}>
        {t("actions.cancel")}
      </Button>
      <div className="flex flex-wrap items-center gap-(--space-sm)">
        {step > 1 ? (
          <Button type="button" variant="outline" onClick={onBack}>
            <ChevronLeft aria-hidden="true" />
            {t("actions.back")}
          </Button>
        ) : null}
        <Button type="button" variant="cta" disabled={!canProceed} onClick={onNext}>
          {t("actions.next")}
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
