import { Eye, EyeOff, Lock, type LucideIcon } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Props of {@link PasswordInput}; every native input attribute but `type` is passed through. */
export interface PasswordInputProps extends Omit<ComponentProps<"input">, "type"> {
  /** Disables the field and its show/hide toggle together. */
  disabled?: boolean;
  /** The toggle's name while the value is hidden; the sign-in page's 「顯示密碼」 when omitted. */
  showLabel?: string;
  /** The toggle's name while the value is shown; the sign-in page's 「隱藏密碼」 when omitted. */
  hideLabel?: string;
  /** The decorative leading icon; Lucide `Lock` when omitted. */
  icon?: LucideIcon;
}

/**
 * A password field with a leading icon and a show/hide toggle (design/system
 * Password Eye Toggle). Hidden by default; the toggle's name follows its
 * state and the interface language, and switching the language keeps the
 * state (spec 01-01 §用 Email 與密碼登入 第 17–20 條, spec 01-02 §填寫與送出
 * 第 16–19 條). Each field keeps its own state, so two of them toggle apart.
 * Shared by the sign-in pages and the profile settings page, two features,
 * so it lives in components/ (frontend-agent-rules F5).
 */
export function PasswordInput({
  className,
  disabled = false,
  showLabel,
  hideLabel,
  icon: LeadingIcon = Lock,
  ...props
}: PasswordInputProps) {
  const { t } = useTranslation("auth");
  const [visible, setVisible] = useState(false);
  const ToggleIcon = visible ? Eye : EyeOff;
  const name = visible
    ? (hideLabel ?? t("login.hidePassword"))
    : (showLabel ?? t("login.showPassword"));

  return (
    <div className="relative">
      <LeadingIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type={visible ? "text" : "password"}
        disabled={disabled}
        className={cn("pr-10 pl-10", className)}
        {...props}
      />
      <button
        type="button"
        disabled={disabled}
        aria-label={name}
        onClick={() => {
          setVisible((current) => !current);
        }}
        className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-(--radius-sm) text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed"
      >
        <ToggleIcon aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}
