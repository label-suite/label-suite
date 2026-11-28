import type { ReactNode, Ref } from "react";

import { BrandMark } from "@/components/brand-mark";
import { Card } from "@/components/ui/card";

/** Props of {@link AuthCard}. */
export interface AuthCardProps {
  /** The region's accessible name (「登入」／Sign in). */
  label: string;
  /** The h1 under the large brand mark. */
  title: string;
  /**
   * The line under the title; left out, no line is drawn (the register page's
   * "verification email sent" view and its closed notice show none).
   */
  subtitle?: string;
  /**
   * Lets the page move focus to the title (the closed notice that replaces the
   * form). Given a ref, the title can take focus but stays out of the tab order.
   */
  titleRef?: Ref<HTMLHeadingElement>;
  /** The banner, the sign-in buttons and the form. */
  children: ReactNode;
}

/**
 * The single card of an account page (design/system Auth Card): a region with
 * the large brand mark, the serif title and the subtitle, then its content.
 * 480px at most; tighter padding on phones.
 */
export function AuthCard({ label, title, subtitle, titleRef, children }: AuthCardProps) {
  return (
    <Card
      role="region"
      aria-label={label}
      className="w-full max-w-120 gap-(--space-md) rounded-(--radius-lg) border-0 px-(--space-lg) py-(--space-lg) md:px-(--space-xl) md:py-(--space-xl)"
    >
      <div className="mb-(--space-sm) flex flex-col items-center gap-(--space-sm) text-center">
        <BrandMark className="size-13 rounded-(--radius-lg) md:size-14" iconClassName="size-7.5" />
        <h1
          ref={titleRef}
          tabIndex={titleRef === undefined ? undefined : -1}
          className="rounded-(--radius-sm) font-(family-name:--font-serif-display) text-(length:--text-h2) leading-tight font-bold text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {title}
        </h1>
        {subtitle === undefined ? null : (
          <p className="text-(length:--text-body) text-muted-foreground">{subtitle}</p>
        )}
      </div>
      {children}
    </Card>
  );
}
