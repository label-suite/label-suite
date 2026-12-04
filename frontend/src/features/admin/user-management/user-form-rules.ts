/**
 * The form's checks before sending (user-management ui-design §互動與表單;
 * spec 06-01 §資料欄位, §卡控機制 第 4 條): the name 1 to 100 characters once
 * trimmed, the Email by lib/email-policy (shape and 254 characters), and a
 * system role picked. The backend decides again; this only keeps a request
 * that is bound to fail from being sent.
 */
import type { UserCreateRequest } from "@/api/generated/label-suite.schemas";
import { ManagedUserDataRole } from "@/api/generated/label-suite.schemas";
import { emailAccepted } from "@/lib/email-policy";
import { characterCount } from "@/lib/password-policy";

/** The longest name accepted, in characters. */
export const MAX_NAME_LENGTH = 100;

/** What the form holds; `role` is empty while 「請選擇系統角色」 is picked. */
export interface UserFormValues {
  /** The name as typed. */
  name: string;
  /** The Email as typed. */
  email: string;
  /** The picked system role, or "" for none. */
  role: ManagedUserDataRole | "";
}

const ROLES: readonly ManagedUserDataRole[] = Object.values(ManagedUserDataRole);

/** Narrows the select's value to a system role, or "" for none. */
export function readRole(value: string): ManagedUserDataRole | "" {
  return ROLES.find((role) => role === value) ?? "";
}

/**
 * The request body when every field passes, otherwise null.
 *
 * @param values The form values as typed.
 */
export function toUserRequest(values: UserFormValues): UserCreateRequest | null {
  const name = values.name.trim();
  const nameFits = name !== "" && characterCount(name) <= MAX_NAME_LENGTH;
  if (!nameFits || !emailAccepted(values.email) || values.role === "") {
    return null;
  }
  return { name, email: values.email.trim(), role: values.role };
}
