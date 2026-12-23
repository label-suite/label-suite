import { Check, CircleAlert, Info } from "lucide-react";
import { useTranslation } from "react-i18next";

import { outputCounts, type FieldProfile } from "../dataset/field-profile";
import type { FieldRole } from "../field-role";

/** How many missing records the note names before the ellipsis. */
const LISTED_REFS = 3;

/** Props of {@link FieldRoleNote}. */
export interface FieldRoleNoteProps {
  /** The column's role. */
  role: FieldRole;
  /** The column's profile over every record. */
  profile: FieldProfile;
  /** How many records the dataset has. */
  total: number;
}

/**
 * The feedback under a column's role (spec 03-02 §欄位預覽與欄位的用途 第 7
 * 條; ui-design §欄位預覽區): Input or Evidence with missing values, red with
 * the first three records (all of them on hover); with every value, green;
 * Output, its pre-annotation coverage, an empty list being a value, and when a
 * record has none, that the column will not prefill (S29); not used, or not
 * counted in every file, nothing.
 */
export function FieldRoleNote({ role, profile, total }: FieldRoleNoteProps) {
  const { t } = useTranslation("taskNew");
  if (role === "unused" || profile.partial === true) return null;

  if (role === "output") {
    const { present, missing } = outputCounts(profile);
    return (
      <div
        data-testid="field-role-feedback"
        className="grid max-w-55 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-(--space-xs) whitespace-normal text-primary"
      >
        <Info aria-hidden="true" className="size-3.5" />
        <span>{t("fieldPreview.feedback.coverage", { p: present, t: total })}</span>
        {missing === 0 ? null : (
          <span className="col-start-2">
            {t("fieldPreview.feedback.notPrefilled", { n: missing })}
          </span>
        )}
      </div>
    );
  }
  if (profile.missing === 0) {
    return (
      <p
        data-testid="field-role-feedback"
        className="flex items-center gap-(--space-xs) text-success"
      >
        <Check aria-hidden="true" className="size-3.5 shrink-0" />
        {t("fieldPreview.feedback.present", { t: total })}
      </p>
    );
  }
  const separator = t("fieldPreview.feedback.separator");
  const listed = profile.missingRefs.slice(0, LISTED_REFS).join(separator);
  const more = profile.missing > LISTED_REFS ? "…" : "";
  // The summaries name at most the first few dozen missing records.
  const capped = profile.missing > profile.missingRefs.length ? `${separator}…` : "";
  return (
    <div data-testid="field-role-feedback" className="flex flex-col text-error">
      <span className="flex items-center gap-(--space-xs)">
        <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />
        {t("fieldPreview.feedback.missing", { m: profile.missing, t: total })}
      </span>
      <span title={`${profile.missingRefs.join(separator)}${capped}`} className="truncate">
        {t("fieldPreview.feedback.examples", { refs: `${listed}${more}` })}
      </span>
    </div>
  );
}
