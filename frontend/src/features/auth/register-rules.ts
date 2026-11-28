/**
 * The register form's checks (self-register design D9, spec 01-02 §填寫與送出
 * 第 3–9 條). They mirror the backend's shared rules in `app/core/passwords.py`
 * and `app/core/email_identity.py` and run on the same input tables, so the
 * form only lets through what the backend accepts. The name and the Email are
 * trimmed; the two passwords are taken as typed.
 */

/** The four fields of the register form. */
export const registerFieldValues = ["name", "email", "password", "confirmPassword"] as const;

export type RegisterField = (typeof registerFieldValues)[number];

/** What the four fields hold. */
export type RegisterValues = Record<RegisterField, string>;

/** Which sentence a field shows; each maps to `register.error.<value>`. */
export type RegisterFieldError =
  | "nameRequired"
  | "nameTooLong"
  | "emailRequired"
  | "emailInvalid"
  | "passwordRequired"
  | "passwordRule"
  | "confirmPasswordRequired"
  | "passwordMismatch";

/** Each field's sentence, or null when the field is fine. */
export type RegisterErrors = Record<RegisterField, RegisterFieldError | null>;

/** The longest name accepted, in characters (spec 01-02 §填寫與送出 第 9 條). */
export const MAX_NAME_LENGTH = 100;

/** The longest Email accepted, in characters (spec 01-05 §Email 的識別規則). */
export const MAX_EMAIL_LENGTH = 254;

/**
 * The longest password accepted, in characters: the backend's
 * `MAX_PASSWORD_LENGTH` (clarification D18).
 */
export const MAX_PASSWORD_LENGTH = 1024;

const MIN_PASSWORD_LENGTH = 8;

/** The backend's shape rule `[^@\s]+@[^@\s]+`, matched against the whole value. */
const EMAIL_SHAPE = /^[^@\s]+@[^@\s]+$/u;

/** No field has a sentence. */
export const NO_REGISTER_ERRORS: RegisterErrors = {
  name: null,
  email: null,
  password: null,
  confirmPassword: null,
};

/** Counts characters (code points), as the backend's `len()` does, not UTF-16 units. */
function characterCount(value: string): number {
  return Array.from(value).length;
}

/** Whether the whole of `value` is some text, one `@` and more text, with no whitespace. */
export function emailHasValidShape(value: string): boolean {
  return EMAIL_SHAPE.test(value);
}

/**
 * Whether `raw` has at least 8 characters with an upper-case letter, a
 * lower-case letter and a digit (spec 01-02 Q5). Like the backend's
 * `password_meets_policy`, it leaves the upper limit to the caller.
 */
export function passwordMeetsPolicy(raw: string): boolean {
  return (
    characterCount(raw) >= MIN_PASSWORD_LENGTH &&
    /[A-Z]/.test(raw) &&
    /[a-z]/.test(raw) &&
    /[0-9]/.test(raw)
  );
}

function nameError(raw: string): RegisterFieldError | null {
  const name = raw.trim();
  if (name === "") {
    return "nameRequired";
  }
  return characterCount(name) > MAX_NAME_LENGTH ? "nameTooLong" : null;
}

function emailError(raw: string): RegisterFieldError | null {
  const email = raw.trim();
  if (email === "") {
    return "emailRequired";
  }
  // Over 254 characters shares the format sentence (clarification D13).
  if (characterCount(email) > MAX_EMAIL_LENGTH || !emailHasValidShape(email)) {
    return "emailInvalid";
  }
  return null;
}

function passwordError(raw: string): RegisterFieldError | null {
  if (raw === "") {
    return "passwordRequired";
  }
  // Over the backend's limit shares the rule sentence (clarification D18).
  return characterCount(raw) <= MAX_PASSWORD_LENGTH && passwordMeetsPolicy(raw)
    ? null
    : "passwordRule";
}

function confirmPasswordError(password: string, confirmation: string): RegisterFieldError | null {
  if (confirmation === "") {
    return "confirmPasswordRequired";
  }
  // Compared only once a password is typed; the password field reports its own problem.
  return password !== "" && confirmation !== password ? "passwordMismatch" : null;
}

/** Checks all four fields at once, so every field with a problem shows its own sentence. */
export function checkRegistration(values: RegisterValues): RegisterErrors {
  return {
    name: nameError(values.name),
    email: emailError(values.email),
    password: passwordError(values.password),
    confirmPassword: confirmPasswordError(values.password, values.confirmPassword),
  };
}

/** Whether any field has a sentence. */
export function hasRegisterErrors(errors: RegisterErrors): boolean {
  return registerFieldValues.some((field) => errors[field] !== null);
}
