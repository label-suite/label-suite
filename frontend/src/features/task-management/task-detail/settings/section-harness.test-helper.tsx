/**
 * Test helper for one settings section (task-members-settings tasks 5.2–5.4):
 * renders `section` inside the settings context and a fresh query cache, as
 * SettingsTab would; the leave guard lets every action through. Only tests
 * import it.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { vi } from "vitest";

import type { TaskDetailData, TaskSettingsDetailData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";

import { OPTIONS_ZH } from "../../task-new/task-new-fixtures.test-helper";
import { TASK_ID, taskData } from "../task-detail-fixtures.test-helper";
import { SettingsContext, type SettingsContextValue } from "./settings-context";
import { settingsEditKey } from "./settings-edit-store";
import { settingsData } from "./settings-fixtures.test-helper";

/** The edit store key the harness uses. */
export const SECTION_KEY = settingsEditKey("tab-1", TASK_ID);

/** What a section test gets back. */
export interface RenderedSection {
  notify: ReturnType<typeof vi.fn>;
  onAccessLoss: ReturnType<typeof vi.fn>;
  user: ReturnType<typeof userEvent.setup>;
  client: QueryClient;
}

/** Renders `section` for `task` with `detail` stored; `extra` overrides other context values. */
export function renderSection(
  section: ReactNode,
  detail: TaskSettingsDetailData = settingsData(),
  task: TaskDetailData = taskData(),
  extra: Partial<SettingsContextValue> = {},
): RenderedSection {
  const notify = vi.fn();
  const onAccessLoss = vi.fn();
  const client = createQueryClient();
  render(
    <QueryClientProvider client={client}>
      <SettingsContext
        value={{
          task,
          detail,
          options: OPTIONS_ZH,
          editKey: SECTION_KEY,
          guardLeave: (proceed) => {
            proceed();
          },
          onAccessLoss,
          notify,
          ...extra,
        }}
      >
        {section}
      </SettingsContext>
    </QueryClientProvider>,
  );
  return { notify, onAccessLoss, user: userEvent.setup(), client };
}
