// The QA walk never calls something passed that was not carried out, reports a fault that is there,
// and keeps passwords and security details out of the report (#1489). No browser is started.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";

import { browse, parseAction } from "../qa/browse.mjs";
import { main } from "../qa/cli.mjs";
import { GOLD_MARK, datasetRecords, reasonOf } from "../qa/demo-data.mjs";
import { PEOPLE, passphraseOf, readPassphrases, redact } from "../qa/people.mjs";
import { collect, countStatuses, renderReport, stageOutcome, verdictOf } from "../qa/report.mjs";
import {
  BOUNDARY,
  FAILED,
  NO_PICTURE,
  PASSED,
  UNTESTED,
  checksOf,
  plainReason,
  readFindings,
  recordFinding,
  runChecks,
  wasBreached,
  writeResults,
} from "../qa/runner.mjs";
import { RoleSession } from "../qa/session.mjs";
import { RefusedError, claimHome, qaSettings } from "../qa/settings.mjs";
import { expectRefused, findMarks, marksHiddenFrom } from "../qa/stages/common.mjs";
import { LATER_STAGES, STAGES, partId, partsOf, stageOf } from "../qa/stages/index.mjs";

const root = mkdtempSync(join(tmpdir(), "qa-walk-"));
after(() => rmSync(root, { recursive: true }));

let settings;
let runDir;
let home;
let count = 0;
beforeEach(() => {
  home = join(root, `home-${String((count += 1))}`);
  settings = qaSettings({ QA_HOME: home });
  claimHome(home);
  runDir = join(settings.runDir, "20261228-120000");
  mkdirSync(runDir, { recursive: true });
});

/** A session whose page takes empty pictures; `breaches` is how it left the environment. */
const fakeSession = (breaches = [], more = {}) => ({
  person: PEOPLE[0],
  answers: async () => [],
  page: {
    evaluate: async () => more.shows?.() ?? "",
    screenshot: async ({ path }) => {
      more.taken?.push(path);
      writeFileSync(path, "picture");
    },
  },
  breaches: () => breaches,
});

const check = (id, run, more = {}) => ({
  id,
  title: `檢查 ${id}`,
  clause: "規格 00-00",
  how: ["做這件事"],
  expected: "看到結果",
  run,
  ...more,
});

const walk = (checks, session = fakeSession()) =>
  runChecks({
    settings,
    session,
    stage: "accounts",
    role: "admin",
    runDir,
    checks,
    tools: {},
    log: () => {},
  });

describe("runChecks", () => {
  test("passes only what ran to the end and said what it saw", async () => {
    const results = await walk([
      check("good", async () => "看到了"),
      check("thrown", async () => {
        throw new Error("不一樣");
      }),
      check("silent", async () => undefined),
    ]);
    assert.deepEqual(
      results.map(({ status }) => status),
      [PASSED, FAILED, FAILED, PASSED],
    );
    assert.equal(results[1].actual, "不一樣");
  });

  test("after a needed check fails, the rest are untested, not passed and not run", async () => {
    let ran = false;
    const results = await walk([
      check(
        "needed",
        async () => {
          throw new Error("停在這裡");
        },
        { needed: true },
      ),
      check("later", async () => {
        ran = true;
        return "看到了";
      }),
    ]);
    assert.equal(ran, false);
    assert.equal(results[1].status, UNTESTED);
    assert.match(results[1].actual, /檢查 needed/);
  });

  test("leaving the environment fails the part, stays in the run, and is a security problem", async () => {
    const breach = "連到 QA 環境以外的 http://localhost:8000";
    const results = await walk([check("good", async () => "看到了")], fakeSession([breach]));
    assert.equal(results.at(-1).id, BOUNDARY.id);
    assert.equal(results.at(-1).status, FAILED);
    assert.ok(results.at(-1).security);
    assert.match(results.at(-1).actual, /localhost:8000/);
    assert.equal(wasBreached(runDir, "accounts", "admin"), true);
  });

  test("a breach is stored as soon as it is there, so a run cut short does not lose it", async () => {
    let seen;
    await walk(
      [
        check("one", async () => "看到了"),
        check("two", async () => {
          seen = wasBreached(runDir, "accounts", "admin");
          return "看到了";
        }),
      ],
      fakeSession(["離開了"]),
    );
    assert.equal(seen, true);
  });

  test("a failure whose message holds what the role must not see is hidden and escalated", async () => {
    const [record] = await walk([
      check("shown", async () => {
        throw new Error(`Received: "${datasetRecords()[0].gold_label}"`);
      }),
    ]);
    assert.ok(record.security);
    assert.doesNotMatch(JSON.stringify(record), new RegExp(GOLD_MARK));
  });

  test("no picture is taken of what the role must not see, and none of the part stays", async () => {
    for (const secret of [datasetRecords()[0].gold_label, reasonOf("b", 1)]) {
      const taken = [];
      let shown = "";
      const session = fakeSession([], { taken, shows: () => shown });
      const later = async () => {
        shown = secret;
        return "看到了";
      };
      const results = await walk(
        [
          check("before", async () => "看到了"),
          check("leak", later),
          check("after", async () => {
            shown = "";
            return "看到了";
          }),
        ],
        session,
      );
      assert.equal(taken.length, 1, "only the picture before the content was there was taken");
      assert.deepEqual(readdirSync(join(runDir, "shots")), []);
      for (const each of results.slice(0, 3)) {
        assert.equal(each.screenshot, null);
        assert.equal(each.pictureNote, NO_PICTURE);
      }
      assert.ok(readFindings(runDir).at(-1).security);
    }
    const stored = JSON.stringify([
      readFindings(runDir),
      ...readdirSync(join(runDir, "results")).map((name) =>
        readFileSync(join(runDir, "results", name), "utf8"),
      ),
    ]);
    assert.doesNotMatch(stored, new RegExp(`${GOLD_MARK}-|QA-REASON-B-`));
  });

  test("content that appears while the picture is taken removes it, and an unreadable page has none", async () => {
    let shown = "";
    const session = fakeSession([], { shows: () => shown });
    const take = session.page.screenshot;
    session.page.screenshot = async (options) => {
      await take(options);
      shown = reasonOf("a", 2);
    };
    await walk([check("one", async () => "看到了")], session);
    assert.deepEqual(readdirSync(join(runDir, "shots")), []);

    const gone = fakeSession([], {
      shows: () => {
        throw new Error("closed");
      },
    });
    const [record] = await walk([check("one", async () => "看到了")], gone);
    assert.equal(record.screenshot, null);
  });

  test("a clean page has its picture, and so has the file a person chose herself", async () => {
    const session = fakeSession([], { shows: () => datasetRecords()[0].gold_label });
    const [own] = await walk([check("own", async () => "看到了", { showsOwnFile: true })], session);
    assert.match(own.screenshot, /own\.png$/);
    const [clean] = await walk([check("clean", async () => "看到了")]);
    assert.match(clean.screenshot, /clean\.png$/);
  });

  test("a protected value is taken out of a security check's message and of the log too", async () => {
    const lines = [];
    const gold = datasetRecords()[0].gold_label;
    const [record] = await runChecks({
      settings,
      session: fakeSession(),
      stage: "accounts",
      role: "admin",
      runDir,
      checks: [
        check(
          "secure",
          async () => {
            throw new Error(`Received: ${gold}`);
          },
          { security: "x" },
        ),
      ],
      tools: {},
      log: (line) => lines.push(line),
    });
    assert.ok(!JSON.stringify([record, lines]).includes(gold));
  });

  test("a password never reaches the stored results", async () => {
    const secret = passphraseOf(settings, "admin");
    await walk([
      check("fill", async () => {
        throw new Error(`fill("${secret}") at /account/reset-password#token=abc-DEF_123`);
      }),
    ]);
    const [file] = readdirSync(join(runDir, "results"));
    const stored = readFileSync(join(runDir, "results", file), "utf8");
    assert.ok(!stored.includes(secret) && !stored.includes("abc-DEF_123"));
  });
});

describe("plainReason", () => {
  test("says in a sentence what the browser library says about locators", () => {
    const wrong = `expect(locator).toHaveText(expected) failed
Locator:  getByTestId('ws-progress-text')
Expected: "0 / 10 已送出"
Received: "1 / 10 已送出"`;
    assert.match(plainReason(wrong), /應該是「0 \/ 10 已送出」，實際是「1 \/ 10 已送出」/);
    const missing = `expect(locator).toBeVisible() failed
Locator: getByText('請完成所有標記項目後再送出').first()
Expected: visible
Error: element(s) not found`;
    assert.equal(
      plainReason(missing),
      "等了一段時間，畫面上沒有出現「請完成所有標記項目後再送出」。",
    );
    const never = `locator.click: Timeout 15000ms exceeded.
  - waiting for getByRole('button', { name: '儲存', exact: true })`;
    assert.equal(plainReason(never), "等了一段時間，畫面上沒有出現「儲存」。");
  });

  test("leaves what a check says itself as it is", () => {
    assert.equal(plainReason("「停用」按得下去。"), "「停用」按得下去。");
  });
});

describe("the report", () => {
  const render = (extra = {}) =>
    renderReport({
      run: "20261228-120000",
      stages: collect(runDir),
      findings: [],
      state: { done: [] },
      commit: "abc1234",
      settings,
      passphrases: readPassphrases(settings),
      ...extra,
    });

  /** Stores every check of every part as passed. */
  function passEverything() {
    for (const stage of STAGES) {
      for (const part of stage.parts) {
        const checks = checksOf(part).map((each) => ({
          ...each,
          forbidden: false,
          status: PASSED,
          actual: "看到了",
          screenshot: null,
        }));
        writeResults(runDir, stage.key, partId(part), checks);
      }
    }
  }

  test("a run with nothing in it is not a pass: every check and every later stage is untested", () => {
    const counts = countStatuses(
      collect(runDir).flatMap(({ parts }) => parts.flatMap((p) => p.checks)),
    );
    assert.equal(counts.passed + counts.failed, 0);
    assert.ok(counts.untested > 50);
    const text = render();
    assert.match(text, /沒有走完/);
    for (const { name } of LATER_STAGES) assert.match(text, new RegExp(`\\| ${name} \\|.*未測`));
  });

  test("a complete walk passes the first version's range and still names the later stages", () => {
    passEverything();
    const text = render();
    assert.match(text, /第一版範圍通過/);
    assert.match(text, /還沒有檢查，不算通過/);
  });

  test("a check that was added after the results were stored is untested", () => {
    passEverything();
    const [stage] = STAGES;
    const [part] = stage.parts;
    const kept = checksOf(part)
      .slice(1)
      .map((each) => ({ ...each, status: PASSED, actual: "x" }));
    writeResults(runDir, stage.key, partId(part), kept);
    assert.match(render(), /沒有走完/);
  });

  test("only a stage whose every check passed counts as good, which its snapshot waits for", () => {
    const [stage] = STAGES;
    assert.deepEqual(stageOutcome(runDir, stage.key), { complete: false, passed: false });
    passEverything();
    assert.deepEqual(stageOutcome(runDir, stage.key), { complete: true, passed: true });
    const [part] = stage.parts;
    // A security problem found while looking around spoils the stage as well.
    recordFinding(runDir, { role: "admin", stage: stage.key, security: "x" }, {});
    assert.equal(stageOutcome(runDir, stage.key).passed, false);
    const checks = part.checks.map((each) => ({ ...each, status: PASSED, actual: "x" }));
    checks[1] = { ...checks[1], status: FAILED };
    writeResults(runDir, stage.key, partId(part), checks);
    assert.deepEqual(stageOutcome(runDir, stage.key), { complete: true, passed: false });
  });

  test("a failure has the steps, both sides, the clause and an issue draft nobody opened", () => {
    passEverything();
    const [stage] = STAGES;
    const [part] = stage.parts;
    const checks = checksOf(part).map((each) => ({
      ...each,
      status: PASSED,
      actual: "看到了",
    }));
    checks[2] = { ...checks[2], status: FAILED, actual: "名單是空的", screenshot: "shots/a.png" };
    checks[3] = { ...checks[3], screenshot: null, pictureNote: NO_PICTURE };
    writeResults(runDir, stage.key, partId(part), checks);
    const text = render();
    assert.match(text, /有問題.*1 個問題/);
    assert.match(text, /\[Bug\] 單草稿（還沒有開單/);
    assert.match(text, /名單是空的/);
    assert.ok(text.includes(`| ${NO_PICTURE} |`));
    assert.match(text, /!\[.*\]\(shots\/a\.png\)/);
    assert.ok(text.includes(checks[2].clause) && text.includes(checks[2].how[0]));
  });

  test("a security failure is escalated without its details and without a draft", () => {
    const finding = {
      role: "annotator-a",
      stage: "annotate",
      title: "多給了內容",
      clause: "規格 04-01",
      how: ["打開清單"],
      expected: "沒有",
      actual: "SENSITIVE-DETAIL",
      screenshot: "shots/leak.png",
      security: "標準答案的隔離",
    };
    const text = render({ findings: [finding] });
    assert.match(text, /SECURITY ESCALATION REQUIRED/);
    assert.match(text, /先看標明/);
    assert.doesNotMatch(text, /SENSITIVE-DETAIL|leak\.png|\[Bug\] 單草稿/);
  });

  test("problems outweigh passes in the verdict", () => {
    assert.match(verdictOf({ passed: 90, failed: 1, untested: 0 }, 1), /^\*\*有問題/);
    assert.match(verdictOf({ passed: 90, failed: 0, untested: 1 }, 0), /^\*\*沒有走完/);
    assert.match(verdictOf({ passed: 90, failed: 0, untested: 0 }, 0), /^\*\*第一版範圍通過/);
  });
});

describe("the marks an annotator must not be given", () => {
  const answer = (body) => ({ method: "GET", path: "/api/v1/x?y=1", status: 200, body });

  test("a standard answer, a protected column and another annotator's reason are found", () => {
    const marks = marksHiddenFrom("annotator-a");
    const [record] = datasetRecords();
    for (const leak of [
      record.gold_label,
      record.gold_note,
      '"gold_label":null',
      reasonOf("b", 3),
    ]) {
      assert.equal(findMarks(marks, [answer(`{"value":"${leak}"}`)], "").length > 0, true, leak);
    }
    assert.equal(findMarks(marks, [], `<p>${PEOPLE[3].email}</p>`).length, 1);
  });

  test("her own work is not a leak, and the finding does not repeat the value", () => {
    const marks = marksHiddenFrom("annotator-a");
    assert.deepEqual(findMarks(marks, [answer(reasonOf("a", 3))], PEOPLE[2].name), []);
    const [found] = findMarks([GOLD_MARK], [answer("QAGOLD-07-帳號")], "");
    assert.ok(found.includes(GOLD_MARK) && !found.includes("07"));
  });
});

describe("expectRefused", () => {
  const session = (status, code) => ({ api: async () => ({ status, code }) });

  test("only the platform's own refusal counts", async () => {
    await expectRefused(session(403, "PERMISSION_DENIED"), "GET", "/api/v1/x");
    await assert.rejects(expectRefused(session(200, "OK"), "GET", "/api/v1/x"), /實際回 200/);
    // What a proxy in between answers: the right number and nothing of the platform's.
    await assert.rejects(expectRefused(session(403, null), "GET", "/api/v1/x"), /不是平台自己的/);
  });
});

describe("the stages", () => {
  test("every part is a known person's, waits only for parts that exist, and says how", () => {
    const known = new Set(
      STAGES.flatMap(({ key, parts }) => parts.map((p) => `${key}/${partId(p)}`)),
    );
    for (const stage of STAGES) {
      const ids = stage.parts.map(partId);
      assert.equal(new Set(ids).size, ids.length, stage.key);
      for (const part of stage.parts) {
        assert.ok(PEOPLE.some(({ key }) => key === part.role));
        for (const each of part.after) assert.ok(known.has(each), each);
        const checkIds = part.checks.map(({ id }) => id);
        assert.equal(new Set(checkIds).size, checkIds.length, `${stage.key}/${partId(part)}`);
        for (const each of part.checks) {
          assert.ok(each.title && each.clause && each.expected && each.how.length > 0, each.id);
        }
      }
    }
  });

  test("every role tries something it must not be able to do", () => {
    for (const { key } of PEOPLE) {
      const checks = STAGES.flatMap(({ parts }) =>
        parts.filter(({ role }) => role === key).flatMap((part) => part.checks),
      );
      assert.ok(
        checks.some(({ forbidden }) => forbidden === true),
        key,
      );
    }
  });

  test("a later stage is refused as untested, by its key or its name", () => {
    for (const { key, name } of LATER_STAGES) {
      assert.throws(() => stageOf(key), /未測/);
      assert.throws(() => stageOf(name), /未測/);
    }
    assert.throws(() => stageOf("nothing"), RefusedError);
    assert.equal(stageOf("標記送出").key, "annotate");
    assert.throws(() => partsOf(stageOf("trial"), "admin"), RefusedError);
  });

  test("the command and the role files name the stages, the parts and the snapshots there are", () => {
    const command = readFileSync(new URL("../../.claude/commands/qa.md", import.meta.url), "utf8");
    for (const stage of STAGES) {
      const row = command.split(/\r?\n/).find((line) => line.includes(`| \`${stage.key}\` |`));
      assert.ok(row?.startsWith(`| ${stage.name} |`), stage.key);
      assert.ok(row.endsWith(`| ${stage.snapshot} |`), stage.key);
      for (const part of stage.parts) assert.ok(row.includes(`\`${partId(part)}\``), partId(part));
    }
  });
});

describe("the walk writes to the QA environment only", () => {
  test("no helper that writes into the e2e database is imported", () => {
    const writers =
      /\b(createAccount|createAdmin|setTaskMember|createTask|runHelper|setRole|setTaskStatus|member|admin|submitWork|publishRound|addTeam|finishRound|createConfiguredTask|createDatasetTask|readSeederAccount)\b[^}]*\}\s*from "[./]*e2e/;
    for (const file of ["accounts.mjs", "annotate.mjs", "common.mjs", "task.mjs"]) {
      const source = readFileSync(new URL(`../qa/stages/${file}`, import.meta.url), "utf8");
      for (const [statement] of source.matchAll(/import \{[^}]*\} from "[^"]+";/g)) {
        assert.doesNotMatch(statement, writers, file);
      }
    }
  });
});

describe("browse actions", () => {
  test("are read, and stay on the platform", () => {
    assert.deepEqual(parseAction("open /dashboard/dashboard"), {
      name: "open",
      path: "/dashboard/dashboard",
    });
    assert.deepEqual(parseAction("click button 新增 使用者"), {
      name: "click",
      role: "button",
      label: "新增 使用者",
    });
    assert.deepEqual(parseAction('api PUT /api/v1/x {"a":1}').body, { a: 1 });
    for (const line of [
      "open https://example.com",
      "open //example.com",
      "api GET https://example.com",
      "api GET /other",
      "shot ../x",
      "eval 1",
      "",
    ]) {
      assert.throws(() => parseAction(line), RefusedError, line);
    }
  });
});

describe("looking around", () => {
  /** A browser whose page shows `text` and whose API answers `body`, and what it printed. */
  async function look(key, actions, { text = "", body = "{}", breaches = [] } = {}) {
    const printed = [];
    const found = [];
    const shots = [];
    const received = [];
    const session = {
      settings,
      person: PEOPLE.find((each) => each.key === key),
      signIn: async () => {},
      breaches: () => breaches,
      answers: async () => received,
      api: async (method, path) => {
        received.push({ method, path, status: 200, body });
        return { status: 200, body };
      },
      page: {
        url: () => `${settings.baseUrl.origin}/x`,
        evaluate: async () => text,
        locator: () => ({ innerText: async () => text }),
        getByRole: () => ({
          first: () => ({
            click: async () => {
              throw new Error(`<button>${text}</button> is covered`);
            },
          }),
        }),
        screenshot: async ({ path }) => shots.push(path),
      },
    };
    const clean = await browse(
      session,
      actions,
      runDir,
      (line) => printed.push(line),
      (finding) => found.push(finding),
    );
    return { clean, printed: printed.join("\n"), found, shots };
  }

  const gold = datasetRecords()[6].gold_label;
  const others = reasonOf("b", 7);
  const readApi = "api GET /api/v1/tasks";

  test("a standard answer or another's work is recorded and never printed", async () => {
    for (const secret of [gold, others]) {
      for (const [action, shows] of [
        [readApi, { body: `{"value":"${secret}"}` }],
        ["text", { text: secret }],
        ["click button 儲存", { text: secret }],
        ["shot page", { text: secret }],
      ]) {
        const { clean, printed, found, shots } = await look("annotator-a", [action], shows);
        assert.equal(clean, false, action);
        assert.ok(!printed.includes(secret), action);
        assert.match(printed, /沒有顯示/);
        assert.equal(found.length, 1);
        assert.ok(found[0].security && !JSON.stringify(found).includes(secret));
        assert.deepEqual(shots, []);
      }
    }
  });

  test("it stops there, and nothing after it is printed", async () => {
    const { printed } = await look("annotator-a", [readApi, "text"], { body: gold });
    assert.doesNotMatch(printed, /> text/);
  });

  test("what counts depends on who looks: a reviewer may read the work, not the answers", async () => {
    const work = await look("reviewer", [readApi], { body: others });
    assert.equal(work.clean, true);
    assert.ok(work.printed.includes(others));
    assert.equal((await look("reviewer", [readApi], { body: gold })).clean, false);
    assert.equal((await look("admin", [readApi], { body: others })).clean, false);
  });

  test("a picture taken earlier in the same look goes too", async () => {
    mkdirSync(join(runDir, "shots"), { recursive: true });
    const early = join(runDir, "shots", "browse--annotator-a--early.png");
    writeFileSync(early, "picture");
    await look("annotator-a", ["shot early", readApi], { body: gold });
    assert.deepEqual(readdirSync(join(runDir, "shots")), []);
  });

  test("leaving the environment is recorded too", async () => {
    const { clean, found } = await look("leader", ["text"], { breaches: ["離開了"] });
    assert.equal(clean, false);
    assert.equal(found[0].security, BOUNDARY.security);
  });

  test("a finding of that kind reaches the report without its content", async () => {
    const { found } = await look("annotator-a", [readApi], { body: gold });
    recordFinding(runDir, { role: "annotator-a", stage: "annotate", ...found[0] }, {});
    assert.equal(readFindings(runDir).length, 1);
    assert.equal(stageOutcome(runDir, "annotate").passed, false);
  });
});

describe("how a browser leaves the environment", () => {
  /** A session on a context that only passes events on. */
  function sessionOn(pages, refused = []) {
    const handlers = {};
    const context = { on: (name, handler) => (handlers[name] = handler), pages: () => pages };
    const session = new RoleSession({
      settings,
      person: PEOPLE[0],
      context,
      page: pages[0],
      refused,
    });
    return { session, ask: (url) => handlers.request({ url: () => url }) };
  }
  const at = (url) => ({ url: () => url });

  test("its own addresses and an empty page are inside", () => {
    const { session, ask } = sessionOn([at(`${settings.baseUrl.origin}/x`), at("about:blank")]);
    ask(`${settings.baseUrl.origin}/a.js`);
    ask(`${settings.apiUrl.origin}/api/v1/x`);
    ask("data:text/plain,x");
    assert.deepEqual(session.breaches(), []);
  });

  test("a development server, a refused request and a page elsewhere are not", () => {
    const { session, ask } = sessionOn(
      [at(settings.baseUrl.href), at("https://example.com/path?token=abc")],
      ["example.org:443", "http://example.net/x?token=abc"],
    );
    ask("http://localhost:8000/api/v1/x?token=abc");
    const text = session.breaches().join("\n");
    for (const host of ["example.com", "example.org", "example.net", "localhost:8000"]) {
      assert.ok(text.includes(host), host);
    }
    assert.doesNotMatch(text, /token/);
  });
});

describe("the command", () => {
  const run = async (...argv) => {
    const lines = [];
    const code = await main(argv, { QA_HOME: home }, (line) => lines.push(line));
    return { code, text: lines.join("\n") };
  };

  test("refuses to walk when the environment is not up, and to do what it does not know", async () => {
    assert.equal((await run("run", "accounts")).code, 2);
    assert.match((await run("run", "accounts")).text, /沒有在跑/);
    assert.equal((await run("fly")).code, 2);
    assert.equal((await run("run", "accounts", "--nothing")).code, 2);
    assert.match((await run("run", "review")).text, /未測/);
  });

  test("a finding needs every field, is kept for the report, and opens nothing", async () => {
    const fields = [
      "--role",
      "leader",
      "--stage",
      "task",
      "--title",
      "字被切掉",
      "--clause",
      "規格 03-01",
    ];
    assert.equal((await run("finding", ...fields)).code, 2);
    const all = [...fields, "--expected", "看得完", "--actual", "看不完", "--how", "打開列表"];
    assert.match((await run("finding", ...all)).text, /沒有開單/);
    const report = await run("report");
    assert.match(report.text, /有問題：找到 1 個問題/);
    assert.match(readFileSync(join(runDir, "report.md"), "utf8"), /字被切掉/);
  });

  test("tells where the passwords are and never what they are", async () => {
    const secret = passphraseOf(settings, "leader");
    for (const argv of [["status"], ["report"], ["parts", "accounts"], ["--help"]]) {
      assert.ok(!(await run(...argv)).text.includes(secret));
    }
    assert.equal(redact(`x ${secret} y`, readPassphrases(settings)), "x （密碼） y");
  });
});
