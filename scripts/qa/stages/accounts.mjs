// accounts.mjs — stage 「帳號」: the first administrator comes from the initialisation command, the
// other six from the user management page and the invitation mails (#1489).
import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { linksIn, setNewPassword, setPasswordCard } from "../../../e2e/shared/password-reset.ts";
import { PEOPLE, passphraseOf } from "../people.mjs";
import { childEnv } from "../settings.mjs";
import { expect, expectRefused, must, signInCheck, toast } from "./common.mjs";

const PAGE_PATH = "/admin/user-management";
const INVITED = PEOPLE.filter(({ key }) => key !== "admin");

const table = (page) => page.getByRole("table", { name: "使用者列表" });
const rowOf = (page, email) => table(page).getByRole("row").filter({ hasText: email });

/** Opens 「新增使用者」, fills it in and presses 「儲存」. */
async function submitNewUser(page, { name, email }) {
  await page.getByRole("button", { name: "新增使用者" }).click();
  const dialog = page.getByRole("dialog", { name: "新增使用者" });
  await dialog.getByLabel("姓名").fill(name);
  await dialog.getByLabel("電子郵件").fill(email);
  await dialog.getByLabel("系統角色").selectOption({ label: "平台成員" });
  await dialog.getByRole("button", { name: "儲存" }).click();
  return dialog;
}

const adminChecks = [
  {
    id: "first-administrator",
    title: "用初始化指令建立第一位系統管理員",
    clause: "規格 06-01 06-01-S59",
    how: ["在 backend/ 執行 create_seeder 指令，密碼從標準輸入給"],
    expected: "指令成功，沒有印出密碼",
    needed: true,
    async run(session) {
      const { settings, person } = session;
      const passphrase = passphraseOf(settings, person.key);
      const output = execFileSync(
        "uv",
        [
          ...["run", "python", "-m", "app.scripts.create_seeder"],
          ...["--email", person.email, "--name", person.name, "--password-stdin"],
        ],
        {
          cwd: join(settings.root, "backend"),
          env: childEnv({ SQLITE_PATH: settings.sqlitePath }),
          input: `${passphrase}\n`,
          encoding: "utf8",
          stdio: ["pipe", "pipe", "pipe"],
        },
      );
      must(!output.includes(passphrase), "指令的輸出裡有密碼。");
      return "指令成功；輸出裡沒有密碼。";
    },
  },
  signInCheck(),
  {
    id: "invite-people",
    title: "在使用者管理新增其餘六個帳號，並寄出設定密碼信",
    clause: "規格 06-01 06-01-S18",
    how: ["以管理員登入，打開「系統管理 › 使用者管理」", "逐一新增六位平台成員"],
    expected: "每一位都出現在列表，並顯示「使用者已建立」與「設定密碼信已寄出」",
    needed: true,
    async run(session) {
      const { page } = session;
      await page.goto(PAGE_PATH);
      await expect(table(page).getByRole("row").nth(1)).toBeVisible();
      for (const person of INVITED) {
        const dialog = await submitNewUser(page, person);
        await expect(dialog).toHaveCount(0);
        await expect(toast(page).filter({ hasText: "使用者已建立" }).last()).toContainText(
          "設定密碼信已寄出",
        );
        await expect(rowOf(page, person.email)).toContainText(person.name);
      }
      return `新增了 ${String(INVITED.length)} 個帳號，每一個都說設定密碼信已寄出。`;
    },
  },
  {
    id: "same-email-refused",
    title: "同一個電子郵件不能新增第二次",
    clause: "規格 06-01 06-01-S26",
    how: ["再新增一次已經有帳號的電子郵件，大小寫改成不同"],
    expected: "顯示「Email 已存在」，表單不關閉",
    forbidden: true,
    async run(session) {
      const [first] = INVITED;
      const dialog = await submitNewUser(session.page, {
        name: "重複的人",
        email: first.email.toUpperCase(),
      });
      await expect(toast(session.page).filter({ hasText: "Email 已存在" })).toHaveCount(1);
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "取消" }).click();
      await expect(dialog).toHaveCount(0);
      return "看到「Email 已存在」，表單沒有關閉。";
    },
  },
  {
    id: "protected-administrator",
    title: "第一位系統管理員不能被停用",
    clause: "規格 06-01 06-01-S38",
    how: ["在列表找到第一位系統管理員", "看「停用」能不能按", "不經過頁面直接停用"],
    expected: "「停用」不可用；直接呼叫也被拒絕，帳號仍然啟用",
    forbidden: true,
    security: "第一位系統管理員的保護",
    async run(session) {
      const { page, person } = session;
      await page.goto(PAGE_PATH);
      const button = rowOf(page, person.email).getByRole("button").filter({ hasText: "停用" });
      const blocked =
        (await button.getAttribute("aria-disabled")) === "true" || (await button.isDisabled());
      must(blocked, "「停用」按得下去。");
      const list = await session.api("GET", "/api/v1/users?limit=50");
      const own = list.data.items.find(({ email }) => email === person.email);
      const refused = await expectRefused(
        session,
        "PUT",
        `/api/v1/users/${own.id}/account-status`,
        { status: "inactive" },
        [403, 409],
      );
      return `「停用」不可用；${refused}。`;
    },
  },
];

/** What each invited person does: the mail's link, the password, the sign-in page. */
const invitedChecks = [
  {
    id: "set-password",
    title: "從邀請信的連結設定密碼",
    clause: "規格 06-01 06-01-S19",
    how: ["打開寄給這個人的設定密碼信裡的連結", "輸入兩次新密碼，按「設定密碼」"],
    expected: "密碼設定完成",
    needed: true,
    async run(session, tools) {
      const mails = await session.mails();
      const links = mails.flatMap(({ text }) => linksIn(text));
      const link = links.find(({ pathname }) => pathname === "/account/reset-password");
      must(link !== undefined, "這個人沒有收到設定密碼信。");
      must(link.origin === session.settings.baseUrl.origin, "信裡的連結不是 QA 環境的位址。");
      tools.passwordLink = `${link.pathname}${link.hash}`;
      await session.page.goto(tools.passwordLink);
      const card = setPasswordCard(session.page, "設定密碼");
      await setNewPassword(card, passphraseOf(session.settings, session.person.key), "設定密碼");
      await expect(card.getByRole("status")).toBeVisible();
      return `收到 ${String(mails.length)} 封信，連結打得開，密碼設定完成。`;
    },
  },
  {
    id: "link-works-once",
    title: "同一條設定密碼連結不能用第二次",
    clause: "規格 06-01 06-01-S29",
    how: ["設定密碼之後，再打開同一條連結"],
    expected: "顯示「連結無法使用」",
    forbidden: true,
    security: "一次性連結",
    async run(session, tools) {
      await session.page.goto("about:blank");
      await session.page.goto(tools.passwordLink);
      await expect(session.page.getByText(/連結無法使用/).first()).toBeVisible();
      return "看到「連結無法使用」。";
    },
  },
  signInCheck(),
  {
    id: "no-user-management",
    title: "平台成員進不了使用者管理",
    clause: "規格 06-01 06-01-S04、06-01-S05",
    how: ["以這個帳號登入", "直接打開使用者管理的網址", "不經過頁面直接讀取帳號清單"],
    expected: "回到儀表板；直接讀取也拿不到任何帳號資料",
    forbidden: true,
    security: "帳號資料的授權",
    async run(session) {
      await session.page.goto(PAGE_PATH);
      await expect(session.page).toHaveURL(/\/dashboard\/dashboard/);
      await expect(table(session.page)).toHaveCount(0);
      return `被帶回儀表板；${await expectRefused(session, "GET", "/api/v1/users")}。`;
    },
  },
];

export const accounts = {
  key: "accounts",
  name: "帳號",
  snapshot: "帳號建好後",
  parts: [
    { role: "admin", after: [], once: true, checks: adminChecks },
    ...INVITED.map(({ key }) => ({
      role: key,
      after: ["accounts/admin"],
      once: true,
      checks: invitedChecks,
    })),
  ],
};
