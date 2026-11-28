import { useTranslation } from "react-i18next";

import { StatePanel } from "./state-panel";

/** Props of {@link OneTimeLinkUnusablePanel}. */
export interface OneTimeLinkUnusablePanelProps {
  /** The button's words, already translated (「重新註冊」 on the landing page). */
  actionLabel: string;
  /** Where the button goes (the register page on the landing page). */
  actionTo: string;
  /** The prototype's data-testid for the button, where the page's prototype gives one. */
  actionTestId?: string;
}

/**
 * "This link can no longer be used" for every one-time link (spec 01-03
 * §連結無法使用; self-register clarification D10): the error State Panel with
 * the one shared sentence, whatever the reason the link failed. Only the
 * button's words and destination differ per page, so #724's reset page uses
 * it as is.
 */
export function OneTimeLinkUnusablePanel({
  actionLabel,
  actionTo,
  actionTestId,
}: OneTimeLinkUnusablePanelProps) {
  const { t } = useTranslation("auth");
  return (
    <StatePanel
      variant="error"
      title={t("oneTimeLink.unusable")}
      action={{ label: actionLabel, to: actionTo, testId: actionTestId }}
    />
  );
}
