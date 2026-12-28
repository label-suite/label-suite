import { Lock } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

import { LOCK_TONES, reviewLockOf, type AnswerLock } from "./answer-lock";

/** Props of {@link LockNotice}. */
export interface LockNoticeProps {
  /** Its id; {@link lockReasonIds} makes of it what the buttons that are off point to. */
  id: string;
  /** Why the answer cannot be changed; null when it can. */
  lock: AnswerLock;
}

const titleId = (id: string) => `${id}-title`;
const textId = (id: string) => `${id}-text`;

/**
 * The ids of the title and of the text of a notice. The two are named and not
 * the notice, which has a name of its own: by some rules that name is all that
 * a description made of it says.
 */
export function lockReasonIds(id: string): string {
  return `${titleId(id)} ${textId(id)}`;
}

/**
 * Why an answer is locked, above its question (annotation-answer-lock ui-design
 * §鎖定提示). It is a note and no alert: it is there each time such an item is
 * opened and must not interrupt. It names nobody, no time and no result, and
 * offers no way to undo it.
 */
export function LockNotice({ id, lock }: LockNoticeProps) {
  const { t } = useTranslation("annotationWorkspace");
  const shown = reviewLockOf(lock);
  if (shown === null) return null;
  return (
    <Alert
      id={id}
      role="note"
      aria-labelledby={titleId(id)}
      variant={LOCK_TONES[shown]}
      data-testid="ws-lock-notice"
    >
      <Lock aria-hidden="true" />
      <AlertTitle id={titleId(id)}>{t(`lock.${shown}.title`)}</AlertTitle>
      <AlertDescription id={textId(id)}>{t(`lock.${shown}.description`)}</AlertDescription>
    </Alert>
  );
}
