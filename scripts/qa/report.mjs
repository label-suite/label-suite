// report.mjs — puts one run's results and findings together as a report in Chinese (#1489).
//
// A stage nobody walked and a check nobody reached are listed as 「未測」 and never counted as
// passed. A failure with a security area gets no issue draft: Critical and High findings must not
// go into a public issue (AGENTS.md §Issue types and titles).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { TASK_NAME } from "./demo-data.mjs";
import { PEOPLE, readPassphrases, redact } from "./people.mjs";
import { FAILED, PASSED, UNTESTED, readResults, untested } from "./runner.mjs";
import { LATER_STAGES, STAGES, partId } from "./stages/index.mjs";

const NOT_RUN = "這次沒有跑這個部分";

/** What a machine cannot settle, for the maintainer to look at himself. */
const FOR_PEOPLE = [
  "真的 iPhone 與 Safari：QA 只用電腦版的 Chromium",
  "操作手感：動畫、捲動、點擊的反應快不快",
  "信件在真的信箱裡長什麼樣子：QA 的信只到假寄信服務",
  "多人同時操作：QA 的角色是一個接一個走，沒有同時送出",
  "PostgreSQL：這一版只用 SQLite",
];

/** Every part of every stage with its checks; a part without results is all 「未測」. */
export function collect(runDir) {
  return STAGES.map((stage) => ({
    ...stage,
    parts: stage.parts.map((part) => {
      const id = partId(part);
      const stored = readResults(runDir, stage.key, id);
      const checks = part.checks.map(
        (check) => stored?.checks.find((each) => each.id === check.id) ?? untested(check, NOT_RUN),
      );
      return { id, role: part.role, walked: stored !== null, checks };
    }),
  }));
}

/** Whether every part of the stage `key` was walked in this run, and every check of it passed. */
export function stageOutcome(runDir, key) {
  const { parts } = collect(runDir).find((stage) => stage.key === key);
  return {
    complete: parts.every(({ walked }) => walked),
    passed: parts.every(({ checks }) => checks.every(({ status }) => status === PASSED)),
  };
}

/** What the agents saw that no check looks for. */
export function readFindings(runDir) {
  const dir = join(runDir, "findings");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")));
}

/** Counts by status. */
export function countStatuses(checks) {
  const count = (status) => checks.filter((check) => check.status === status).length;
  return { passed: count(PASSED), failed: count(FAILED), untested: count(UNTESTED) };
}

const roleName = (key) => PEOPLE.find((each) => each.key === key)?.name ?? key;
const cell = (text) => String(text).replaceAll("|", "\\|").replaceAll("\n", "<br>");
const list = (items) => items.map((item, index) => `${String(index + 1)}. ${item}`).join("\n");

/** The checks that failed and the agents' findings, as one list of problems. */
export function problemsOf(stages, findings) {
  const failed = stages.flatMap((stage) =>
    stage.parts.flatMap((part) =>
      part.checks
        .filter(({ status }) => status === FAILED)
        .map((check) => ({ ...check, stage: stage.name, role: part.role })),
    ),
  );
  const seen = findings.map((finding) => ({
    ...finding,
    stage: STAGES.find(({ key }) => key === finding.stage)?.name ?? finding.stage,
  }));
  return [...failed, ...seen];
}

function describeProblem(problem, index, commit) {
  // A failed check's title says what should hold; a finding's says what is wrong.
  const title = problem.status === FAILED ? `沒有做到「${problem.title}」` : problem.title;
  const head = `### 問題 ${String(index + 1)}：${title}`;
  const facts = [
    `- **階段與角色**：${problem.stage}，${roleName(problem.role)}`,
    `- **規格條文**：${problem.clause}`,
    `- **預期**：${problem.expected}`,
  ];
  const picture =
    typeof problem.screenshot === "string" ? [`\n![${problem.title}](${problem.screenshot})`] : [];
  if (problem.security !== undefined) {
    return [
      head,
      "",
      `**SECURITY ESCALATION REQUIRED**：範圍是「${problem.security}」。`,
      "",
      "這可能是資安問題，請不要開公開的 issue；先由維護者判斷嚴重程度，再決定走私下通報還是一般的 [Bug] 單。",
      "",
      ...facts,
      `- **細節**：只留在這台電腦的 ${"`results/`"} 裡，沒有寫進報告`,
      "",
      "**重現步驟**",
      "",
      list(problem.how),
    ].join("\n");
  }
  const draft = [
    "## 📌 問題描述",
    `${title}。`,
    "",
    "## 🔁 重現步驟",
    `以「${roleName(problem.role)}」操作（QA 環境，程式版本 ${commit}）：`,
    list(problem.how),
    "",
    "## ✅ 預期結果 vs ❌ 實際結果",
    `**預期結果：** ${problem.expected}（${problem.clause}）`,
    `**實際結果：** ${problem.actual}`,
    "",
    "## 🤖 Opened by",
    `Agent: QA 團隊 | Context: 階段「${problem.stage}」`,
  ].join("\n");
  return [
    head,
    "",
    ...facts,
    `- **實際**：${problem.actual}`,
    ...picture,
    "",
    "**重現步驟**",
    "",
    list(problem.how),
    "",
    "<details><summary>[Bug] 單草稿（還沒有開單，請維護者確認）</summary>",
    "",
    `標題：\`[Bug] ${problem.stage}: ${title}\``,
    "",
    "````markdown",
    draft,
    "````",
    "",
    "</details>",
    ...(problem.detail === undefined || problem.detail === problem.actual
      ? []
      : [
          "",
          "<details><summary>檢查程式的原始訊息</summary>",
          "",
          "```text",
          problem.detail,
          "```",
          "",
          "</details>",
        ]),
  ].join("\n");
}

/** One sentence that says how it went; it never calls something that was not walked a pass. */
export function verdictOf({ passed, failed, untested: left }, problems) {
  const later = `另外 ${String(LATER_STAGES.length)} 個階段（${LATER_STAGES.map(({ name }) => name).join("、")}）還沒有檢查，不算通過。`;
  if (problems > 0) {
    return `**有問題**：找到 ${String(problems)} 個問題（${String(failed)} 項檢查失敗），${String(passed)} 項通過，${String(left)} 項未測。${later}`;
  }
  if (left > 0) {
    return `**沒有走完**：走過的 ${String(passed)} 項通過，還有 ${String(left)} 項未測，所以不能說第一版範圍通過。${later}`;
  }
  return `**第一版範圍通過**：${String(passed)} 項檢查全部通過。${later}`;
}

/** The report's text. */
export function renderReport({ run, stages, findings, state, commit, settings, passphrases }) {
  const checks = stages.flatMap(({ parts }) => parts.flatMap((part) => part.checks));
  const counts = countStatuses(checks);
  const problems = problemsOf(stages, findings);
  const lines = [
    `# QA 報告 ${run}`,
    "",
    verdictOf(counts, problems.length),
    "",
    "## 這次怎麼跑的",
    "",
    `- 程式版本：${commit}`,
    `- 資料庫：${settings.database}，QA 自己的檔案，不是開發用的資料庫`,
    "- IAA：用平台真正的算法，沒有開替身",
    `- 任務：${TASK_NAME}`,
    "- 每個角色用自己的瀏覽器，從登入頁登入",
    "",
    "## 各階段結果",
    "",
    "| 階段 | 通過 | 失敗 | 未測 |",
    "| :--- | ---: | ---: | ---: |",
    ...stages.map(({ name, parts }) => {
      const each = countStatuses(parts.flatMap((part) => part.checks));
      return `| ${name} | ${String(each.passed)} | ${String(each.failed)} | ${String(each.untested)} |`;
    }),
    ...LATER_STAGES.map(({ name, reason }) => `| ${name} | — | — | 未測：${reason} |`),
    "",
    "## 找到的問題",
    "",
    ...(problems.some(({ security }) => security !== undefined)
      ? [
          "**這次有可能的資安問題。** 其他問題可能是同一個原因造成的，請先看標明 `SECURITY ESCALATION REQUIRED` 的那幾項，再決定要不要開單。",
          "",
        ]
      : []),
    problems.length === 0
      ? "走過的範圍裡沒有找到問題。"
      : problems.map((problem, index) => describeProblem(problem, index, commit)).join("\n\n"),
    "",
    "## 預期的 IAA 與仲裁筆數",
    "",
  ];
  if (state.expected === undefined) {
    lines.push("還沒有算：要三位標記員都送出之後，才知道這一回合抽到哪 10 筆。");
  } else {
    const { alphaShown, threshold, verdict, disputes, disputedItems } = state.expected;
    lines.push(
      `- 抽到的是示範資料第 ${state.drawn.join("、")} 筆，每筆三個人標`,
      `- 預期 IAA：${alphaShown}（Krippendorff's Alpha nominal；門檻 ${threshold.toFixed(2)}，${verdict}）`,
      `- 預期進仲裁：${String(disputes)} 份標記，分布在 ${String(disputedItems.length)} 筆${disputedItems.length === 0 ? "" : `（第 ${disputedItems.map(({ no }) => no).join("、")} 筆）`}`,
      "- 這兩個數字由 QA 自己的算法算出，還沒有和平台核對；要等審核與 IAA 確認納入 QA 之後才核對",
    );
  }
  lines.push(
    "",
    "## 仍要人工確認",
    "",
    ...FOR_PEOPLE.map((item) => `- ${item}`),
    "",
    "## 每一步的結果",
    "",
  );
  for (const stage of stages) {
    lines.push(`### ${stage.name}`, "");
    if (stage.parts.every(({ walked }) => !walked)) {
      lines.push("這次沒有跑，全部未測。", "");
      continue;
    }
    for (const part of stage.parts) {
      const again = part.id === part.role ? "" : "（其他人都做完之後再看一次）";
      lines.push(
        `**${roleName(part.role)}${again}**`,
        "",
        "| 結果 | 檢查 | 規格條文 | 預期 | 實際 | 截圖 |",
        "| :--- | :--- | :--- | :--- | :--- | :--- |",
        ...part.checks.map((check) => {
          const hidden = check.status === FAILED && check.security !== undefined;
          const actual = hidden ? "和預期不同；細節見上面的問題" : check.actual;
          const kind = check.forbidden ? "（不該做得到）" : "";
          const shot = check.screenshot === null || hidden ? "—" : `[看圖](${check.screenshot})`;
          return `| ${check.status} | ${cell(check.title)}${kind} | ${cell(check.clause)} | ${cell(check.expected)} | ${cell(actual)} | ${shot} |`;
        }),
        "",
      );
    }
  }
  return redact(lines.join("\n"), passphrases);
}

/** The checkout's commit, and whether the program differs from it. */
export function describeCommit(root) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const changed = git("status", "--porcelain", "--", "backend/app", "frontend/src") !== "";
  return `${git("rev-parse", "--short", "HEAD")}${changed ? "，而且產品程式有還沒提交的改動" : ""}`;
}

/** Writes report.md for the run and returns its path and counts. */
export function writeReport(settings, run, state) {
  const runDir = join(settings.runDir, run);
  const stages = collect(runDir);
  const findings = readFindings(runDir);
  const text = renderReport({
    run,
    stages,
    findings,
    state,
    commit: describeCommit(settings.root),
    settings,
    passphrases: readPassphrases(settings),
  });
  const path = join(runDir, "report.md");
  writeFileSync(path, `${text}\n`);
  const counts = countStatuses(stages.flatMap(({ parts }) => parts.flatMap((part) => part.checks)));
  return {
    path,
    counts,
    problems: problemsOf(stages, findings).length,
    verdict: verdictOf(counts, problemsOf(stages, findings).length),
  };
}
