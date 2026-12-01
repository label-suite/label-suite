/**
 * The checks the profile section runs before sending (spec account-profile
 * 「姓名與聯絡方式不合規則時不送出」; spec 01-04 Q3, the same rule as
 * registration and user management): a name of 1 to 100 characters once
 * trimmed, and a contact of at most 255 characters. Characters are counted as
 * code points, the way the backend counts them.
 */

/** The longest name, trimmed. */
export const NAME_MAX = 100;

/** The longest contact. */
export const CONTACT_MAX = 255;

/** The profile locale key of each field's sentence, or nothing when the field is fine. */
export interface ProfileInfoErrors {
  /** The name's sentence. */
  name?: "info.error.nameRequired" | "info.error.nameTooLong";
  /** The contact's sentence. */
  contact?: "info.error.contactTooLong";
}

/** How many characters `text` has, counted as code points. */
export function characterCount(text: string): number {
  return Array.from(text).length;
}

/**
 * Checks the two fields as they would be sent.
 *
 * @param name The name as typed.
 * @param contact The contact as typed.
 * @returns The sentence of each field in error; an empty object when both pass.
 */
export function checkProfileInfo(name: string, contact: string): ProfileInfoErrors {
  const errors: ProfileInfoErrors = {};
  const trimmed = name.trim();
  if (trimmed === "") {
    errors.name = "info.error.nameRequired";
  } else if (characterCount(trimmed) > NAME_MAX) {
    errors.name = "info.error.nameTooLong";
  }
  if (characterCount(contact) > CONTACT_MAX) {
    errors.contact = "info.error.contactTooLong";
  }
  return errors;
}
