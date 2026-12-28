import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { UploadWaitNote } from "../dataset-classification/upload-wait-note";
import type { TaskNewStep } from "./wizard-steps";

/** Props of {@link WizardActionBar}. */
export interface WizardActionBarProps {
  /** The current step; the first has no Back, the last creates the task. */
  step: TaskNewStep;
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
 * 「取消」 on the left; 「上一步」 (from the second step) and 「下一步」 on the right.
 * A Next that may not be pressed is natively `disabled`, so neither the mouse
 * nor the keyboard reaches it. On the last step it reads 「建立任務」 without the
 * arrow; while a creation is out it is Button's `loading` 「建立中…」 (M1),
 * and 「上一步」「取消」 are `aria-disabled` (Q14 U2), and the buttons have what to
 * expect above them (ui-design N17, W10).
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
  const creates = step === "guidelines";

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
      <div
        className={cn("flex flex-col md:items-end", submitting && "gap-(--space-sm) max-md:w-full")}
      >
        {creates ? <UploadWaitNote waiting={submitting} /> : null}
        <div className="flex flex-wrap items-center gap-(--space-sm)">
          {step !== "basicInfo" ? (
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
            {creates
              ? submitting
                ? t("create.submitting")
                : t("create.submit")
              : t("actions.next")}
            {creates ? null : <ChevronRight aria-hidden="true" />}
          </Button>
        </div>
      </div>
    </div>
  );
}
