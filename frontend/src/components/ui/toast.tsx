import type * as React from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { Toast as ToastPrimitive } from "radix-ui";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

/*
 * The Toast primitive on Radix Toast (workspace-tabs design D11; design/system
 * Toast, UXC-07). It only draws: the Provider, the Viewport and one toast. It
 * holds no "current toast" state; the one host of a page owns that and keys
 * each new toast afresh, so a new one replaces the old and the page shows at
 * most one (toast.md §結構: overwrite, not a queue). Colours come from the
 * mapping layer only.
 */

/** The four variants of toast.md §變體, in its order. */
export const toastVariantValues = ["success", "info", "warning", "error"] as const;

export type ToastVariant = (typeof toastVariantValues)[number];

/**
 * Where the page's toast host puts the toast: the host's default spot
 * (`bottom-center`), the bottom-right corner (`bottom-end`) for a page whose
 * spec asks for it (06-02 role settings, Q11), or the top centre
 * (`top-center`) for one with its own row of buttons at the bottom (04-02).
 */
export type ToastPlacement = "bottom-center" | "bottom-end" | "top-center";

/**
 * One notice as a page asks for it, before the shell gives it a key: the one
 * neutral shape the admin pages, the shell's toast store and the shell view
 * all extend.
 */
export interface ToastNotice {
  /** Toast variant; sets its colours and how long it stays. */
  variant: ToastVariant;
  /** The title line, already translated. */
  message: string;
  /** The supporting text under the title, already translated; each `\n` starts a new line. */
  description?: string;
  /**
   * The failed request's trace id, drawn as the toast's last row
   * (error-trace-id design D4, D7); a notice without one leaves the key out.
   */
  traceId?: string | null;
  /** Where the notice sits; left out, the shell's default spot. */
  placement?: ToastPlacement;
}

/**
 * How long each variant stays, in milliseconds (toast.md §變體, UXC-07);
 * 0 means it never leaves by itself and only its close button removes it.
 */
export const toastDurations = {
  success: 3000,
  info: 5000,
  warning: 8000,
  error: 0,
} as const satisfies Record<ToastVariant, number>;

const variantClasses = {
  success: "border-success-border bg-success-bg text-success",
  info: "border-info-border bg-info-bg text-info",
  warning: "border-warning-border bg-warning-bg text-warning",
  error: "border-error-border bg-error-bg text-error",
} satisfies Record<ToastVariant, string>;

const variantIcons = {
  success: CircleCheck,
  info: Info,
  warning: TriangleAlert,
  error: CircleAlert,
} satisfies Record<ToastVariant, LucideIcon>;

/**
 * Radix reads a missing or zero duration as "use the provider's default", so
 * "never by itself" has to be handed over as Infinity, which it never times.
 */
function radixDuration(variant: ToastVariant): number {
  const duration = toastDurations[variant];
  return duration === 0 ? Number.POSITIVE_INFINITY : duration;
}

/** The context every toast and the viewport share; one per host. */
function ToastProvider(props: React.ComponentProps<typeof ToastPrimitive.Provider>) {
  const { t } = useTranslation("common");
  return <ToastPrimitive.Provider label={t("notification.label")} {...props} />;
}

/**
 * Where toasts appear: bottom centre by default (pass `className` to move it).
 * The list is a polite, atomic live region and never takes focus; F8 moves
 * focus to it, so a keyboard user can reach an error toast's close button.
 */
function ToastViewport({
  className,
  ...props
}: React.ComponentProps<typeof ToastPrimitive.Viewport>) {
  const { t } = useTranslation("common");
  return (
    <ToastPrimitive.Viewport
      data-slot="toast-viewport"
      label={t("notification.region")}
      aria-live="polite"
      aria-atomic="true"
      className={cn(
        "fixed bottom-(--space-lg) left-1/2 z-(--z-toast) m-0 flex w-[min(384px,calc(100vw-32px))] -translate-x-1/2 list-none flex-col p-0 outline-none",
        className,
      )}
      {...props}
    />
  );
}

/** Props of {@link Toast}; Radix's open-state props pass through. */
export interface ToastProps extends Omit<
  React.ComponentProps<typeof ToastPrimitive.Root>,
  "children" | "duration" | "type"
> {
  /** The variant; it sets the colours, the icon and how long the toast stays. */
  variant: ToastVariant;
  /** The message text: the toast's title line. */
  message: React.ReactNode;
  /**
   * An optional supporting line under the message (user-management ui-design
   * §提示文字); its line breaks are kept (task-new-create design D12).
   */
  description?: React.ReactNode;
  /**
   * An optional node drawn as the text column's last row, under the
   * supporting line: the caller's trace id line (error-trace-id design D4).
   * A node slot, so this primitive imports nothing from components/. A
   * pointer pressed inside it does not start the swipe-to-close, so the id
   * can be selected by dragging.
   */
  trace?: React.ReactNode;
}

/**
 * One toast: icon, message, an optional supporting line, an optional trace
 * slot, and a close button named by `common:notification.close`. With a supporting line the message is
 * drawn as a bold title (prototype `.toast-msg` and `.toast-sub`); both are
 * inside the one description Radix announces.
 */
function Toast({
  className,
  variant,
  message,
  description,
  trace,
  onEscapeKeyDown,
  ...props
}: ToastProps) {
  const { t } = useTranslation("common");
  const Icon = variantIcons[variant];
  const closeLabel = t("notification.close");

  return (
    <ToastPrimitive.Root
      data-slot="toast"
      data-variant={variant}
      type="background"
      duration={radixDuration(variant)}
      onEscapeKeyDown={(event) => {
        onEscapeKeyDown?.(event);
        // toast.md §鍵盤與焦點: Esc does not close a toast; only the button does.
        event.preventDefault();
      }}
      className={cn(
        "flex items-start gap-(--space-sm) rounded-(--radius-md) border px-(--space-md) py-(--space-sm) text-(length:--text-caption) shadow-(--shadow-md) outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:animate-toast-in",
        variantClasses[variant],
        className,
      )}
      {...props}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 flex-none" />
      <div data-slot="toast-text" className="min-w-0 flex-1">
        <ToastPrimitive.Description className="text-foreground">
          {description === undefined ? (
            message
          ) : (
            <>
              <span className="block font-semibold">{message}</span>
              <span
                data-slot="toast-description"
                className="mt-0.5 block text-(length:--text-label) whitespace-pre-line text-muted-foreground"
              >
                {description}
              </span>
            </>
          )}
        </ToastPrimitive.Description>
        {trace === undefined || trace === null ? null : (
          <div
            data-slot="toast-trace"
            className="mt-(--space-xs) select-text empty:hidden"
            onPointerDown={(event) => {
              // Radix starts the swipe from the toast's own pointerdown; keeping
              // it from bubbling lets a drag here select text instead. Radix also
              // sets user-select: none on the toast, so the slot turns it back on.
              event.stopPropagation();
            }}
          >
            {trace}
          </div>
        )}
      </div>
      <ToastPrimitive.Close
        aria-label={closeLabel}
        title={closeLabel}
        className="inline-flex size-6 flex-none cursor-pointer items-center justify-center rounded-(--radius-sm) text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <X aria-hidden="true" className="size-4" />
      </ToastPrimitive.Close>
    </ToastPrimitive.Root>
  );
}

export { Toast, ToastProvider, ToastViewport };
