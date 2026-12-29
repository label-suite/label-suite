import { Lock } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

import { LOCK_TONES, lockTextId, lockTitleId, reviewLockOf, type AnswerLock } from "./answer-lock";

/** Props of {@link LockNotice}. */
export interface LockNoticeProps {
  /** Its id; `lockReasonIds` makes of it what the buttons that are off point to. */
  id: string;
  /** Why the answer cannot be changed; null when it can. */
  lock: AnswerLock;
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
      aria-labelledby={lockTitleId(id)}
      variant={LOCK_TONES[shown]}
      data-testid="ws-lock-notice"
    >
      <Lock aria-hidden="true" />
      <AlertTitle id={lockTitleId(id)}>{t(`lock.${shown}.title`)}</AlertTitle>
      <AlertDescription id={lockTextId(id)}>{t(`lock.${shown}.description`)}</AlertDescription>
    </Alert>
  );
}
