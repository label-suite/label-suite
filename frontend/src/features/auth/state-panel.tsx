import { Check, CircleAlert, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";

import { cn } from "@/lib/utils";

/** The two variants of design/system State Panel. */
export type StatePanelVariant = "success" | "error";

/** The panel's one action: a link to another page. */
export interface StatePanelAction {
  /** The visible text, already translated. */
  label: string;
  /** Where the link goes. */
  to: string;
  /** Replace the current history entry instead of adding one. */
  replace?: boolean;
  /** The prototype's data-testid, where the page's prototype gives one. */
  testId?: string;
  /** A decorative icon before the text (ArrowLeft on 「返回登入」); left out, none is drawn. */
  icon?: LucideIcon;
}

/** Props of {@link StatePanel}. */
export interface StatePanelProps {
  /** Success (a polite status) or error (an alert). */
  variant: StatePanelVariant;
  /** The panel's main line, already translated. */
  title: string;
  /** A second, quieter line; left out, none is drawn. */
  description?: string;
  /** One link below the text; left out, none is drawn. */
  action?: StatePanelAction;
}

/** Per variant: the role it is announced with, its icon and its colours. */
const VARIANTS = {
  success: {
    role: "status",
    Icon: Check,
    panel: "border-success-border bg-success-bg",
    icon: "bg-success-border text-success",
    title: "text-success",
    action:
      "font-medium text-primary hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50",
  },
  error: {
    role: "alert",
    Icon: CircleAlert,
    panel: "border-error-border bg-error-bg",
    icon: "bg-error-border text-error",
    title: "text-error",
    action:
      "inline-flex h-9.5 items-center justify-center border border-error-border bg-card px-(--space-lg) font-medium text-error transition-colors duration-(--dur-fast) ease-(--ease-standard) hover:border-error hover:bg-error-bg focus-visible:ring-[3px] focus-visible:ring-error/50 motion-reduce:transition-none",
  },
} as const;

/**
 * The account pages' State Panel (design/system/components/state-panel.md):
 * it replaces the card's content once the outcome is known. A round icon, a
 * line in the variant's colour, an optional quieter line and an optional
 * link, which may lead with a decorative icon. The success variant is announced politely; the error variant as an
 * alert. It never takes focus itself.
 */
export function StatePanel({ variant, title, description, action }: StatePanelProps) {
  const look = VARIANTS[variant];
  return (
    <section
      role={look.role}
      aria-live={variant === "success" ? "polite" : undefined}
      data-variant={variant}
      className={cn(
        "flex flex-col items-center gap-(--space-md) rounded-(--radius-md) border px-(--space-lg) py-(--space-md) text-center text-(length:--text-caption)",
        look.panel,
      )}
    >
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-(--radius-full)",
          look.icon,
        )}
      >
        <look.Icon aria-hidden="true" className="size-5" />
      </span>
      <p className={cn("leading-relaxed", look.title)}>{title}</p>
      {description === undefined ? null : (
        <p className="leading-relaxed text-muted-foreground">{description}</p>
      )}
      {action === undefined ? null : (
        <Link
          to={action.to}
          replace={action.replace}
          data-testid={action.testId}
          className={cn(
            "rounded-(--radius-md) outline-none",
            action.icon === undefined ? null : "inline-flex items-center gap-(--space-xs)",
            look.action,
          )}
        >
          {action.icon === undefined ? null : (
            <action.icon aria-hidden="true" className="size-3.5" />
          )}
          {action.label}
        </Link>
      )}
    </section>
  );
}
