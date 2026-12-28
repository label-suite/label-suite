// browse.mjs — `pnpm run qa browse`: lets a role look further than the checks, in its own browser
// and through the real sign-in page (#1489).
//
// Each --do is one action, carried out in order. What it brought back is searched for standard
// answers and for work this role must not see before any of it is printed, as in the checks.
import { rmSync } from "node:fs";
import { join } from "node:path";

import { readPassphrases, redact } from "./people.mjs";
import { BOUNDARY } from "./runner.mjs";
import { findMarks, marksHiddenFrom, pageText } from "./stages/common.mjs";
import { RefusedError } from "./settings.mjs";

export const ACTIONS = `  open <path>                      open an address of the platform, e.g. open /dashboard/dashboard
  click <role> <name>              click the control with that ARIA role and name
  fill <name> = <text>             type into the field with that label
  press <key>                      press a key, e.g. press Enter
  text                             print the page's address and visible text
  shot <name>                      save a picture in the run's folder
  api <METHOD> <path> [<json>]     call the API with this person's session`;

const TEXT_LIMIT = 6000;

/** One action's name and the rest of its words. */
export function parseAction(line) {
  const [, name, rest = ""] = /^\s*(\S+)\s*([\s\S]*)$/.exec(line) ?? [];
  switch (name) {
    case "open":
      if (!/^\/(?!\/)/.test(rest))
        throw new RefusedError("open 只收平台裡的路徑，要以一個 / 開頭。");
      return { name, path: rest };
    case "click": {
      const words = /^(\S+)\s+(\S[\s\S]*)$/.exec(rest);
      if (words === null) throw new RefusedError("click 要寫角色與名稱，例如 click button 儲存。");
      return { name, role: words[1], label: words[2].trim() };
    }
    case "fill": {
      const words = /^(.+?)\s*=\s*([\s\S]*)$/.exec(rest);
      if (words === null) throw new RefusedError("fill 要寫欄位與內容，例如 fill 姓名 = 王小明。");
      return { name, label: words[1], text: words[2] };
    }
    case "press":
      return { name, key: rest };
    case "text":
      return { name };
    case "shot":
      if (!/^[\w-]{1,40}$/.test(rest)) throw new RefusedError("shot 的名稱只能用英數字與連字號。");
      return { name, file: rest };
    case "api": {
      const words = /^(GET|POST|PUT|DELETE)\s+(\/api\/v1\/\S+)\s*([\s\S]*)$/.exec(rest);
      if (words === null) throw new RefusedError("api 要寫方法與 /api/v1/ 開頭的路徑。");
      const [, method, path, body] = words;
      return { name, method, path, body: body === "" ? undefined : JSON.parse(body) };
    }
    default:
      throw new RefusedError(`看不懂「${line}」。可以用的是：\n${ACTIONS}`);
  }
}

const shotName = (session, action) => `browse--${session.person.key}--${action.file}.png`;
const shotPath = (session, action, runDir) => join(runDir, "shots", shotName(session, action));

async function act(session, action, runDir) {
  const { page } = session;
  switch (action.name) {
    case "open":
      await page.goto(action.path);
      await page.waitForLoadState("networkidle");
      return `在 ${new URL(page.url()).pathname}`;
    case "click":
      await page.getByRole(action.role, { name: action.label, exact: true }).first().click();
      return `按了「${action.label}」`;
    case "fill":
      await page.getByLabel(action.label, { exact: true }).first().fill(action.text);
      return `填了「${action.label}」`;
    case "press":
      await page.keyboard.press(action.key);
      return `按了 ${action.key}`;
    case "text": {
      const { pathname, search } = new URL(page.url());
      const text = await page.locator("body").innerText();
      return `${pathname}${search}\n${text.slice(0, TEXT_LIMIT)}`;
    }
    case "shot": {
      await page.screenshot({ path: shotPath(session, action, runDir) });
      return `存成 shots/${shotName(session, action)}`;
    }
    default: {
      const answer = await session.api(action.method, action.path, action.body);
      return `${String(answer.status)}\n${answer.body.slice(0, TEXT_LIMIT)}`;
    }
  }
}

/** What to say instead of a content the person must not be given. */
const HIDDEN =
  "看到了這個角色不該拿到的內容，所以沒有顯示、沒有留下截圖，也不繼續。已記成可能的資安問題。";

/**
 * Signs in and carries the actions out. Nothing an action brought back is printed before it was
 * searched for what this person must not be given, and no picture is kept of a page that shows it.
 *
 * @param {(finding: { title: string, clause: string, expected: string, actual: string,
 *   security: string, how: string[] }) => void} record keeps a security problem for the report
 * @returns {Promise<boolean>} whether nothing of the kind was seen and the browser stayed inside
 */
export async function browse(session, lines, runDir, log, record) {
  const actions = lines.map(parseAction);
  const marks = marksHiddenFrom(session.person.key);
  const say = (text) => log(redact(text, readPassphrases(session.settings)));
  const leaks = async (output) => [
    ...findMarks(marks, await session.answers(), await pageText(session.page)),
    ...findMarks(marks, [], output),
  ];
  const how = [`以「${session.person.name}」登入`];
  let clean = true;
  /** Records what was found and says so without showing it. */
  const alarm = (found) => {
    clean = false;
    // The content can have been there before it was noticed.
    for (const action of actions) {
      if (action.name === "shot") rmSync(shotPath(session, action, runDir), { force: true });
    }
    say(HIDDEN);
    record({
      title: "自己多看時，看到這個角色不該拿到的內容",
      clause: "規格 04-01 04-01-S35、04-01-S106；PRD §權限矩陣",
      expected: "看不到標準答案，也看不到不該給這個角色的標記",
      actual: [...new Set(found)].join("；"),
      security: "標準答案與標記員之間的隔離",
      how: [...how],
    });
  };

  await session.signIn();
  for (const [index, action] of actions.entries()) {
    say(`> ${lines[index]}`);
    how.push(lines[index]);
    if (action.name === "shot") {
      // The page can have changed since the last action was searched.
      const found = await leaks("");
      if (found.length > 0) {
        alarm(found);
        break;
      }
    }
    let output;
    let failure = null;
    try {
      output = await act(session, action, runDir);
    } catch (error) {
      failure = error;
      output = String(error?.message ?? error);
    }
    const found = await leaks(output);
    if (found.length > 0) {
      alarm(found);
      break;
    }
    if (failure !== null) throw failure;
    say(output);
  }

  const breaches = session.breaches();
  if (breaches.length > 0) {
    clean = false;
    say(`瀏覽器離開了 QA 環境：${breaches.join("；")}。已記成可能的資安問題。`);
    record({
      title: "自己多看時，瀏覽器離開了 QA 環境",
      clause: BOUNDARY.clause,
      expected: BOUNDARY.expected,
      actual: breaches.join("；"),
      security: BOUNDARY.security,
      how: [...how],
    });
  }
  return clean;
}
