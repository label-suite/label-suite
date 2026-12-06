/**
 * The name a deleted account goes by (account-deletion ui-design §元件樹
 * deletedUserLabel, §文案 DL-10; design D10): 「已刪除的使用者 #短碼」, built
 * from the short code alone in the interface language. The anonymised name
 * and Email stored for a deleted account are never read: the API returns
 * them as null, and the stored words carry no code (technical decision T1).
 * The list's name cell, the history panel's subtitle, a record's actor and
 * the row buttons' accessible names all use it.
 */

/** Translates an `admin` key with interpolation values. */
export type LabelTranslate = (key: string, values: Readonly<Record<string, string>>) => string;

/** An account as the list or a history record carries it: a name, or a deletion code. */
export interface NamedAccount {
  /** The account's name; null once it is deleted. */
  name: string | null;
  /** The short code given when it was deleted; null until then. */
  deletedCode: string | null;
}

/** DL-10 for the deleted account whose short code is `code`. */
export function deletedUserLabel(code: string, t: LabelTranslate): string {
  return t("deletedUser", { code });
}

/**
 * The words an account is shown by: DL-10 once it is deleted, otherwise its
 * own name. The contract gives every account that is not deleted a name, so
 * the empty string is only the type's other branch, never shown in practice.
 */
export function accountLabel(account: NamedAccount, t: LabelTranslate): string {
  if (account.deletedCode !== null) return deletedUserLabel(account.deletedCode, t);
  return account.name ?? "";
}
