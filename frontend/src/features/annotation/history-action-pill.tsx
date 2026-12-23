import { useTranslation } from "react-i18next";

import { StatusPill } from "@/components/ui/status-pill";

import { historyActionLook } from "./history-actions";

/** Props of {@link HistoryActionPill}. */
export interface HistoryActionPillProps {
  /** The action's value as the platform sends it. */
  action: string;
}

/** One history action as a pill: its name, or the value itself when it has none. */
export function HistoryActionPill({ action }: HistoryActionPillProps) {
  const { t } = useTranslation("common");
  const { labelKey, tone } = historyActionLook(action);

  return (
    <StatusPill tone={tone} data-testid="list-summary-last-action">
      {labelKey === null ? action : t(labelKey)}
    </StatusPill>
  );
}
