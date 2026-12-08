/**
 * How the admin pages ask for a toast (user-management ui-design §提示文字).
 * The shell owns the one toast slot in features/app-shell, which this feature
 * may not import (frontend-agent-rules F1), so the page passes the shell's
 * showToast down as {@link Notify}.
 */
import type { ToastPlacement, ToastVariant } from "@/components/ui/toast";

/** One toast: its variant, its title line and an optional supporting line, all translated. */
export interface AdminNotice {
  /** Toast variant; sets its colours and how long it stays. */
  variant: ToastVariant;
  /** The title line. */
  message: string;
  /** The supporting line under the title, when there is one. */
  description?: string;
  /**
   * The failed request's trace id, drawn as the toast's last row
   * (error-trace-id design D4, D7); a notice without one leaves the key out.
   */
  traceId?: string | null;
  /** Where the shell puts it; left out, the shell's default spot. */
  placement?: ToastPlacement;
}

/** Shows one toast in the shell, replacing the one on show. */
export type Notify = (notice: AdminNotice) => void;
