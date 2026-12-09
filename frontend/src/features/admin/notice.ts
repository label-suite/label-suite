/**
 * How the admin pages ask for a toast (user-management ui-design §提示文字).
 * The shell owns the one toast slot in features/app-shell, which this feature
 * may not import (frontend-agent-rules F1), so the page passes the shell's
 * showToast down as {@link Notify}.
 */
import type { ToastNotice } from "@/components/ui/toast";

/** One toast: its variant, its title line and an optional supporting line, all translated. */
export type AdminNotice = ToastNotice;

/** Shows one toast in the shell, replacing the one on show. */
export type Notify = (notice: AdminNotice) => void;
