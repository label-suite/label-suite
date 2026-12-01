/**
 * How a profile section asks for a toast (ui-design.md §design token 對應 toast
 * 層級). The shell owns the one toast slot in features/app-shell, which this
 * feature may not import (frontend-agent-rules F1), so the page passes the
 * shell's showToast down as {@link Notify}.
 */
import type { ToastVariant } from "@/components/ui/toast";

/** One toast: its variant and its already translated text. */
export interface ProfileNotice {
  /** Toast variant; sets its colours and how long it stays. */
  variant: ToastVariant;
  /** The message, already translated. */
  message: string;
}

/** Shows one toast in the shell, replacing the one on show. */
export type Notify = (notice: ProfileNotice) => void;

/** The part of the signed-in account the avatar initials are drawn from. */
export interface AccountName {
  /** Display name; may be empty. */
  name: string;
  /** Email, used for the initials only when the name is empty. */
  email: string;
}
