import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";

import { guardLink } from "../guard-link";
import { LOGIN_PATH } from "../paths";

/** Props of {@link BackToLoginLink}. */
export interface BackToLoginLinkProps {
  /** The visible text, already translated (「返回登入」). */
  label: string;
  /** A request is in flight: the link leaves the tab order and does nothing. */
  frozen: boolean;
}

/**
 * The 「返回登入」 row under the forgot-password and set-password forms
 * (prototype `.back-row`; reset-password ui-design §元件樹): a centred link to
 * the sign-in page led by a decorative ArrowLeft, never an arrow character
 * (brand.md). An ordinary forward navigation that keeps the history entry.
 */
export function BackToLoginLink({ label, frozen }: BackToLoginLinkProps) {
  return (
    <p className="text-center text-(length:--text-caption)">
      <Link
        to={LOGIN_PATH}
        data-testid="back-to-login-link"
        className="inline-flex items-center gap-(--space-xs) rounded-(--radius-sm) font-medium text-primary outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
        {...guardLink(frozen)}
      >
        <ArrowLeft aria-hidden="true" className="size-3.5 shrink-0" />
        {label}
      </Link>
    </p>
  );
}
