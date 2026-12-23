// Browser tests for scripts/sample-tasks/seed.mjs (#1104): the whole run against a fake
// app (fixtures/sample-tasks/fake-app.mjs), so they run in `pnpm run test:scripts` with no stack.
//
// They need `pnpm install` and `pnpm --filter e2e exec playwright install chromium`. Locally,
// without a browser every test is skipped with the reason; under CI=true a missing browser fails.
//
// "remote.test" names stand for another machine: the browser is told to resolve them to a local
// observer server, so a request that escaped the guard would show up there as a hit.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { GuardError } from "../sample-tasks/local-guard.mjs";
import { loadChromium, seedTasks } from "../sample-tasks/seed.mjs";
import { buildSampleTasks } from "../sample-tasks/transform.mjs";
import { startFakeApp, startObserver } from "./fixtures/sample-tasks/fake-app.mjs";

const CREDENTIALS = { email: "seeder@example.com", password: "Aa1-not-a-real-secret" };
const TIMEOUT_MS = 5_000;
const samples = buildSampleTasks({ names: ["single-label", "nli", "absa-va"] });
const silent = () => {};

let chromium = null;
let skip = false;
let observer = null;

before(async () => {
  try {
    chromium = await loadChromium();
    const probe = await chromium.launch();
    await probe.close();
  } catch (error) {
    if (process.env.CI) throw error;
    skip = `no Playwright Chromium: ${error.message.split("\n")[0]}`;
    return;
  }
  observer = await startObserver();
});

after(async () => {
  await observer?.close();
});

/** Resolves the remote.test names to the observer, so an escaped request would reach it. */
function remoteArgs() {
  const port = String(observer.port);
  return {
    remote: `http://remote.test:${port}`,
    fakeLocal: `http://localhost.remote.test:${port}`,
    launchArgs: [
      "--host-resolver-rules=MAP remote.test 127.0.0.1, MAP localhost.remote.test 127.0.0.1",
    ],
  };
}

async function run(app, extra = {}) {
  return seedTasks({
    base: new URL(app.origin),
    credentials: CREDENTIALS,
    samples,
    chromium,
    timeoutMs: TIMEOUT_MS,
    log: silent,
    ...extra,
  });
}

describe("the create requests", () => {
  test("carry the dataset with its declarations, skip an existing name, and a second run creates nothing", async (t) => {
    if (skip) return t.skip(skip);
    const app = await startFakeApp({ existing: ["[範例] nli"] });
    try {
      assert.deepEqual(await run(app), { created: 2, skipped: 1, failed: 0 });
      assert.deepEqual(
        app.created.map((task) => task.name),
        ["[範例] single-label", "[範例] absa-va"],
      );
      const [singleLabel, absa] = app.created;
      assert.deepEqual(singleLabel.fieldRoles, { text: "input" });
      assert.deepEqual(singleLabel.dataset.files[0].classification, {
        public: ["id", "text"],
        answer: ["gold_label"],
        split: [],
        other: [],
      });
      assert.deepEqual(app.files[0], {
        name: "single-label.json",
        records: samples[0].records,
      });
      assert.equal(app.files.length, 2);
      assert.deepEqual(absa.outputTypes, [
        "entity_recognition",
        "relation_identification",
        "multi_dimension",
      ]);

      assert.deepEqual(await run(app), { created: 0, skipped: 3, failed: 0 });
      assert.equal(app.created.length, 2);
      assert.deepEqual([...app.tasks].sort(), [
        "[範例] absa-va",
        "[範例] nli",
        "[範例] single-label",
      ]);
      assert.deepEqual(
        app.requests.filter((request) => request.method === "DELETE"),
        [],
        "nothing is ever deleted",
      );
      const posted = app.requests.filter((r) => r.method === "POST" && r.path === "/api/v1/tasks");
      assert.equal(new Set(posted.map((r) => r.headers["idempotency-key"])).size, 2);
      for (const request of posted) assert.equal(request.headers["x-csrf-token"], "fake-csrf");
    } finally {
      await app.close();
    }
  });
});

describe("the fake app", () => {
  test("refuses a creation without a whole dataset, as the platform does", async () => {
    const app = await startFakeApp();
    const file = () => new File(["[]"], "a.json", { type: "application/json" });
    const post = async (payload, files) => {
      const form = new FormData();
      form.append("payload", JSON.stringify(payload));
      for (const one of files) form.append("datasetFiles", one);
      return fetch(`${app.origin}/api/v1/tasks`, { method: "POST", body: form });
    };
    try {
      const requests = [
        await post({ name: "neither" }, []),
        await post({ name: "no file", dataset: { files: [{}] } }, []),
        await post({ name: "no declaration" }, [file()]),
        await post({ name: "one for two", dataset: { files: [{}] } }, [file(), file()]),
      ];
      for (const response of requests) {
        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), {
          code: "TASK_CREATE_INVALID",
          errors: [{ field: "payload.dataset", code: "incomplete_dataset" }],
        });
      }
      assert.deepEqual([app.created, app.files, app.tasks], [[], [], []]);
    } finally {
      await app.close();
    }
  });
});

describe("a create request that fails", () => {
  test("is reported by its codes and does not stop the other samples", async (t) => {
    if (skip) return t.skip(skip);
    const app = await startFakeApp({ refused: ["[範例] nli"] });
    const lines = [];
    try {
      const tally = await run(app, { log: (line) => lines.push(line) });
      assert.deepEqual(tally, { created: 2, skipped: 0, failed: 1 });
      assert.match(
        lines.find((line) => line.startsWith("FAIL")) ?? "",
        /nli.*400 TASK_CREATE_INVALID.*datasetFiles\.0 columns_differ/,
      );
    } finally {
      await app.close();
    }
  });

  test("a count other than the file's is a failure", async (t) => {
    if (skip) return t.skip(skip);
    const app = await startFakeApp({ countOffset: 1 });
    try {
      assert.deepEqual(await run(app), { created: 0, skipped: 0, failed: 3 });
    } finally {
      await app.close();
    }
  });
});

describe("the local-only guard", () => {
  test("an API on another host is blocked before the credentials are typed", async (t) => {
    if (skip) return t.skip(skip);
    const { remote, launchArgs } = remoteArgs();
    const app = await startFakeApp({ apiOrigin: remote, probeOnLoad: true });
    const before = observer.hits.length;
    try {
      await assert.rejects(run(app, { launchArgs }), GuardError);
      assert.deepEqual(observer.hits.slice(before), []);
      assert.ok(!app.requests.some((request) => request.body.includes(CREDENTIALS.password)));
    } finally {
      await app.close();
    }
  });

  test("an API on another host that is only called on submit never receives the credentials", async (t) => {
    if (skip) return t.skip(skip);
    const { remote, launchArgs } = remoteArgs();
    const app = await startFakeApp({ apiOrigin: remote });
    const before = observer.hits.length;
    try {
      await assert.rejects(run(app, { launchArgs }), GuardError);
      assert.deepEqual(observer.hits.slice(before), []);
    } finally {
      await app.close();
    }
  });

  for (const target of ["remote", "fakeLocal"]) {
    test(`a localhost page that redirects to ${target === "remote" ? "another host" : "a localhost look-alike"} is blocked`, async (t) => {
      if (skip) return t.skip(skip);
      const args = remoteArgs();
      const app = await startFakeApp({ signInRedirect: `${args[target]}/account/login` });
      const before = observer.hits.length;
      try {
        await assert.rejects(run(app, { launchArgs: args.launchArgs }), GuardError);
        assert.deepEqual(observer.hits.slice(before), []);
      } finally {
        await app.close();
      }
    });
  }
});
