// browse.mjs — `pnpm run qa browse`: lets a role look further than the checks, in its own browser
// and through the real sign-in page (#1489).
//
// Each --do is one action, carried out in order; what it says is printed. The answers a person
// receives are searched for standard answers on the way, as in the checks.
import { join } from "node:path";

import { ANSWER_MARKS, findMarks, pageText } from "./stages/common.mjs";
import { readPassphrases, redact } from "./people.mjs";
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
      const name = `browse--${session.person.key}--${action.file}.png`;
      await page.screenshot({ path: join(runDir, "shots", name) });
      return `存成 shots/${name}`;
    }
    default: {
      const answer = await session.api(action.method, action.path, action.body);
      return `${String(answer.status)}\n${answer.body.slice(0, TEXT_LIMIT)}`;
    }
  }
}

/** Signs in and carries the actions out; the first one that fails ends it. */
export async function browse(session, lines, runDir, log) {
  const actions = lines.map(parseAction);
  const say = (text) => log(redact(text, readPassphrases(session.settings)));
  await session.signIn();
  for (const [index, action] of actions.entries()) {
    say(`> ${lines[index]}`);
    say(await act(session, action, runDir));
  }
  const found = findMarks(ANSWER_MARKS, await session.answers(), await pageText(session.page));
  if (found.length > 0) say(`注意：收到了標準答案的記號：${found.join("；")}`);
}
