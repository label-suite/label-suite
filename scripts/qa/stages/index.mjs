// index.mjs — the stages of the QA walk, in order (#1489).
import { RefusedError } from "../settings.mjs";
import { accounts } from "./accounts.mjs";
import { annotate } from "./annotate.mjs";
import { members, task, trial } from "./task.mjs";

/** What the first version walks. */
export const STAGES = [accounts, task, members, trial, annotate];

/** What is not walked yet. The report lists each as 「未測」 with the reason, never as passed. */
export const LATER_STAGES = [
  { key: "review", name: "審核", reason: "QA 團隊第一版只到標記送出，審核還沒有檢查" },
  { key: "arbitration", name: "仲裁", reason: "QA 團隊第一版只到標記送出，仲裁還沒有檢查" },
  {
    key: "iaa",
    name: "IAA 確認",
    reason: "QA 團隊第一版只到標記送出；預期的 IAA 與仲裁筆數已經算好，還沒有和平台核對",
  },
  { key: "official", name: "正式標記", reason: "QA 團隊第一版只到標記送出，正式標記還沒有檢查" },
  {
    key: "export",
    name: "匯出與統計分析",
    reason: "QA 團隊第一版只到標記送出，匯出與統計還沒有檢查",
  },
];

/** How a part is named: by its role, or by its own id when a role has two in one stage. */
export const partId = (part) => part.id ?? part.role;

/** The stage called `key`, by its key or its Chinese name. */
export function stageOf(key) {
  const later = LATER_STAGES.find((each) => each.key === key || each.name === key);
  if (later !== undefined) throw new RefusedError(`「${later.name}」是未測：${later.reason}。`);
  const stage = STAGES.find((each) => each.key === key || each.name === key);
  if (stage === undefined) {
    const known = [...STAGES, ...LATER_STAGES].map((each) => `${each.key}（${each.name}）`);
    throw new RefusedError(`沒有「${String(key)}」這個階段。有的是：${known.join("、")}。`);
  }
  return stage;
}

/** The parts of `stage` to walk: all of them, or the one called `id`. */
export function partsOf(stage, id) {
  if (id === undefined) return stage.parts;
  const part = stage.parts.find((each) => partId(each) === id);
  if (part === undefined) {
    throw new RefusedError(
      `「${stage.name}」沒有「${id}」要走的部分。有的是：${stage.parts.map(partId).join("、")}。`,
    );
  }
  return [part];
}
