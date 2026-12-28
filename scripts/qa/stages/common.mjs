// common.mjs — what the stages of the QA walk share (#1489): signing in, trying something that must
// be refused, and looking for a value a person must not be given.
import { DENIED_NOTICE, detailHref } from "../../../e2e/shared/task-detail-page.ts";
import { expect } from "../../../e2e/shared/fixtures/index.ts";
import { toast } from "../../../e2e/shared/task-list-page.ts";
import { GOLD_MARK, GOLD_NOTE_MARK, PROTECTED_COLUMNS, reasonMark } from "../demo-data.mjs";
import { PEOPLE } from "../people.mjs";

export { expect, toast };

/** Fails the check with `message` unless `condition` holds. */
export function must(condition, message) {
  if (!condition) throw new Error(message);
}

/** Signing in on the sign-in page: the first check of every part but the invitations. */
export function signInCheck() {
  return {
    id: "sign-in",
    title: "從登入頁用電子郵件與密碼登入",
    clause: "規格 01-01 §用 Email 與密碼登入",
    how: ["打開登入頁", "輸入這個角色的電子郵件與密碼", "按「登入」"],
    expected: "進入儀表板",
    needed: true,
    async run(session) {
      await session.signIn();
      return "登入成功，停在儀表板。";
    },
  };
}

/**
 * Expects that the API refuses, with one of `statuses`, and returns what it said. Only the
 * platform's own refusal counts, which carries a code: a proxy or a web server that turned the call
 * away would say nothing about what the person may do.
 */
export async function expectRefused(session, method, path, data, statuses = [403, 404]) {
  const answer = await session.api(method, path, data);
  const call = `${method} ${path.split("?")[0].replace(/[0-9a-f-]{36}/g, "<ID>")}`;
  must(
    statuses.includes(answer.status),
    `直接呼叫 ${call}：預期被拒絕（${statuses.join(" 或 ")}），實際回 ${String(answer.status)}。`,
  );
  must(
    typeof answer.code === "string",
    `直接呼叫 ${call} 回 ${String(answer.status)}，但不是平台自己的回應，不能當成被拒絕。`,
  );
  return `直接呼叫也被拒絕（${String(answer.status)} ${answer.code}）`;
}

/** The marks of what nobody but the scoring process may read. */
export const ANSWER_MARKS = [GOLD_MARK, GOLD_NOTE_MARK];

/**
 * What the person called `key` must not be given. For an annotator: the answers, their columns, and
 * the others' work. The administrator has no part in the task, so no annotator's work is for him.
 * The leader and the reviewers may read the work, never the answers.
 */
export function marksHiddenFrom(key) {
  if (PEOPLE.find((each) => each.key === key)?.answers === undefined) {
    if (key !== "admin") return ANSWER_MARKS;
    const annotators = PEOPLE.filter(({ answers }) => answers !== undefined);
    return [...ANSWER_MARKS, ...annotators.map(({ answers }) => reasonMark(answers))];
  }
  const others = PEOPLE.filter((each) => each.answers !== undefined && each.key !== key);
  return [
    ...ANSWER_MARKS,
    ...PROTECTED_COLUMNS,
    ...others.flatMap(({ answers, name, email }) => [reasonMark(answers), name, email]),
  ];
}

/**
 * Where any of `marks` shows: in the API answers received so far or in the page as it is now.
 * The value itself is never returned, only which kind of mark it was and where.
 */
export function findMarks(marks, answers, pageText) {
  const places = answers.map(({ method, path, body }) => ({
    where: `${method} ${path.split("?")[0].replace(/[0-9a-f-]{36}/g, "<ID>")} 的回應`,
    text: body,
  }));
  places.push({ where: "目前的畫面", text: pageText });
  const found = new Set();
  for (const { where, text } of places) {
    for (const mark of marks) if (text.includes(mark)) found.add(`${where}有「${mark}」`);
  }
  return [...found];
}

/**
 * Whether `text` holds a protected value itself, not only the name of its mark: every value goes on
 * with a dash and a number after the mark, which the checks' own messages never do.
 */
export function holdsValue(marks, text) {
  return marks.some((mark) => new RegExp(`${mark}-\\d`).test(text));
}

/** The whole document and the text of every field, as the person's browser holds it. */
export async function pageText(page) {
  return page.evaluate(() => {
    const fields = [...document.querySelectorAll("input, textarea")].map((field) => field.value);
    return [document.documentElement.outerHTML, ...fields].join("\n");
  });
}

/** Nobody is given a standard answer: the check every part of a person with a role ends with. */
export function noAnswersCheck(role) {
  return {
    id: "no-standard-answers",
    title: `${role}拿到的畫面與 API 回應都沒有標準答案`,
    clause: "PRD §權限矩陣（標準答案的讀取不屬於任何使用者角色）",
    how: ["走完這個角色的步驟", "在這段時間收到的每一個 API 回應與最後的畫面裡找標準答案的記號"],
    expected: "一個記號都沒有",
    forbidden: true,
    security: "標準答案的隔離",
    async run(session) {
      const answers = await session.answers();
      must(answers.length > 0, "沒有收到任何 API 回應，這項檢查沒有對象。");
      const found = findMarks(ANSWER_MARKS, answers, await pageText(session.page));
      must(found.length === 0, `找到不該給的內容：${found.join("；")}`);
      return `檢查了 ${String(answers.length)} 個 API 回應與目前的畫面，都沒有標準答案。`;
    },
  };
}

/** An annotator, or anybody without a role that reads it, is turned away from the task detail. */
export function taskDetailRefusedCheck() {
  return {
    id: "task-detail-refused",
    title: "標記員打不開任務詳情",
    clause: "規格 03-03 03-03-S05",
    how: ["以標記員登入", "直接打開這個任務的任務詳情網址"],
    expected: "回到任務列表並看到「無權限檢視任務詳情」；直接呼叫 API 也被拒絕",
    forbidden: true,
    security: "任務詳情的授權",
    async run(session, { state }) {
      await session.page.goto(detailHref(state.taskId));
      await expect(session.page).toHaveURL(/\/task-management\/task-list/);
      await expect(toast(session.page).filter({ hasText: DENIED_NOTICE })).toHaveCount(1);
      const refused = await expectRefused(
        session,
        "GET",
        `/api/v1/tasks/${state.taskId}/task-settings-detail`,
      );
      return `被帶回任務列表，看到「${DENIED_NOTICE}」；${refused}。`;
    },
  };
}
