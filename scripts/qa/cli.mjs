#!/usr/bin/env node
// cli.mjs — `pnpm run qa`: the QA environment and the walk of the QA team (#1489).
//
// The environment is started once and stays up while the roles are walked one after another, each
// in a browser of its own. What the commands do, and how `/qa` uses them, is in
// docs/development/workflow/qa-team.mdx.
import {
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

import { inheritedServiceNames } from "../../e2e/shared/inherited-services.ts";
import { ACTIONS, browse } from "./browse.mjs";
import { PEOPLE, personOf, readPassphrases } from "./people.mjs";
import {
  isListening,
  runningServers,
  serversOf,
  startServers,
  startTimeOf,
  stopServers,
} from "./processes.mjs";
import { VERSION_FILE, stageOutcome, writeReport } from "./report.mjs";
import {
  PASSED,
  checksOf,
  recordFinding,
  runChecks,
  untested,
  wasBreached,
  writeResults,
} from "./runner.mjs";
import { openSession } from "./session.mjs";
import { RefusedError, claimHome, isQaHome, qaSettings, requireHome } from "./settings.mjs";
import {
  checkRestorable,
  clearWork,
  databaseRevision,
  listSnapshots,
  restoreSnapshot,
  saveSnapshot,
} from "./snapshots.mjs";
import { STAGES, partId, partsOf, stageOf } from "./stages/index.mjs";
import { assertSameVersion, productVersion, readVersion, writeVersion } from "./version.mjs";

const USAGE = `用法：pnpm run qa <指令>

環境
  start                       啟動 QA 自己的資料庫、後端、前端與假寄信服務
  stop                        停止（資料保留）
  status                      看有沒有在跑、做到哪個階段、有哪些快照
  reset                       停止並清空 QA 的資料庫、上傳檔、帳號與進度；快照與報告保留
  save <名稱>                  存一份快照
  restore <名稱>               還原快照；資料庫版本和現在的程式不同時會拒絕

走流程
  begin                       開始一次新的紀錄
  parts <階段>                 列出這個階段每個角色要走的部分
  run <階段|all> [--part <部分>] [--headed]
                              走一個階段（或全部），可以只走一個部分
  browse --role <角色> --do <動作> [--do <動作> …] [--headed]
                              以這個角色登入後自己多看幾步
  finding --role <角色> --stage <階段> --title <一句話> --clause <條文> --expected <預期>
          --actual <實際> --how <步驟> [--how <步驟> …] [--shot shots/<檔名>] [--security <範圍>]
                              記下檢查以外看到的問題
  report                      產生這次的報告

階段：${STAGES.map(({ key, name }) => `${key}（${name}）`).join("、")}
角色：${PEOPLE.map(({ key }) => key).join("、")}
browse 的動作：
${ACTIONS}

環境變數：QA_HOME（資料夾）、QA_WEB_PORT、QA_API_PORT、QA_MAIL_PORT、QA_DATABASE（第一版只有 sqlite）
`;

/** The commands that start the servers. */
const STARTING = new Set(["start", "restore"]);

/** Throws when the shell names a service of somebody else; only names are said, never a value. */
function requireOwnServices(settings, env) {
  const names = inheritedServiceNames(serversOf(settings), env);
  if (names.length > 0) {
    throw new RefusedError(
      `終端機裡設了 ${names.join("、")}，QA 環境只用自己的服務。先用 unset 拿掉再試。`,
    );
  }
}

const RUN_ID = /^\d{8}-\d{6}$/;

/** What the walk has done so far, kept beside the database it was done in. */
function readState(settings) {
  if (!existsSync(settings.statePath)) return { done: [] };
  return JSON.parse(readFileSync(settings.statePath, "utf8"));
}

function writeState(settings, state) {
  writeFileSync(settings.statePath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}

/** Local time as a run's name, e.g. 20261228-170502. */
function runIdAt(now) {
  const two = (value) => String(value).padStart(2, "0");
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(two).join("");
  return `${date}-${[now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join("")}`;
}

function beginRun(settings) {
  const run = runIdAt(new Date());
  mkdirSync(join(settings.runDir, run, "shots"), { recursive: true });
  writeVersion(join(settings.runDir, run, VERSION_FILE), productVersion(settings.root));
  return run;
}

/** The newest run, or a new one. */
function currentRun(settings) {
  if (!existsSync(settings.runDir)) return beginRun(settings);
  const runs = readdirSync(settings.runDir).filter((name) => RUN_ID.test(name));
  return runs.sort().at(-1) ?? beginRun(settings);
}

/** Holds the walk's lock while `work` runs: one browser at a time, and no reset under it. */
async function withLock(settings, work) {
  requireHome(settings.home);
  if (existsSync(settings.runLockPath)) {
    const holder = JSON.parse(readFileSync(settings.runLockPath, "utf8"));
    if (startTimeOf(holder.pid) === holder.startedAt) {
      throw new RefusedError("另一個 qa 指令正在跑，等它結束再試。");
    }
    rmSync(settings.runLockPath, { force: true });
  }
  const file = openSync(settings.runLockPath, "wx", 0o600);
  writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: startTimeOf(process.pid) }));
  closeSync(file);
  try {
    return await work();
  } finally {
    rmSync(settings.runLockPath, { force: true });
  }
}

function requireRunning(settings) {
  if (runningServers(settings).length !== serversOf(settings).length) {
    throw new RefusedError("QA 環境沒有在跑。先執行 pnpm run qa start。");
  }
}

/** Throws unless the servers and the run have the program as it is now. */
function requireVersion(settings, run) {
  assertSameVersion({
    now: productVersion(settings.root),
    serving: readVersion(settings.servingPath),
    begun: readVersion(join(settings.runDir, run, VERSION_FILE)),
  });
}

/** The newest stage anything was done in, which is where a look around belongs. */
function stageReached({ done }) {
  const reached = STAGES.filter(({ key }) => done.some((each) => each.startsWith(`${key}/`)));
  return (reached.at(-1) ?? STAGES[0]).key;
}

/** Walks one part; returns whether every check passed. */
async function walkPart({ settings, stage, part, run, headed, log }) {
  const id = partId(part);
  const runDir = join(settings.runDir, run);
  const state = readState(settings);
  const key = `${stage.key}/${id}`;
  log(`\n== ${stage.name}：${personOf(part.role).name}（${id}）`);

  const missing = part.after.filter((each) => !state.done.includes(each));
  if (missing.length > 0) {
    const reason = `沒有做到這一步：前面的 ${missing.join("、")} 還沒有通過。`;
    writeResults(
      runDir,
      stage.key,
      id,
      checksOf(part).map((check) => untested(check, reason)),
    );
    log(`未測：${reason}`);
    return false;
  }
  if (part.once === true && state.done.includes(key)) {
    throw new RefusedError(
      `「${stage.name}」的 ${id} 在目前的資料庫已經做過。要再走一次，先還原這個階段之前的快照（pnpm run qa status 會列出），或用 reset 清空。`,
    );
  }

  if (wasBreached(runDir, stage.key, id)) {
    throw new RefusedError(
      `「${stage.name}」的 ${id} 在這次的紀錄裡離開過 QA 環境，這個階段不能再算通過。查清楚原因之後，用 begin 開始新的紀錄。`,
    );
  }

  const session = await openSession(settings, personOf(part.role), { headed });
  let results;
  try {
    results = await runChecks({
      settings,
      session,
      stage: stage.key,
      role: id,
      runDir,
      checks: part.checks,
      tools: { state, saveState: () => writeState(settings, state) },
      log,
    });
  } finally {
    await session.close();
  }
  const needed = checksOf(part)
    .filter((check) => check.needed === true)
    .every((check) => results.find(({ id: each }) => each === check.id)?.status === PASSED);
  if (needed && !state.done.includes(key)) {
    state.done.push(key);
    writeState(settings, state);
  }
  return results.every(({ status }) => status === PASSED);
}

/**
 * Keeps the stage's snapshot once every check of all its parts has passed in this run. A stage
 * with a failure is not kept, so that it never takes the place of a good one.
 */
async function keepStage(settings, stage, run, log) {
  const { complete, passed } = stageOutcome(join(settings.runDir, run), stage.key);
  if (!passed) {
    if (complete) {
      log(`「${stage.name}」有檢查沒有通過，所以沒有存快照「${stage.snapshot}」。`);
    }
    return;
  }
  await saveSnapshot(settings, stage.snapshot);
  log(`已存快照「${stage.snapshot}」。`);
}

const commands = {
  async start({ settings, log }) {
    const outcome = await startServers(settings);
    log(outcome === "started" ? "QA 環境起來了。" : "QA 環境本來就在跑。");
    log(`  前端 ${settings.baseUrl.origin}`);
    log(`  帳號與密碼在 ${settings.accountsPath}（不進 repo，請不要貼出去）`);
    log("  看完用 pnpm run qa stop 停止，資料會保留。");
    return 0;
  },

  async stop({ settings, log }) {
    const stopped = await stopServers(settings);
    log(stopped.length === 0 ? "QA 環境沒有在跑。" : `已停止：${stopped.join("、")}。資料保留。`);
    return 0;
  },

  async status({ settings, log }) {
    log(`資料夾：${settings.home}${isQaHome(settings.home) ? "" : "（還沒有建立）"}`);
    const running = runningServers(settings).map(({ name }) => name);
    log(`在跑的服務：${running.join("、") || "沒有"}`);
    for (const url of [settings.baseUrl, settings.apiUrl, settings.mailStubUrl]) {
      if (running.length === 0 && (await isListening(url))) {
        log(`  注意：連接埠 ${url.port} 被別的程式占用`);
      }
    }
    if (existsSync(settings.sqlitePath)) {
      log(`資料庫版本：${String(databaseRevision(settings.sqlitePath))}`);
    }
    const { done } = readState(settings);
    log(`做過的部分：${done.join("、") || "沒有"}`);
    const kept = listSnapshots(settings);
    log(`快照：${kept.map(({ name, savedAt }) => `${name}（${savedAt}）`).join("、") || "沒有"}`);
    return 0;
  },

  async reset({ settings, log }) {
    requireHome(settings.home);
    await withLock(settings, async () => {
      await stopServers(settings);
      clearWork(settings);
    });
    log("已清空 QA 的資料庫、上傳檔、帳號與進度。快照與報告還在。");
    return 0;
  },

  async save({ settings, positionals, log }) {
    const manifest = await withLock(settings, () => saveSnapshot(settings, positionals[0]));
    log(`已存快照「${manifest.name}」，資料庫版本 ${String(manifest.revision)}。`);
    return 0;
  },

  async restore({ settings, positionals, log }) {
    const [name] = positionals;
    requireHome(settings.home);
    // Everything that can refuse comes before the servers are stopped.
    checkRestorable(settings, name);
    await withLock(settings, async () => {
      const wasRunning = (await stopServers(settings)).length > 0;
      restoreSnapshot(settings, name);
      if (wasRunning) await startServers(settings);
    });
    log(`已還原快照「${name}」。`);
    return 0;
  },

  async begin({ settings, log }) {
    claimHome(settings.home);
    log(`這次的紀錄：${join(settings.runDir, beginRun(settings))}`);
    return 0;
  },

  async parts({ positionals, log }) {
    const stage = stageOf(positionals[0]);
    for (const part of stage.parts) {
      log(`${partId(part)}（${personOf(part.role).name}）`);
      for (const check of checksOf(part)) {
        log(`  ${check.id}：${check.title}（${check.clause}）`);
        log(`    預期：${check.expected}`);
      }
    }
    return 0;
  },

  async run({ settings, positionals, values, log }) {
    const [name] = positionals;
    const stages = name === "all" ? STAGES : [stageOf(name)];
    if (name === "all" && values.part !== undefined) {
      throw new RefusedError("--part 只能配一個階段。");
    }
    return withLock(settings, async () => {
      requireRunning(settings);
      const run = currentRun(settings);
      requireVersion(settings, run);
      let good = true;
      for (const stage of stages) {
        for (const part of partsOf(stage, values.part)) {
          const passed = await walkPart({ settings, stage, part, run, headed: values.headed, log });
          good = good && passed;
        }
        await keepStage(settings, stage, run, log);
      }
      return good ? 0 : 1;
    });
  },

  async browse({ settings, values, log }) {
    if (values.role === undefined || values.do === undefined) {
      throw new RefusedError("browse 要有 --role 與至少一個 --do。");
    }
    return withLock(settings, async () => {
      requireRunning(settings);
      const run = currentRun(settings);
      requireVersion(settings, run);
      const runDir = join(settings.runDir, run);
      const person = personOf(values.role);
      const stage = stageReached(readState(settings));
      const record = (finding) =>
        recordFinding(
          runDir,
          { role: person.key, stage, screenshot: null, ...finding },
          readPassphrases(settings),
        );
      const session = await openSession(settings, person, { headed: values.headed });
      try {
        return (await browse(session, values.do, runDir, log, record)) ? 0 : 1;
      } finally {
        await session.close();
      }
    });
  },

  async finding({ settings, values, log }) {
    requireHome(settings.home);
    for (const field of ["role", "stage", "title", "clause", "expected", "actual", "how"]) {
      if (values[field] === undefined) throw new RefusedError(`finding 少了 --${field}。`);
    }
    const runDir = join(settings.runDir, currentRun(settings));
    if (values.shot !== undefined && !existsSync(join(runDir, values.shot))) {
      throw new RefusedError(`找不到截圖 ${values.shot}。`);
    }
    const finding = {
      role: personOf(values.role).key,
      stage: stageOf(values.stage).key,
      title: values.title,
      clause: values.clause,
      expected: values.expected,
      actual: values.actual,
      how: values.how,
      screenshot: values.shot ?? null,
      ...(values.security === undefined ? {} : { security: values.security }),
    };
    recordFinding(runDir, finding, readPassphrases(settings));
    log("記下來了，會寫進報告。沒有開單。");
    return 0;
  },

  async report({ settings, log }) {
    requireHome(settings.home);
    const run = currentRun(settings);
    const { path, verdict } = writeReport(settings, run, readState(settings));
    log(verdict.replaceAll("**", ""));
    log(`報告：${path}`);
    return 0;
  },
};

const OPTIONS = {
  part: { type: "string" },
  role: { type: "string" },
  do: { type: "string", multiple: true },
  headed: { type: "boolean", default: false },
  stage: { type: "string" },
  title: { type: "string" },
  clause: { type: "string" },
  expected: { type: "string" },
  actual: { type: "string" },
  how: { type: "string", multiple: true },
  shot: { type: "string" },
  security: { type: "string" },
  help: { type: "boolean", default: false },
};

/** The command; returns the exit code: 0 done, 1 a check did not pass or an error, 2 refused. */
export async function main(argv = process.argv.slice(2), env = process.env, log = console.log) {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      options: OPTIONS,
      allowPositionals: true,
    });
    const [name, ...rest] = positionals;
    if (values.help || name === undefined) {
      log(USAGE);
      return values.help ? 0 : 2;
    }
    if (!Object.hasOwn(commands, name)) {
      log(`沒有「${name}」這個指令。\n\n${USAGE}`);
      return 2;
    }
    const settings = qaSettings(env);
    if (STARTING.has(name)) requireOwnServices(settings, env);
    return await commands[name]({ settings, positionals: rest, values, log });
  } catch (error) {
    if (error instanceof RefusedError || String(error.code).startsWith("ERR_PARSE_ARGS")) {
      log(`停止：${error.message}`);
      return 2;
    }
    throw error;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
