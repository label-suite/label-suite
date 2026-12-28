/** The basics section in its context, with the real leave question; only tests import it. */
import type { TaskDetailData, TaskSettingsDetailData } from "@/api/generated/label-suite.schemas";

import { OPTIONS_EN, OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { SettingsContext } from "../settings-context";
import { SettingsLeaveDialog } from "../settings-leave-dialog";
import { useSettingsLeave } from "../use-settings-leave";
import { BasicInfoSection } from "./basic-info-section";

/** Props of {@link BasicsHarness}. */
export interface BasicsHarnessProps {
  /** The edit store key. */
  editKey: string;
  /** The task and the caller's cells. */
  task: TaskDetailData;
  /** The stored settings. */
  detail: TaskSettingsDetailData;
  /** The options in English instead of Chinese. */
  english: boolean;
  /** Hears the notices. */
  notify: () => void;
  /** Hears that the permission is gone. */
  onAccessLoss: () => void;
}

/** The section and the leave dialog. */
export function BasicsHarness({
  editKey,
  task,
  detail,
  english,
  notify,
  onAccessLoss,
}: BasicsHarnessProps) {
  const leave = useSettingsLeave(editKey);
  return (
    <SettingsContext
      value={{
        task,
        detail,
        options: english ? OPTIONS_EN : OPTIONS_ZH,
        editKey: editKey,
        guardLeave: leave.guardLeave,
        onAccessLoss,
        notify,
      }}
    >
      <BasicInfoSection />
      <SettingsLeaveDialog {...leave.dialog} />
    </SettingsContext>
  );
}
