/**
 * The sidebar items a task role decides (sidebar-task-role-disable tasks 6.1;
 * spec app-shell-sidebar). Without any task role 標記作業 is drawn disabled, and
 * without a project lead role 資料集分析 is; a click is blocked only when the
 * item was drawn clickable and the role was gone by the click. That state
 * comes from a membership removed while the page stays put: the sidebar reads
 * the role summary again only on the next page change. The membership is
 * written with shared/tasks.ts, as no member-management step exists for it.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "./accounts.ts";
import { expect } from "./fixtures/index.ts";
import { signIn, taskRolesAnswered } from "./fixtures/roles.ts";
import { createTask, setTaskMember, type TaskRole, type TestTask } from "./tasks.ts";

/** Where 標記作業 leads when it can be followed. */
export const ANNOTATION_LINK = "/annotation/annotation-list?entry=nav";
/** Where 資料集分析 leads when it can be followed. */
export const DATASET_LINK = "/dataset/dataset-analysis-list";

/** The main navigation, by its Chinese name unless told otherwise. */
export function mainNav(page: Page, name = "主導覽"): Locator {
  return page.getByRole("navigation", { name });
}

/**
 * A task whose only member besides its creator is `account` as `role`.
 *
 * @param account Who holds the role.
 * @param role The task role.
 * @returns The task.
 */
export function taskWith(account: TestAccount, role: TaskRole): TestTask {
  const creator = createAccount({ name: "側欄角色建立者" });
  return createTask({
    creator,
    name: `側欄角色任務 ${account.id.slice(0, 6)} ${role}`,
    members: [{ account, role }],
  });
}

/** What {@link signInDrawnClickable} leaves behind. */
export interface DrawnClickable {
  /** The signed-in account, which by now holds no role in `task`. */
  account: TestAccount;
  /** The one task the account held its role in. */
  task: TestTask;
}

/**
 * Signs a new platform member in with `role` in one task, waits until the
 * sidebar has drawn the item that role opens as a link, then removes the
 * account from the task. The page stays where it is, so the item still reads
 * as clickable while the account no longer holds the role (07-01-S13, S19).
 *
 * @param page The page to sign in on; its viewport is left as it is.
 * @param role `project_leader` for 資料集分析; `annotator` or `reviewer` for 標記作業.
 * @param name The account's display name.
 * @returns The account and its task.
 */
export async function signInDrawnClickable(
  page: Page,
  role: TaskRole,
  name = "角色剛被移除",
): Promise<DrawnClickable> {
  const account = createAccount({ name });
  const task = taskWith(account, role);
  const answered = taskRolesAnswered(page);
  await signIn(page, account);
  await answered;
  const href = role === "project_leader" ? DATASET_LINK : ANNOTATION_LINK;
  await expect(mainNav(page).locator(`a[href="${href}"]`)).toBeVisible();
  setTaskMember(task.id, account, { drop: true });
  return { account, task };
}
