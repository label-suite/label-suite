import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/** Props of {@link SubmitButton}. */
export interface SubmitButtonProps {
  /** A save is under way: the button is natively disabled and reads 「載入中」. */
  submitting: boolean;
  /** The label while idle. */
  children: ReactNode;
  /** Extra disabling, e.g. an empty required field. */
  disabled?: boolean;
  /** `submit` (the default) submits the enclosing form; `button` calls onClick. */
  type?: "submit" | "button";
  /** Called on a click when `type` is `button`. */
  onClick?: () => void;
}

/**
 * A section's primary button (ui-design.md §狀態管理 送出中與防重複送出): while
 * sending it is natively `disabled`, so mouse and keyboard are both stopped,
 * and shows a spinner with 「載入中」. Full width on narrow screens.
 */
export function SubmitButton({
  submitting,
  children,
  disabled = false,
  type = "submit",
  onClick,
}: SubmitButtonProps) {
  const { t } = useTranslation("profile");

  return (
    <Button
      type={type}
      variant="cta"
      disabled={submitting || disabled}
      onClick={onClick}
      className="w-full font-semibold md:w-auto"
    >
      {submitting ? (
        <>
          <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          {t("loading")}
        </>
      ) : (
        children
      )}
    </Button>
  );
}
