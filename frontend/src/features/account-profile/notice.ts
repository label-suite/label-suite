/**
 * How a profile section asks for a toast (ui-design.md §design token 對應 toast
 * 層級). The shell owns the one toast slot in features/app-shell, which this
 * feature may not import (frontend-agent-rules F1), so the page passes the
 * shell's showToast down as {@link Notify}.
 */
import type { ToastVariant } from "@/components/ui/toast";
import type { ProfileData } from "@/api/generated/label-suite.schemas";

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
  /** The account whose profile the form is editing. */
  id: string;
  /** Checks the live session cache before applying a mutation result. */
  isCurrent: () => boolean;
  /** Updates the current user's profile fields in the signed-in cache. */
  updateSession: (profile: ProfileData) => void;
  /** Display name; may be empty. */
  name: string;
  /** Email, used for the initials only when the name is empty. */
  email: string;
}
