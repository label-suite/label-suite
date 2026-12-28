/**
 * What a refused member action says and where (task-members-settings design
 * D13; ui-design §成員操作的狀態, W6; spec frontend-i18n 「成員管理與三個設定區塊
 * 的文字在任務詳情語言檔並依錯誤代碼選字」). Pure: the error envelope's `code`
 * (and its status for a lost permission) picks a language-file key; the
 * backend's `message` is never read. A task-level `403`/`404` goes to the
 * page's lost-permission handling; a `404` on one row means someone else
 * changed it: the list is read again and the notice is a warning, since the
 * person did nothing wrong (invitation-expiry clarification Q17).
 */
import { classifyRejection, isAccessLoss, isApiError } from "@/api/api-error";

/** Which member action failed. */
export type MemberAction = "add" | "invite" | "resend" | "status" | "remove" | "impact";

/** Where the sentence goes. */
export type MemberErrorPlace = "toast" | "field" | "page";

/** A refused action's outcome. */
export interface MemberErrorOutcome {
  /** Where it shows: a notice, the invitation field's line, or the page's handling. */
  place: MemberErrorPlace;
  /** The language-file key under `taskDetail`; empty for the page's handling. */
  key: string;
  /** The notice's colour. */
  variant: "error" | "warning";
  /** True when the list (and the search) should be read again. */
  refresh: boolean;
}

/** Somebody else changed the row meanwhile: it may look different now, or be gone. */
export const MEMBER_CHANGED_KEY = "members.notices.changed";

const LOST: MemberErrorOutcome = { place: "page", key: "", variant: "error", refresh: false };

function toast(key: string, refresh = false, variant: "error" | "warning" = "error") {
  return { place: "toast", key, variant, refresh } satisfies MemberErrorOutcome;
}

function field(key: string) {
  return { place: "field", key, variant: "error", refresh: false } satisfies MemberErrorOutcome;
}

const ADD: Readonly<Record<string, MemberErrorOutcome>> = {
  TASK_MEMBER_DUPLICATE: toast("members.notices.duplicate", true, "warning"),
  TASK_MEMBER_ACCOUNT_UNAVAILABLE: toast("members.notices.addFailed", true),
};

const INVITE: Readonly<Record<string, MemberErrorOutcome>> = {
  TASK_MEMBER_INVALID: field("members.invite.invalid"),
  TASK_MEMBER_DUPLICATE: field("members.invite.duplicate"),
  TASK_MEMBER_INVITATION_NOT_SENT: field("members.invite.notSent"),
  TASK_MEMBER_INVITATION_UNAVAILABLE: field("members.invite.unavailable"),
};

const RESEND: Readonly<Record<string, MemberErrorOutcome>> = {
  TASK_MEMBER_INVITATION_NOT_SENT: toast("members.invite.notSent"),
  TASK_MEMBER_INVITATION_UNAVAILABLE: toast("members.list.resendUnavailable", true),
  NOT_FOUND: toast(MEMBER_CHANGED_KEY, true, "warning"),
};

const ROW: Readonly<Record<string, MemberErrorOutcome>> = {
  TASK_LAST_LEADER: toast("members.list.lastLeader", true),
  NOT_FOUND: toast(MEMBER_CHANGED_KEY, true, "warning"),
};

const IMPACT: Readonly<Record<string, MemberErrorOutcome>> = {
  NOT_FOUND: toast(MEMBER_CHANGED_KEY, true, "warning"),
};

const FALLBACK: Readonly<Record<MemberAction, MemberErrorOutcome>> = {
  add: toast("members.notices.addFailed"),
  invite: toast("members.notices.failed"),
  // The mail may have gone out all the same, so the list is read again.
  resend: toast("members.notices.failed", true),
  status: toast("members.notices.failed"),
  remove: toast("members.notices.failed"),
  impact: toast("members.notices.impactFailed"),
};

/** The table of codes `action` words itself. */
function codesOf(action: MemberAction): Readonly<Record<string, MemberErrorOutcome>> {
  if (action === "add") return ADD;
  if (action === "invite") return INVITE;
  if (action === "resend") return RESEND;
  return action === "impact" ? IMPACT : ROW;
}

/** The outcome of `action` refused with `error`. */
export function memberErrorOutcome(action: MemberAction, error: unknown): MemberErrorOutcome {
  if (!isApiError(error)) return FALLBACK[action];
  if (isAccessLoss(error)) return LOST;
  const rejection = classifyRejection(error);
  const rowAction = action !== "add" && action !== "invite";
  if (rejection === "notFound" && !rowAction) return LOST;
  const code = rejection === "notFound" ? "NOT_FOUND" : error.code;
  return (code === null ? undefined : codesOf(action)[code]) ?? FALLBACK[action];
}
