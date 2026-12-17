/**
 * What every section of the settings tab reads (ui-design §元件樹 SettingsTab):
 * the task read, the stored settings and options, the edit store's key, and
 * the page's three hooks into the tab — the leave guard, the lost-permission
 * handler and the shell's notices, which a feature cannot reach itself.
 */
import { createContext, useContext } from "react";

import type {
  TaskCreationOptionsData,
  TaskDetailData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import type { GuardLeave } from "./use-section-editor";

/** The settings tab's shared values. */
export interface SettingsContextValue {
  /** The task read: id, status and the caller's roles and cells. */
  task: TaskDetailData;
  /** The stored settings. */
  detail: TaskSettingsDetailData;
  /** The settings options in the interface language. */
  options: TaskCreationOptionsData;
  /** The edit store's key for this workspace tab and task. */
  editKey: string;
  /** Asks first when there are unsaved changes, then runs the action. */
  guardLeave: GuardLeave;
  /** A read or a save found the permission gone. */
  onAccessLoss: () => void;
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
  /** Switches to member management through the leave guard; absent when not offered. */
  openMembers?: () => void;
}

/** The settings tab's context; only the ready tab provides it. */
export const SettingsContext = createContext<SettingsContextValue | null>(null);

/** The settings tab's shared values; throws outside the ready tab. */
export function useSettingsContext(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (value === null) throw new Error("useSettingsContext outside SettingsTab");
  return value;
}
