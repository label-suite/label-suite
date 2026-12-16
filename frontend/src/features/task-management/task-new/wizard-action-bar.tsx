import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/** Props of {@link WizardActionBar}. */
export interface WizardActionBarProps {
  /** The current step, 1-based; step one has no Back, step four creates the task. */
  step: number;
  /** 「下一步」 (or 「建立任務」) may be pressed. */
  canProceed: boolean;
  /** A creation is being sent: 「建立中…」, and Back and Cancel do nothing. */
  submitting?: boolean;
  /** 「取消」 was pressed. */
  onCancel: () => void;
  /** 「上一步」 was pressed. */
  onBack: () => void;
  /** 「下一步」 or 「建立任務」 was pressed. */
  onNext: () => void;
}

/**
 * The action bar (ui-design §操作列, §控制項變體與底色; spec S02, S198):
 * 「取消」 on the left; 「上一步」 (from step two) and 「下一步」 on the right.
 * A Next that may not be pressed is natively `disabled`, so neither the mouse
 * nor the keyboard reaches it. On step four it reads 「建立任務」 without the
 * arrow; while a creation is out it is Button's `loading` 「建立中…」 (M1),
 * and 「上一步」「取消」 are `aria-disabled` (Q14 U2).
 */
export function WizardActionBar({
  step,
  canProceed,
  submitting = false,
  onCancel,
  onBack,
  onNext,
}: WizardActionBarProps) {
  const { t } = useTranslation("taskNew");
  const creates = step === 4;

  return (
    <div className="flex flex-wrap items-center justify-between gap-(--space-sm) rounded-lg border border-border bg-card p-(--space-md)">
      <Button
        type="button"
        variant="ghost"
        className="text-primary"
        aria-disabled={submitting ? true : undefined}
        onClick={onCancel}
      >
        {t("actions.cancel")}
      </Button>
      <div className="flex flex-wrap items-center gap-(--space-sm)">
        {step > 1 ? (
          <Button
            type="button"
            variant="outline"
            aria-disabled={submitting ? true : undefined}
            onClick={onBack}
          >
            <ChevronLeft aria-hidden="true" />
            {t("actions.back")}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="cta"
          disabled={!canProceed && !submitting}
          loading={creates && submitting}
          onClick={onNext}
        >
          {creates ? (submitting ? t("create.submitting") : t("create.submit")) : t("actions.next")}
          {creates ? null : <ChevronRight aria-hidden="true" />}
        </Button>
      </div>
    </div>
  );
}
