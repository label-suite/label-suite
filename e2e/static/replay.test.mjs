// The page of a step replay (#1549): what would go wrong without anybody seeing
// it. The recordings themselves run by hand (`pnpm replay <issue>`), never in CI.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { buildFolder, pageOf, problemsOf, toHtml } from "../replay/page.mjs";

const E2E_DIR = fileURLToPath(new URL("..", import.meta.url));
const PLAYWRIGHT = fileURLToPath(import.meta.resolve("@playwright/test/cli"));

const step = (more = {}) => ({
  ...{ who: "審核員", say: "按「送出」", check: "出現「已送出」", w: 1440, h: 900, box: null },
  frames: [{ shot: "a001", at: { x: 1, y: 2 } }, { shot: "a002" }],
  ...more,
});
const scene = (more = {}) => ({ title: "送出", about: "一般的情況。", steps: [step()], ...more });
const about = (more = {}) => ({
  ...{ issue: 12, pr: 34, name: "送出回放", heading: "審核員送出", lead: "送出一筆審核。" },
  ...{ limits: ["入口由 #56 補上"], notRecorded: ["英文介面"], tryIt: ["打開 `/a?b=1&c=2`"] },
  ...more,
});
const allThere = () => true;

/** The scenes as the page's own script reads them. */
const scenesIn = (html) => JSON.parse(html.match(/const SCENES = ([^\n]*);\n/)[1]);

describe("the texts of a replay", () => {
  it("are escaped, with links to issues and code only where they are marked", () => {
    assert.equal(
      toHtml(`<b title="x">'&'</b> #12 \`a<b #3\``),
      "&#60;b title=&#34;x&#34;&#62;&#39;&#38;&#39;&#60;/b&#62; " +
        '<a href="https://github.com/label-suite/label-suite/issues/12">#12</a> <code>a&#60;b #3</code>',
    );
  });

  it("reach the page unchanged, whatever they hold", () => {
    const nasty = '</script><img src=x onerror=alert(1)> $& $1 {{NAME}} "SCENES" `x`   😀';
    const html = pageOf(about({ heading: nasty, lead: nasty, limits: [nasty], name: nasty }), [
      scene({ title: nasty, steps: [step({ say: nasty, check: nasty })] }),
    ]);
    assert.equal(html.match(/<\/script>/g).length, 1);
    assert.doesNotMatch(html, /<img/);
    const [first] = scenesIn(html);
    assert.equal(first.title, nasty);
    assert.equal(first.steps[0].say, nasty);
  });

  it("leave no mark of the template, and no empty section of limits", () => {
    const html = pageOf(about({ limits: [] }), [scene()]);
    assert.doesNotMatch(html, /\{\{|目前的限制/);
    assert.match(pageOf(about(), [scene()]), /目前的限制/);
  });
});

describe("a recording that must not become a page", () => {
  const refused = (expected, page, scenes, has = allThere) =>
    assert.match(problemsOf(page, scenes, has).join("\n"), expected);

  it("is told from one that can be played", () => {
    assert.deepEqual(problemsOf(about(), [scene()], allThere), []);
  });

  it("has no scene, a scene without steps or a step without pictures", () => {
    refused(/沒有任何情境/, about(), []);
    refused(/情境 2「空的」沒有步驟/, about(), [scene(), scene({ title: "空的", steps: [] })]);
    refused(/步驟 1\.1 沒有圖/, about(), [scene({ steps: [step({ frames: [] })] })]);
  });

  it("misses a picture", () => {
    refused(/步驟 1\.1 少了圖 a002\.webp/, about(), [scene()], (shot) => shot !== "a002");
  });

  it("leaves a word out", () => {
    refused(/「要看到」沒有寫/, about(), [scene({ steps: [step({ check: " " })] })]);
    refused(/notRecorded 沒有寫/, about({ notRecorded: [] }), [scene()]);
    refused(/tryIt 沒有寫/, about({ tryIt: [] }), [scene()]);
    refused(/pr 不是編號/, about({ pr: 0 }), [scene()]);
  });

  it("says what must not be published, in any of its texts", () => {
    for (const text of [
      "見 /Users/somebody/a.png",
      "寄到 real.person@company.tw",
      "TODO",
      "共 undefined 項",
    ]) {
      refused(/步驟 1\.1 的動作有/, about(), [scene({ steps: [step({ say: text })] })]);
      refused(/頁面下方的說明有/, about({ limits: [text] }), [scene()]);
    }
    assert.deepEqual(problemsOf(about({ lead: "以 a@example.com 登入" }), [scene()], allThere), []);
  });
});

describe("the folder", () => {
  let root = "";
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "replay-"));
    mkdirSync(path.join(root, "recording"));
  });
  afterEach(() => rmSync(root, { recursive: true }));
  const recording = () => path.join(root, "recording");
  const leave = (name, content) => writeFileSync(path.join(recording(), name), content);
  const part = (index, parts, shot, issue = 12) =>
    leave(
      `part-${"ab"[index]}.json`,
      JSON.stringify({
        ...{ about: about({ issue }), index, parts },
        scenes: [scene({ title: `第 ${index + 1} 段`, steps: [step({ frames: [{ shot }] })] })],
      }),
    );

  it("holds the page and its pictures, the parts in order, and nothing of an earlier one", () => {
    part(1, 2, "b001");
    part(0, 2, "a001");
    for (const shot of ["a001", "b001", "a999"]) leave(`${shot}.webp`, "picture");
    const folder = path.join(root, "out");
    mkdirSync(path.join(folder, "shots"), { recursive: true });
    writeFileSync(path.join(folder, "shots", "old.webp"), "old");

    const { files, bytes } = buildFolder(recording(), folder, 12);
    assert.equal(files, 3);
    const html = readFileSync(path.join(folder, "index.html"), "utf8");
    assert.equal(bytes, Buffer.byteLength(html) + 2 * "picture".length);
    assert.deepEqual(
      scenesIn(html).map(({ title }) => title),
      ["第 1 段", "第 2 段"],
    );
    assert.equal(existsSync(path.join(folder, "shots", "a001.webp")), true);
    for (const shot of ["old", "a999"])
      assert.equal(existsSync(path.join(folder, "shots", `${shot}.webp`)), false);
  });

  it("is not written, and the earlier one stays, when a part or a picture is missing or empty", () => {
    const folder = path.join(root, "out");
    mkdirSync(folder);
    writeFileSync(path.join(folder, "index.html"), "earlier");
    assert.throws(() => buildFolder(recording(), folder, 12), /沒有錄到任何東西/);
    part(0, 2, "a001");
    leave("a001.webp", "picture");
    assert.throws(() => buildFolder(recording(), folder, 12), /2 段只錄到 1 段/);
    part(1, 2, "b001");
    assert.throws(() => buildFolder(recording(), folder, 12), /少了圖 b001/);
    leave("b001.webp", "");
    assert.throws(() => buildFolder(recording(), folder, 12), /少了圖 b001/);
    assert.equal(readFileSync(path.join(folder, "index.html"), "utf8"), "earlier");
  });
});

describe("the page of one issue", () => {
  it("is never replaced by the recording of another, not even by one part of it", () => {
    const root = mkdtempSync(path.join(tmpdir(), "replay-"));
    try {
      const [recording, folder] = [path.join(root, "recording"), path.join(root, "13")];
      mkdirSync(recording);
      mkdirSync(folder);
      writeFileSync(path.join(folder, "index.html"), "page of 13");
      writeFileSync(path.join(recording, "a001.webp"), "picture");
      const scenes = [scene({ steps: [step({ frames: [{ shot: "a001" }] })] })];
      const leave = (...issues) =>
        issues.forEach((issue, index) =>
          writeFileSync(
            path.join(recording, `part-${index}.json`),
            JSON.stringify({ about: about({ issue }), index, parts: issues.length, scenes }),
          ),
        );
      for (const issues of [[12], [13, 12]]) {
        leave(...issues);
        assert.throws(() => buildFolder(recording, folder, 13), /錄到的是 #12，不是 #13/);
        assert.equal(readFileSync(path.join(folder, "index.html"), "utf8"), "page of 13");
      }
      leave(13, 13);
      assert.equal(buildFolder(recording, folder, 13).scenes.length, 2);
    } finally {
      rmSync(root, { recursive: true });
    }
  });
});

describe("the recordings", () => {
  const under = (target, args, more = {}) => {
    const env = { ...process.env, ...more };
    for (const name of Object.keys(env)) if (name.startsWith("E2E_")) delete env[name];
    if (target !== undefined) env.E2E_TARGET = target;
    return execFileSync(process.execPath, args, {
      ...{ cwd: E2E_DIR, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    });
  };
  const listed = (target) => under(target, [PLAYWRIGHT, "test", "--list"]);
  /** The servers a run starts and the database it writes. */
  const servers = (target) =>
    JSON.parse(
      under(target, [
        "--input-type=module",
        "-e",
        "const { default: config } = await import('./playwright.config.ts');" +
          "console.log(JSON.stringify(config.webServer));",
      ]),
    );

  it("are never collected by a run of the journeys, and are by their own", () => {
    assert.doesNotMatch(listed(undefined), /\.replay\.ts|replay\//);
    assert.match(listed("replay"), /\[replay\] ›/);
    assert.doesNotMatch(listed("replay"), /\.spec\.ts/);
  });

  it("start nothing when the shell names a database or a service in another spelling", () => {
    const named = (target, name) => () =>
      under(target, [PLAYWRIGHT, "test", "--list"], {
        [name]: "made-up://secret@db.example.test",
      });
    // The journeys (#1553) and the recordings.
    for (const target of [undefined, "replay"]) {
      for (const name of ["DATABASE_URL", "database_url", "redis_url", "Resend_Api_Base_Url"]) {
        assert.throws(named(target, name), (error) => {
          const said = `${error.stdout}${error.stderr}`;
          assert.match(said, new RegExp(`Unset ${name}:`));
          assert.doesNotMatch(said, /secret/);
          return true;
        });
      }
      // The spelling the config itself gives is replaced by it.
      assert.match(named(target, "REDIS_URL")(), /Total: \d+ tests/);
    }
  });

  it("give the backend every address outside itself, and no proxy", () => {
    const { env } = servers("replay").find(({ name }) => name === "backend");
    assert.equal(env.NO_PROXY, "*");
    assert.equal(env.REDIS_URL.endsWith(":1"), true);
    const stub = servers("replay").find(({ name }) => name === "mail-stub");
    assert.equal(env.RESEND_API_BASE_URL, new URL(stub.url).origin);
    assert.match(env.UPLOAD_STORAGE_ROOT, /test-results.replay/);
  });

  it("start servers and a database of their own, and never use one that already runs", () => {
    const [own, journeys] = [servers("replay"), servers(undefined)];
    const database = (all) => all.find(({ name }) => name === "backend").env.SQLITE_PATH;
    assert.notEqual(database(own), database(journeys));
    for (const server of own) {
      assert.equal(server.reuseExistingServer, false);
      assert.equal(
        journeys.some(({ url }) => new URL(url).port === new URL(server.url).port),
        false,
      );
    }
  });
});
