// Regression tests for scripts/check-scenario-coverage.mjs (#820).
// Run: node --test scripts/tests/check-scenario-coverage.test.mjs
//
// None of these reach the network: every run either injects a resolver, reads
// an issue-state file, runs --offline, or runs the default resolver in a child
// process whose PATH holds no gh at all.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { GhIssueResolver, checkCoverage, main, parseArgs } from "../check-scenario-coverage.mjs";

const FIXTURE = join(import.meta.dirname, "fixtures", "scenario-coverage");
const SCRIPT = join(import.meta.dirname, "..", "check-scenario-coverage.mjs");
const LOGIN = "docs/specs/01-account/01-login.mdx";
const E2E = "e2e/account/login.spec.ts";
const INTEGRATION = "backend/tests/integration/test_account_login.py";
const FRONTEND = "frontend/src/features/auth/login-view.test.tsx";

const OPEN = { state: () => ({ kind: "open", reason: "open" }) };
const CLOSED = { state: () => ({ kind: "closed", reason: "closed" }) };
const NEVER = {
  state: () => {
    throw new Error("the issue resolver must not be called");
  },
};

// A copy of the fixture repository with some files replaced (or removed with
// null), so every case starts from the same known-good tree.
function repo(changes = {}) {
  const root = mkdtempSync(join(tmpdir(), "scenario-coverage-"));
  cpSync(FIXTURE, root, { recursive: true });
  for (const [path, content] of Object.entries(changes)) {
    const full = join(root, path);
    if (content === null) {
      rmSync(full, { recursive: true, force: true });
      continue;
    }
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, typeof content === "string" ? content : JSON.stringify(content, null, 2));
  }
  return root;
}

const read = (path) => readFileSync(join(FIXTURE, path), "utf8");
const edit = (path, from, to) => {
  const text = read(path);
  assert.ok(text.includes(from), `${path} has no ${JSON.stringify(from)}`);
  return text.replace(from, to);
};

const ledger = (...entries) => ({ $comment: "test ledger", entries });
const MOVED = { id: "01-01-S06", status: "moved", issue: 726, note: "moved out" };

const coverage = (root, resolver = OPEN) => checkCoverage({ root, resolver });
const page = (result, id = "01-01") => result.pages.find((p) => p.page === id);
const scenario = (result, id) => result.pages.flatMap((p) => p.scenarios).find((s) => s.id === id);
const kinds = (result, id) =>
  result.findings.filter((f) => id === undefined || f.id === id).map((f) => f.kind);

function run(argv, options = {}) {
  let out = "";
  let err = "";
  const code = main(argv, {
    stdout: { write: (s) => (out += s) },
    stderr: { write: (s) => (err += s) },
    ...options,
  });
  return { code, out, err };
}

// --- the known-good fixture ---

test("the fixture repository is fully covered with one open exemption and no findings", () => {
  const result = coverage(repo());
  assert.deepEqual(result.findings, []);
  const p = page(result);
  assert.deepEqual(
    {
      scenarios: p.total,
      covered: p.covered,
      partial: p.partial,
      exempt: p.exempt,
      unmatched: p.unmatched,
      undetermined: p.undetermined,
    },
    { scenarios: 8, covered: 7, partial: 0, exempt: 1, unmatched: 0, undetermined: 0 },
  );
  assert.equal(result.pages.length, 1, "a page without an ID column is not part of the report");
});

// --- tests mark the scenarios they cover with an ID prefix ---

test("a tag right after the opening quote counts as coverage", () => {
  assert.deepEqual(scenario(coverage(repo()), "01-01-S01").locations, ["e2e"]);
});

test("tags written side by side each count", () => {
  const result = coverage(repo());
  assert.deepEqual(scenario(result, "01-01-S02").locations, ["backend/tests/integration"]);
  assert.deepEqual(scenario(result, "01-01-S03").locations, ["backend/tests/integration"]);
});

test("a tag that is not at the start of the string does not count", () => {
  const root = repo({
    [E2E]: edit(
      E2E,
      '"[01-01-S01] 登入頁顯示完整的登入入口"',
      '"登入頁顯示完整的登入入口 [01-01-S01]"',
    ),
  });
  const result = coverage(root);
  assert.deepEqual(scenario(result, "01-01-S01").locations, []);
  assert.deepEqual(kinds(result, "01-01-S01"), ["UNMATCHED"]);
});

test("a malformed tag is reported with its file, line and text", () => {
  const root = repo({ [FRONTEND]: edit(FRONTEND, "[01-01-S04]", "[01-01-S4]") });
  const result = coverage(root);
  const malformed = result.findings.filter((f) => f.kind === "MALFORMED");
  assert.equal(malformed.length, 1);
  assert.equal(malformed[0].file, FRONTEND);
  assert.equal(malformed[0].line, 3);
  assert.equal(malformed[0].detail, "[01-01-S4]");
});

test("a tag outside the four test locations does not count", () => {
  const root = repo({
    [E2E]: edit(E2E, '"[01-01-S01] ', '"'),
    "scripts/tests/login.test.mjs": 'test("[01-01-S01] 登入頁顯示完整的登入入口", () => {});\n',
  });
  const result = coverage(root);
  assert.deepEqual(scenario(result, "01-01-S01").locations, []);
  assert.deepEqual(kinds(result, "01-01-S01"), ["UNMATCHED"]);
});

test("literal tags in the rows a loop iterates over each count", () => {
  const result = coverage(repo());
  assert.deepEqual(scenario(result, "01-01-S07").locations, ["e2e"]);
  assert.deepEqual(scenario(result, "01-01-S08").locations, ["e2e"]);
});

test("the same number written with more digits is the same scenario", () => {
  const result = coverage(repo({ [FRONTEND]: edit(FRONTEND, "[01-01-S04]", "[01-01-S004]") }));
  assert.deepEqual(scenario(result, "01-01-S04").locations, ["frontend/src"]);
  assert.deepEqual(result.findings, []);
});

test("a row inside an MDX comment is not a scenario", () => {
  assert.equal(scenario(coverage(repo()), "01-01-S09"), undefined);
});

// --- the ledger records exceptions only, in a fixed shape ---

function inputError(changes) {
  const root = repo(changes);
  return run(["--root", root, "--check-input"]);
}

test("a ledger that is not valid JSON exits 2", () => {
  const { code, err } = inputError({
    "scenario-ledger.json": read("scenario-ledger.json").trimEnd().slice(0, -1),
  });
  assert.equal(code, 2);
  assert.match(err, /ledger .*is not valid JSON/);
});

test("a moved entry without an issue exits 2", () => {
  const { code, err } = inputError({
    "scenario-ledger.json": ledger({ id: "01-01-S06", status: "moved", note: "moved out" }),
  });
  assert.equal(code, 2);
  assert.match(err, /ledger entry 1 \(01-01-S06\): status "moved" needs an issue/);
});

test("an owner that is not one of the three layers exits 2", () => {
  const { code, err } = inputError({
    "scenario-ledger.json": ledger(MOVED, { id: "01-01-S01", owner: "component", note: "x" }),
  });
  assert.equal(code, 2);
  assert.match(err, /ledger entry 2 \(01-01-S01\): owner must be one of unit, integration, e2e/);
});

test("two entries for the same ID exit 2", () => {
  const { code, err } = inputError({
    "scenario-ledger.json": ledger(
      MOVED,
      { id: "01-01-S08", owner: "e2e", note: "x" },
      { id: "01-01-S08", owner: "integration", note: "y" },
    ),
  });
  assert.equal(code, 2);
  assert.match(err, /ledger entry 3 \(01-01-S08\): 01-01-S08 is already listed in entry 2/);
});

test("an unknown field exits 2", () => {
  const { code, err } = inputError({
    "scenario-ledger.json": ledger({ ...MOVED, layer: "e2e" }),
  });
  assert.equal(code, 2);
  assert.match(err, /ledger entry 1 \(01-01-S06\): unknown field "layer"/);
});

test("the other structural rules of the ledger exit 2 as well", () => {
  const cases = [
    [{ entries: [], extra: 1 }, /ledger: unknown top-level key "extra"/],
    [{ $comment: "x" }, /ledger: "entries" must be an array/],
    [ledger({ id: "01-01-S7", owner: "e2e", note: "x" }), /id "01-01-S7" is not NN-NN-S<n>/],
    [ledger({ id: "01-01-S01", note: "x" }), /needs an owner or a status/],
    [ledger({ id: "01-01-S01", owner: "e2e", note: "" }), /note must be a non-empty string/],
    [ledger({ id: "01-01-S01", owner: "e2e", issue: 726, note: "x" }), /issue without a status/],
    [ledger({ ...MOVED, status: "gone" }), /status must be one of moved, partial/],
    [ledger({ ...MOVED, issue: 0 }), /issue is not a positive integer/],
  ];
  for (const [content, message] of cases) {
    const { code, err } = inputError({ "scenario-ledger.json": content });
    assert.equal(code, 2, JSON.stringify(content));
    assert.match(err, message);
  }
});

test("a missing ledger exits 2", () => {
  const { code, err } = inputError({ "scenario-ledger.json": null });
  assert.equal(code, 2);
  assert.match(err, /ledger not found/);
});

// --- the report lists every kind of mismatch ---

test("a scenario with no tag and no exemption is UNMATCHED and does not fail the run", () => {
  const root = repo({ [FRONTEND]: edit(FRONTEND, "[01-01-S04] ", "") });
  const { code, out } = run(["--root", root, "--issues", join(root, "issues-open.json")]);
  assert.equal(code, 0);
  assert.match(out, /^UNMATCHED {10}01-01-S04 {2}沒填 Email 就送出$/m);
  assert.match(
    out,
    /^01-01 {2}8 scenarios {2}covered 6 {2}partial 0 {2}exempt 1 {2}unmatched 1 {2}undetermined 0$/m,
  );
});

test("a tag for an ID the spec does not have is UNKNOWN_ID with its file and line", () => {
  const root = repo({
    [E2E]: `${read(E2E)}test("[01-01-S99] 不存在的條目", async () => {});\n`,
  });
  const found = coverage(root).findings.filter((f) => f.kind === "UNKNOWN_ID");
  assert.equal(found.length, 1);
  assert.deepEqual(
    { file: found[0].file, line: found[0].line, detail: found[0].detail },
    { file: E2E, line: 10, detail: "[01-01-S99]" },
  );
  const { out } = run(["--root", root, "--offline"]);
  assert.match(out, /^UNKNOWN_ID {9}e2e\/account\/login\.spec\.ts:10 {2}\[01-01-S99\]$/m);
});

const alsoInIntegration = (id) =>
  `${read(INTEGRATION)}\n\ndef test_extra():\n    """[${id}] Extra coverage."""\n`;

test("a scenario tagged in two locations without an owner is NO_OWNER", () => {
  const result = coverage(repo({ [INTEGRATION]: alsoInIntegration("01-01-S08") }));
  assert.deepEqual(kinds(result), ["NO_OWNER"]);
  assert.equal(result.findings[0].id, "01-01-S08");
});

test("naming the owner settles a scenario tagged in two locations", () => {
  const root = repo({
    [INTEGRATION]: alsoInIntegration("01-01-S08"),
    "scenario-ledger.json": ledger(MOVED, { id: "01-01-S08", owner: "e2e", note: "journey" }),
  });
  assert.deepEqual(coverage(root).findings, []);
});

test("an owner whose layer carries no tag is OWNER_UNTAGGED", () => {
  const root = repo({
    [FRONTEND]: edit(FRONTEND, "[01-01-S04]", "[01-01-S02]"),
    "scenario-ledger.json": ledger(MOVED, { id: "01-01-S02", owner: "e2e", note: "x" }),
  });
  const result = coverage(root);
  assert.deepEqual(scenario(result, "01-01-S02").locations, [
    "backend/tests/integration",
    "frontend/src",
  ]);
  assert.ok(kinds(result, "01-01-S02").includes("OWNER_UNTAGGED"), JSON.stringify(result.findings));
});

test("an owner for a scenario tagged in only one location is OWNER_NOT_NEEDED", () => {
  const root = repo({
    "scenario-ledger.json": ledger(MOVED, { id: "01-01-S01", owner: "e2e", note: "x" }),
  });
  assert.deepEqual(kinds(coverage(root), "01-01-S01"), ["OWNER_NOT_NEEDED"]);
});

test("a ledger entry for an ID the spec does not have is LEDGER_UNKNOWN_ID", () => {
  const root = repo({
    "scenario-ledger.json": ledger(MOVED, { id: "01-01-S88", owner: "e2e", note: "x" }),
  });
  assert.deepEqual(kinds(coverage(root), "01-01-S88"), ["LEDGER_UNKNOWN_ID"]);
});

test("an open exemption whose scenario already has a test is covered and EXEMPT_WITH_TESTS", () => {
  const root = repo({
    [E2E]: `${read(E2E)}test("[01-01-S06] 連續失敗十次鎖定", async () => {});\n`,
  });
  const result = coverage(root);
  assert.equal(scenario(result, "01-01-S06").status, "covered");
  assert.equal(page(result).exempt, 0);
  assert.deepEqual(kinds(result, "01-01-S06"), ["EXEMPT_WITH_TESTS"]);
});

test("a partial entry with an open issue counts as partial", () => {
  const root = repo({
    "scenario-ledger.json": ledger(MOVED, {
      id: "01-01-S01",
      status: "partial",
      issue: 726,
      note: "only half proved",
    }),
  });
  const result = coverage(root);
  assert.equal(scenario(result, "01-01-S01").status, "partial");
  assert.equal(page(result).partial, 1);
});

// --- an exemption holds only while its issue is open ---

test("an exemption whose issue is open is exempt with no finding", () => {
  const result = coverage(repo(), OPEN);
  assert.equal(scenario(result, "01-01-S06").status, "exempt");
  assert.deepEqual(kinds(result, "01-01-S06"), []);
});

test("an exemption whose issue is closed is EXPIRED and counts as unmatched", () => {
  const result = coverage(repo(), CLOSED);
  assert.deepEqual(kinds(result, "01-01-S06"), ["EXPIRED"]);
  assert.match(
    result.findings[0].detail,
    /#726 is closed; add the test or rewrite the ledger entry/,
  );
  assert.equal(scenario(result, "01-01-S06").status, "unmatched");
  assert.equal(page(result).unmatched, 1);
});

test("an exemption whose number is not an issue is ISSUE_MISSING and counts as unmatched", () => {
  const missing = { state: () => ({ kind: "missing", reason: "#726 is a pull request" }) };
  const result = coverage(repo(), missing);
  assert.deepEqual(kinds(result, "01-01-S06"), ["ISSUE_MISSING"]);
  assert.equal(page(result).unmatched, 1);
});

test("offline, an exemption is UNDETERMINED, not exempt, and the run still exits 0", () => {
  const root = repo();
  const { code, out } = run(["--root", root, "--offline"]);
  assert.equal(code, 0);
  assert.match(out, /^UNDETERMINED {7}01-01-S06 {2}#726: offline$/m);
  assert.match(out, /exempt 0 {2}unmatched 0 {2}undetermined 1$/m);
});

test("an issue-state file supplies the state and an unlisted number is undetermined", () => {
  const root = repo();
  const closed = run(["--root", root, "--issues", join(root, "issues-closed.json")]);
  assert.equal(closed.code, 0);
  assert.match(closed.out, /^EXPIRED {12}01-01-S06 {2}#726 is closed/m);
  writeFileSync(join(root, "issues-other.json"), '{ "1": "open" }\n');
  const other = run(["--root", root, "--issues", join(root, "issues-other.json")]);
  assert.match(other.out, /^UNDETERMINED {7}01-01-S06 {2}#726: not in the issue state file$/m);
});

test("an issue-state file that cannot be read exits 2", () => {
  const root = repo({ "issues-bad.json": '{ "726": "maybe" }' });
  const { code, err } = run(["--root", root, "--issues", join(root, "issues-bad.json")]);
  assert.equal(code, 2);
  assert.match(err, /issue state file: #726 has state "maybe"/);
});

// --- the default resolver asks gh, and every failure but a missing issue is unknown ---

const execReturning = (stdout) => () => stdout;
const execFailing = (props) => () => {
  throw Object.assign(new Error("failed"), props);
};

test("the gh resolver maps open, closed and a pull request", () => {
  assert.equal(
    new GhIssueResolver(execReturning('{"state":"open","pr":false}')).state(726).kind,
    "open",
  );
  assert.equal(
    new GhIssueResolver(execReturning('{"state":"closed","pr":false}')).state(726).kind,
    "closed",
  );
  const pr = new GhIssueResolver(execReturning('{"state":"open","pr":true}')).state(726);
  assert.equal(pr.kind, "missing");
  assert.match(pr.reason, /#726 is a pull request/);
});

test("the gh resolver treats 404 and 410 as missing and every other failure as unknown", () => {
  const state = (props) => new GhIssueResolver(execFailing(props)).state(726);
  assert.equal(state({ stderr: "gh: Not Found (HTTP 404)" }).kind, "missing");
  assert.equal(state({ stderr: "gh: This issue was deleted (HTTP 410)" }).kind, "missing");
  const forbidden = state({ stderr: "gh: Resource not accessible (HTTP 403)" });
  assert.equal(forbidden.kind, "unknown");
  assert.match(forbidden.reason, /HTTP 403/);
  const absent = state({ code: "ENOENT" });
  assert.deepEqual(absent, { kind: "unknown", reason: "gh not found" });
  const slow = state({ code: "ETIMEDOUT", signal: "SIGTERM" });
  assert.deepEqual(slow, { kind: "unknown", reason: "gh timed out after 15s" });
  assert.equal(state({ stderr: "" }).kind, "unknown");
});

test("the gh resolver asks once per issue number", () => {
  let calls = 0;
  const resolver = new GhIssueResolver(() => {
    calls += 1;
    return '{"state":"open","pr":false}';
  });
  const root = repo({
    "scenario-ledger.json": ledger(MOVED, {
      id: "01-01-S07",
      status: "moved",
      issue: 726,
      note: "x",
    }),
  });
  checkCoverage({ root, resolver });
  assert.equal(calls, 1);
});

test("with no gh on PATH the default resolver makes every exemption undetermined", () => {
  const root = repo();
  const emptyBin = mkdtempSync(join(tmpdir(), "no-gh-"));
  const out = spawnSync(process.execPath, [SCRIPT, "--root", root], {
    encoding: "utf8",
    env: { PATH: emptyBin },
  });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /^UNDETERMINED {7}01-01-S06 {2}#726: gh not found$/m);
  assert.match(out.stdout, /undetermined 1$/m);
});

// --- the report only reports; broken inputs are what fail ---

test("findings leave the exit code at 0 between the report-only banner and the count", () => {
  const root = repo({
    [FRONTEND]: edit(FRONTEND, "[01-01-S04] ", ""),
    [INTEGRATION]: edit(INTEGRATION, "[01-01-S02][01-01-S03] ", "[01-01-S08] "),
  });
  const { code, out } = run(["--root", root, "--offline"]);
  assert.equal(code, 0);
  const lines = out.trimEnd().split("\n");
  assert.equal(lines[0], "check-scenario-coverage: report only, findings do not fail the run");
  assert.equal(lines.at(-1), "check-scenario-coverage: 5 finding(s)");
  assert.match(out, /^NO_OWNER {11}01-01-S08/m);
});

test("--offline together with --issues is a usage error", () => {
  const { code, err } = run(["--offline", "--issues", "x.json"]);
  assert.equal(code, 2);
  assert.match(err, /--issues and --offline cannot be used together/);
});

test("unknown options and missing values are usage errors", () => {
  assert.throws(() => parseArgs(["--bogus"]), /unknown option --bogus/);
  assert.throws(() => parseArgs(["--root"]), /--root needs a value/);
  assert.throws(() => parseArgs(["--issues", "--offline"]), /--issues needs a value/);
  assert.equal(run(["--ledger"]).code, 2);
});

test("--check-input rejects an issue that is a string", () => {
  const { code, err } = inputError({
    "scenario-ledger.json": ledger({ ...MOVED, issue: "726" }),
  });
  assert.equal(code, 2);
  assert.match(err, /ledger entry 1 \(01-01-S06\): issue is not a positive integer/);
});

test("--check-input prints one line and asks about no issue", () => {
  const { code, out, err } = run(["--root", repo(), "--check-input"], { resolver: NEVER });
  assert.equal(code, 0, err);
  assert.equal(out, "check-scenario-coverage: inputs OK\n");
});

test("--check-input fails when a test location is missing", () => {
  const { code, err } = inputError({ "backend/tests/unit": null });
  assert.equal(code, 2);
  assert.match(err, /test location backend\/tests\/unit does not exist/);
});

test("--check-input fails when docs/specs is missing", () => {
  const { code, err } = inputError({ docs: null });
  assert.equal(code, 2);
  assert.match(err, /docs\/specs does not exist/);
});

test("a page whose IDs do not parse exits 2 and points at check-specs", () => {
  const { code, err } = inputError({ [LOGIN]: edit(LOGIN, "01-01-S03 |", "01-01-S3 |") });
  assert.equal(code, 2);
  assert.match(err, /01-login\.mdx:\d+: ID "01-01-S3" .*run check-specs first/);
});

test("--json prints the pages and findings as one object", () => {
  const root = repo({ [FRONTEND]: edit(FRONTEND, "[01-01-S04] ", "") });
  const { code, out } = run(["--root", root, "--json", "--issues", join(root, "issues-open.json")]);
  assert.equal(code, 0);
  const parsed = JSON.parse(out);
  assert.deepEqual(Object.keys(parsed).sort(), ["findings", "pages"]);
  assert.equal(parsed.pages[0].page, "01-01");
  assert.equal(parsed.pages[0].unmatched, 1);
  assert.deepEqual(Object.keys(parsed.findings[0]).sort(), [
    "detail",
    "file",
    "id",
    "issue",
    "kind",
    "line",
  ]);
  assert.equal(parsed.findings[0].kind, "UNMATCHED");
});

test("the checker imports nothing but Node built-ins", () => {
  const source = readFileSync(SCRIPT, "utf8");
  for (const m of source.matchAll(/^import .* from "([^"]+)";$/gm))
    assert.ok(m[1].startsWith("node:") || m[1].startsWith("./"), m[1]);
});

test("a lone -- forwarded by pnpm is skipped", () => {
  assert.equal(parseArgs(["--", "--offline"]).offline, true);
  const { code } = run(["--", "--root", repo(), "--offline"]);
  assert.equal(code, 0);
});
