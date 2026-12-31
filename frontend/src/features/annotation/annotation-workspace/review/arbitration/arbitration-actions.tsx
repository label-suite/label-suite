import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import { ActionRow } from "../../submission/action-row";
import { canRule } from "../review-snapshot";
import { useIsSending, useReview } from "../use-review";

/** Props of {@link ArbitrationActions}. */
export interface ArbitrationActionsProps {
  /** The key of the unit on the page. */
  reviewKey: string;
  /** 「送出仲裁」 was pressed. */
  onSubmit: () => void;
  /** 「送出仲裁」, for the keys that press it. */
  submitRef?: Ref<HTMLButtonElement>;
}

/**
 * The row at the bottom of the middle column for who can rule on the unit (spec
 * 04-02 §仲裁版面 第 15 條): 「送出仲裁」 and nothing else. It is never off for
 * what is still to be chosen: a press tells which item keeps it.
 */
export function ArbitrationActions({
  reviewKey: key,
  onSubmit,
  submitRef,
}: ArbitrationActionsProps) {
  const { t } = useTranslation("annotationWorkspace");
  const review = useReview(key);
  const isSending = useIsSending(key);
  if (review === null || !canRule(review)) return null;
  const words = t("review.arbitration.submit");
  return (
    <ActionRow
      key={key}
      state={null}
      writing={isSending ? "submission" : null}
      note={null}
      submit={{ words, testId: "ws-arbitration-submit" }}
      onPress={onSubmit}
      region={words}
      buttons={{ submit: submitRef }}
    />
  );
}
