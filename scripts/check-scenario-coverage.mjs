#!/usr/bin/env node
// check-scenario-coverage.mjs — map spec Scenario IDs to the tests that cover them (#820).
//
//   node scripts/check-scenario-coverage.mjs
//     [--root <repository root, default: the current directory>]
//     [--ledger <file, default: scenario-ledger.json under the root>]
//     [--issues <file> | --offline]
//     [--json]
//     [--check-input]
//     [--expand]
//     [--page <NN-NN[,NN-NN...]>]
//     [--kind <KIND[,KIND...]>]
//
// Reads every spec page under <root>/docs/specs whose acceptance table has an ID
// column, scans the four test locations of testing-agent-rules T1 for tags of the
// form "[NN-NN-S<n>]" written right after a string's opening quote, reads the
// thin ledger of exceptions, and asks for the state of each issue a moved or
// partial exemption names. It prints one summary line per page and one line per
// finding (UNMATCHED, UNKNOWN_ID, MALFORMED, NO_OWNER, OWNER_UNTAGGED,
// OWNER_NOT_NEEDED, EXPIRED, ISSUE_MISSING, UNDETERMINED, LEDGER_UNKNOWN_ID,
// EXEMPT_WITH_TESTS).
//
// Issue states come from `gh api` by default, from a JSON file with --issues
// ({ "726": "open" }), or are all unknown with --offline. Any failure to learn a
// state other than a missing issue is reported as UNDETERMINED, never as a valid
// exemption.
//
// The text report folds the UNMATCHED findings of each page into one line
// ("UNMATCHED <page>  <n> of <total>  S01–S20, S25"); --expand lists them one
// per line. --page keeps only those pages' summaries and findings, --kind only
// those kinds of finding; with either, the last line reads "N finding(s) shown
// of M". --json never folds, applies the same filters and adds totalFindings,
// the count before filtering.
//
// --check-input only reads and validates the inputs (spec IDs, ledger, test
// locations) and prints "check-scenario-coverage: inputs OK"; it asks about no
// issue, and well-formed --page and --kind values have no effect on it.
//
// Exit codes: 0 the report was printed, whatever it found, or --check-input
// passed; 2 usage error (including a --page or --kind value that cannot be
// used) or an input that is missing or cannot be read. Findings and filters
// never change the exit code: this is a report, not a gate.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AcceptanceTableError,
  SCENARIO_ID_RE,
  acceptanceTable,
  parseScenarioId,
  specParts,
  stripIgnored,
} from "./check-specs.mjs";

/** One or more tags right after an opening quote, followed by whitespace or a quote. */
export const TAG_RE = /(?:"""|'''|["'`])((?:\[\d{2}-\d{2}-S\d{2,}\])+)(?=[\s"'`])/g;
/** Anything that looks like an attempt at a tag, to report the malformed ones. */
export const LOOSE_TAG_RE = /\[\d+-\d+-[Ss]\d+\]/g;
const STRICT_TAG_RE = /^\[\d{2}-\d{2}-S\d{2,}\]$/;

/** The test locations of testing-agent-rules T1 and the layers each can hold. */
export const LOCATIONS = [
  { name: "backend/tests/unit", layers: ["unit"], file: (n) => /^test_.*\.py$/.test(n) },
  {
    name: "backend/tests/integration",
    layers: ["integration"],
    file: (n) => /^test_.*\.py$/.test(n),
  },
  {
    name: "frontend/src",
    layers: ["unit", "integration"],
    file: (n) => /\.test\.tsx?$/.test(n),
  },
  { name: "e2e", layers: ["e2e"], file: (n) => /\.spec\.ts$/.test(n) },
];

const LAYERS = ["unit", "integration", "e2e"];
const STATUSES = ["moved", "partial"];
const ENTRY_KEYS = ["id", "owner", "status", "issue", "note"];
const TOP_KEYS = ["$comment", "entries"];
const FILE_STATES = ["open", "closed", "missing"];
const GH_TIMEOUT_MS = 15_000;

const BANNER = "check-scenario-coverage: report only, findings do not fail the run";

/** Every kind of finding classify() can produce; --kind accepts only these. */
export const KINDS = [
  "UNMATCHED",
  "UNKNOWN_ID",
  "MALFORMED",
  "NO_OWNER",
  "OWNER_UNTAGGED",
  "OWNER_NOT_NEEDED",
  "EXPIRED",
  "ISSUE_MISSING",
  "UNDETERMINED",
  "LEDGER_UNKNOWN_ID",
  "EXEMPT_WITH_TESTS",
];
const PAGE_RE = /^\d{2}-\d{2}$/;

/** A usage error or an input that cannot be read; main() turns it into exit code 2. */
export class InputError extends Error {}

const FLAGS = {
  "--offline": "offline",
  "--json": "json",
  "--check-input": "checkInput",
  "--expand": "expand",
};
const VALUED = ["--root", "--ledger", "--issues", "--page", "--kind"];

/**
 * Parse argv; throw InputError on an unknown option, a missing value, a
 * conflict, a --page entry that is not NN-NN or a --kind entry that is not a
 * known kind. --page and --kind come back as arrays. Whether a --page entry is
 * a page with an ID column is only known once the specs are read; see
 * checkCoverage().
 */
export function parseArgs(argv) {
  const options = { offline: false, json: false, checkInput: false, expand: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    // A lone "--" is what pnpm may forward before the script's own options.
    if (arg === "--") continue;
    if (Object.hasOwn(FLAGS, arg)) {
      options[FLAGS[arg]] = true;
    } else if (VALUED.includes(arg)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--"))
        throw new InputError(`${arg} needs a value`);
      options[arg.slice(2)] = value;
      i += 1;
    } else {
      throw new InputError(`unknown option ${arg}`);
    }
  }
  if (options.offline && options.issues !== undefined)
    throw new InputError("--issues and --offline cannot be used together");
  if (options.page !== undefined) {
    options.page = options.page.split(",");
    for (const page of options.page)
      if (!PAGE_RE.test(page)) throw new InputError(`--page: "${page}" is not NN-NN`);
  }
  if (options.kind !== undefined) {
    options.kind = options.kind.split(",");
    for (const kind of options.kind)
      if (!KINDS.includes(kind))
        throw new InputError(`--kind: ${kind} is not a known kind (one of ${KINDS.join(", ")})`);
  }
  return options;
}

const lineOf = (text, index) => text.slice(0, index).split("\n").length;

function listFiles(dir, keep) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(path, keep));
    else if (entry.isFile() && keep(entry.name)) out.push(path);
  }
  return out;
}

const toRel = (root, path) =>
  path
    .slice(root.length + 1)
    .split("\\")
    .join("/");

/**
 * Every spec page under <root>/docs/specs whose acceptance table has an ID
 * column, as { page, file, scenarios: [{ id, key, name, line }] }. Throws
 * InputError when docs/specs is missing or a page cannot be read; check-specs
 * owns the detailed ID rules, so the message sends the reader there.
 */
export function readSpecIds(root) {
  const specsDir = join(root, "docs", "specs");
  if (!existsSync(specsDir)) throw new InputError("docs/specs does not exist");
  const pages = [];
  for (const path of listFiles(specsDir, (n) => n.endsWith(".mdx")).sort()) {
    const rel = toRel(join(root, "docs"), path);
    const parts = specParts(rel);
    if (!parts) continue;
    const file = `docs/${rel}`;
    let table;
    try {
      table = acceptanceTable(stripIgnored(readFileSync(path, "utf8")));
    } catch (err) {
      if (!(err instanceof AcceptanceTableError)) throw err;
      throw new InputError(`${file}:${err.line}: ${err.message}; run check-specs first`);
    }
    if (!table || table.idColumn < 0) continue;
    const seen = new Set();
    const scenarios = table.rows.map(({ id, name, line }) => {
      const parsed = parseScenarioId(id);
      if (!parsed || parsed.number < 1 || parsed.page !== parts.number || seen.has(parsed.key))
        throw new InputError(
          `${file}:${line}: ID "${id}" cannot be read as a Scenario ID of ${parts.number}; run check-specs first`,
        );
      seen.add(parsed.key);
      return { id, key: parsed.key, name, line };
    });
    pages.push({ page: parts.number, file, scenarios });
  }
  return pages;
}

/**
 * Scan the four test locations. Returns { hits, malformed }: each hit is
 * { key, written, file, line, location } for one tag; each malformed entry is
 * { written, file, line } for text that looks like a tag but is not one.
 * Throws InputError when a location does not exist.
 */
export function scanTestTags(root) {
  const hits = [];
  const malformed = [];
  for (const location of LOCATIONS) {
    const dir = join(root, ...location.name.split("/"));
    if (!existsSync(dir) || !statSync(dir).isDirectory())
      throw new InputError(`test location ${location.name} does not exist`);
    for (const path of listFiles(dir, location.file).sort()) {
      const text = readFileSync(path, "utf8");
      const file = toRel(root, path);
      for (const m of text.matchAll(TAG_RE)) {
        const start = m.index + m[0].length - m[1].length;
        for (const t of m[1].matchAll(/\[(\d{2}-\d{2}-S\d{2,})\]/g)) {
          hits.push({
            key: parseScenarioId(t[1]).key,
            written: t[0],
            file,
            line: lineOf(text, start + t.index),
            location: location.name,
          });
        }
      }
      for (const m of text.matchAll(LOOSE_TAG_RE)) {
        if (!STRICT_TAG_RE.test(m[0]))
          malformed.push({ written: m[0], file, line: lineOf(text, m.index) });
      }
    }
  }
  return { hits, malformed };
}

/** Read and validate the ledger; throw InputError naming the entry and the rule it breaks. */
export function readLedger(path) {
  if (!existsSync(path)) throw new InputError(`ledger not found: ${path}`);
  let data;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new InputError(`ledger ${path} is not valid JSON (${err.message})`);
  }
  if (data === null || typeof data !== "object" || Array.isArray(data))
    throw new InputError("ledger: the top level must be an object");
  for (const key of Object.keys(data))
    if (!TOP_KEYS.includes(key)) throw new InputError(`ledger: unknown top-level key "${key}"`);
  if (!Array.isArray(data.entries)) throw new InputError('ledger: "entries" must be an array');
  const seen = new Map();
  return data.entries.map((entry, i) => {
    const n = i + 1;
    const where = `ledger entry ${n}${typeof entry?.id === "string" ? ` (${entry.id})` : ""}`;
    const fail = (msg) => {
      throw new InputError(`${where}: ${msg}`);
    };
    if (entry === null || typeof entry !== "object" || Array.isArray(entry))
      fail("must be an object");
    for (const key of Object.keys(entry))
      if (!ENTRY_KEYS.includes(key)) fail(`unknown field "${key}"`);
    if (typeof entry.id !== "string") fail("id is missing");
    const parsed = parseScenarioId(entry.id);
    if (!SCENARIO_ID_RE.test(entry.id) || !parsed || parsed.number < 1)
      fail(`id "${entry.id}" is not NN-NN-S<n> with at least two digits, numbered from 1`);
    if (typeof entry.note !== "string" || entry.note.trim() === "")
      fail("note must be a non-empty string");
    if (entry.owner === undefined && entry.status === undefined) fail("needs an owner or a status");
    if (entry.owner !== undefined && !LAYERS.includes(entry.owner))
      fail(`owner must be one of ${LAYERS.join(", ")}`);
    if (entry.status !== undefined) {
      if (!STATUSES.includes(entry.status)) fail(`status must be one of ${STATUSES.join(", ")}`);
      if (entry.issue === undefined) fail(`status "${entry.status}" needs an issue`);
    } else if (entry.issue !== undefined) {
      fail("has an issue without a status");
    }
    if (entry.issue !== undefined && !(Number.isInteger(entry.issue) && entry.issue > 0))
      fail("issue is not a positive integer");
    if (seen.has(parsed.key))
      fail(`${entry.id} is already listed in entry ${seen.get(parsed.key)}`);
    seen.set(parsed.key, n);
    return { ...entry, key: parsed.key };
  });
}

// --- issue state ----------------------------------------------------------------

/** Every issue is unknown: --offline. */
export class OfflineIssueResolver {
  state() {
    return { kind: "unknown", reason: "offline" };
  }
}

/** States read from a JSON file of { "<number>": "open" | "closed" | "missing" }. */
export class FileIssueResolver {
  constructor(path) {
    if (!existsSync(path)) throw new InputError(`issue state file not found: ${path}`);
    let data;
    try {
      data = JSON.parse(readFileSync(path, "utf8"));
    } catch (err) {
      throw new InputError(`issue state file ${path} is not valid JSON (${err.message})`);
    }
    if (data === null || typeof data !== "object" || Array.isArray(data))
      throw new InputError("issue state file: the top level must be an object");
    for (const [number, state] of Object.entries(data)) {
      if (!/^[1-9]\d*$/.test(number))
        throw new InputError(`issue state file: "${number}" is not an issue number`);
      if (!FILE_STATES.includes(state))
        throw new InputError(
          `issue state file: #${number} has state ${JSON.stringify(state)}, not one of ${FILE_STATES.join(", ")}`,
        );
    }
    this.states = data;
  }

  state(number) {
    const kind = this.states[String(number)];
    if (kind === undefined) return { kind: "unknown", reason: "not in the issue state file" };
    return { kind, reason: `#${number} is ${kind} in the issue state file` };
  }
}

const ghExec = (args) =>
  execFileSync("gh", args, {
    encoding: "utf8",
    timeout: GH_TIMEOUT_MS,
    stdio: ["ignore", "pipe", "pipe"],
  });

/**
 * The default: one `gh api` call per issue number, 15 seconds each. `exec`
 * takes the argument list and returns stdout or throws like execFileSync; tests
 * replace it so no request is ever sent.
 */
export class GhIssueResolver {
  constructor(exec = ghExec) {
    this.exec = exec;
  }

  state(number) {
    let stdout;
    try {
      stdout = this.exec([
        "api",
        `repos/{owner}/{repo}/issues/${number}`,
        "--jq",
        "{state: .state, pr: (.pull_request != null)}",
      ]);
    } catch (err) {
      if (err?.code === "ENOENT") return { kind: "unknown", reason: "gh not found" };
      if (err?.code === "ETIMEDOUT" || err?.signal === "SIGTERM")
        return { kind: "unknown", reason: `gh timed out after ${GH_TIMEOUT_MS / 1000}s` };
      const stderr = String(err?.stderr ?? "").trim();
      if (/HTTP (?:404|410)\b/.test(stderr))
        return { kind: "missing", reason: `#${number} does not exist (${stderr.split("\n")[0]})` };
      return { kind: "unknown", reason: stderr.split("\n")[0] || `gh failed (${err?.message})` };
    }
    let parsed;
    try {
      parsed = JSON.parse(stdout);
    } catch {
      return { kind: "unknown", reason: "gh returned something that is not JSON" };
    }
    if (parsed.pr === true) return { kind: "missing", reason: `#${number} is a pull request` };
    if (parsed.state === "open" || parsed.state === "closed")
      return { kind: parsed.state, reason: `#${number} is ${parsed.state}` };
    return { kind: "unknown", reason: `gh returned state ${JSON.stringify(parsed.state)}` };
  }
}

/** Ask `resolver` once per distinct number; returns Map<number, { kind, reason }>. */
export function resolveIssues(numbers, resolver) {
  const out = new Map();
  for (const n of numbers) if (!out.has(n)) out.set(n, resolver.state(n));
  return out;
}

// --- classification ---------------------------------------------------------------

const ownerCovers = (owner, location) =>
  LOCATIONS.find((l) => l.name === location).layers.includes(owner);

/**
 * Give every spec ID a status and collect the findings. Pure: all inputs are
 * already read. Returns { pages, findings }.
 */
export function classify(pages, scan, entries, issues) {
  const findings = [];
  const add = (kind, fields) =>
    findings.push({ kind, id: null, file: null, line: null, issue: null, detail: "", ...fields });
  const known = new Map(pages.flatMap((p) => p.scenarios.map((s) => [s.key, s])));
  const byKey = new Map();
  for (const hit of scan.hits) {
    if (!known.has(hit.key)) {
      add("UNKNOWN_ID", { file: hit.file, line: hit.line, detail: hit.written });
      continue;
    }
    if (!byKey.has(hit.key)) byKey.set(hit.key, new Set());
    byKey.get(hit.key).add(hit.location);
  }
  for (const m of scan.malformed)
    add("MALFORMED", { file: m.file, line: m.line, detail: m.written });
  const ledgerByKey = new Map();
  for (const entry of entries) {
    if (!known.has(entry.key))
      add("LEDGER_UNKNOWN_ID", { id: entry.id, detail: "not in any spec" });
    else ledgerByKey.set(entry.key, entry);
  }

  const summaries = pages.map((page) => {
    const counts = { covered: 0, partial: 0, exempt: 0, unmatched: 0, undetermined: 0 };
    const scenarios = page.scenarios.map((s) => {
      const locations = LOCATIONS.map((l) => l.name).filter((n) => byKey.get(s.key)?.has(n));
      const tagged = locations.length > 0;
      const entry = ledgerByKey.get(s.key);
      let status = tagged ? "covered" : "unmatched";
      if (entry?.status) {
        const state = issues.get(entry.issue) ?? { kind: "unknown", reason: "not resolved" };
        const issue = entry.issue;
        if (state.kind === "open") {
          if (entry.status === "partial") status = "partial";
          else if (tagged)
            add("EXEMPT_WITH_TESTS", {
              id: s.id,
              issue,
              detail: `#${issue} is still open but tests already carry this ID; the ledger entry may be stale`,
            });
          else status = "exempt";
        } else if (state.kind === "closed") {
          add("EXPIRED", {
            id: s.id,
            issue,
            detail: `#${issue} is closed; add the test or rewrite the ledger entry`,
          });
        } else if (state.kind === "missing") {
          add("ISSUE_MISSING", { id: s.id, issue, detail: `#${issue}: ${state.reason}` });
        } else {
          add("UNDETERMINED", { id: s.id, issue, detail: `#${issue}: ${state.reason}` });
          if (!tagged) status = "undetermined";
        }
      }
      if (status === "unmatched" && !entry?.status) add("UNMATCHED", { id: s.id, detail: s.name });
      if (entry?.owner !== undefined) {
        const ownerTagged = locations.some((l) => ownerCovers(entry.owner, l));
        if (locations.length === 1 && ownerTagged)
          add("OWNER_NOT_NEEDED", {
            id: s.id,
            detail: `only ${locations[0]} carries this ID; drop the owner`,
          });
        else if (!ownerTagged)
          add("OWNER_UNTAGGED", {
            id: s.id,
            detail: `owner ${entry.owner} has no test tagged with this ID`,
          });
      } else if (locations.length >= 2) {
        add("NO_OWNER", { id: s.id, detail: `tagged in ${locations.join(", ")}; name an owner` });
      }
      counts[status] += 1;
      return { id: s.id, name: s.name, status, locations };
    });
    return { page: page.page, file: page.file, total: scenarios.length, ...counts, scenarios };
  });
  return { pages: summaries, findings };
}

/**
 * Read every input under options.root and classify. options.resolver answers
 * issue states (default: GhIssueResolver). options.pages, when given, lists the
 * pages a --page filter asked for; each must be a page with an ID column, which
 * is checked right after the specs are read, before any issue is asked about.
 * Throws InputError on a broken input or such a page.
 */
export function checkCoverage({
  root = process.cwd(),
  ledger,
  resolver = new GhIssueResolver(),
  pages: wanted,
}) {
  const absRoot = resolve(root);
  const pages = readSpecIds(absRoot);
  for (const page of wanted ?? [])
    if (!pages.some((p) => p.page === page))
      throw new InputError(`--page: ${page} is not a spec page with an ID column`);
  const scan = scanTestTags(absRoot);
  const entries = readLedger(ledger ?? join(absRoot, "scenario-ledger.json"));
  const numbers = entries.filter((e) => e.status !== undefined).map((e) => e.issue);
  return classify(pages, scan, entries, resolveIssues(numbers, resolver));
}

/**
 * The page a finding belongs to, or null when none can be read. A finding with
 * an ID (LEDGER_UNKNOWN_ID included) belongs to its ID's page; UNKNOWN_ID and
 * MALFORMED to the NN-NN page their written tag starts with.
 */
function findingPage(finding) {
  const text = finding.id ?? finding.detail;
  return /^\[?(\d{2}-\d{2})-/.exec(text)?.[1] ?? null;
}

/**
 * Narrow a classify() result to view.page (summaries and findings) and
 * view.kind (findings only); either may be undefined for no filter. A finding
 * whose page cannot be read is kept by any --page filter, so a broken tag is
 * never hidden. Pure. Returns { pages, findings, totalFindings }, where
 * totalFindings is the count before filtering.
 */
export function filterResult(result, view = {}) {
  const { page, kind } = view;
  const pages = page ? result.pages.filter((p) => page.includes(p.page)) : result.pages;
  const findings = result.findings.filter((f) => {
    if (kind && !kind.includes(f.kind)) return false;
    if (!page) return true;
    const owner = findingPage(f);
    return owner === null || page.includes(owner);
  });
  return { pages, findings, totalFindings: result.findings.length };
}

/** Sort Scenario IDs by number and join consecutive runs: "S01–S20, S25". */
function compressIds(ids) {
  const sorted = ids
    .map((id) => ({
      number: parseScenarioId(id).number,
      written: id.slice(id.lastIndexOf("-") + 1),
    }))
    .sort((a, b) => a.number - b.number);
  const runs = [];
  for (const id of sorted) {
    const last = runs.at(-1);
    if (last && id.number === last.to.number + 1) last.to = id;
    else runs.push({ from: id, to: id });
  }
  return runs
    .map(({ from, to }) => (from === to ? from.written : `${from.written}–${to.written}`))
    .join(", ");
}

/**
 * The text report: banner, one summary line per page, one line per finding,
 * count. Unless options.expand is set, the UNMATCHED findings of a page share
 * one line, printed where the page's first UNMATCHED would be. options.filtered
 * turns the last line into "N finding(s) shown of M", with M taken from
 * result.totalFindings. The count is always one per finding, folded or not.
 */
export function formatText(result, { expand = false, filtered = false } = {}) {
  const lines = [BANNER];
  for (const p of result.pages) {
    lines.push(
      `${p.page}  ${p.total} scenarios  covered ${p.covered}  partial ${p.partial}  exempt ${p.exempt}  unmatched ${p.unmatched}  undetermined ${p.undetermined}`,
    );
  }
  const unmatchedByPage = new Map();
  if (!expand)
    for (const f of result.findings) {
      if (f.kind !== "UNMATCHED") continue;
      const page = findingPage(f);
      if (!unmatchedByPage.has(page)) unmatchedByPage.set(page, []);
      unmatchedByPage.get(page).push(f.id);
    }
  const folded = new Set();
  for (const f of result.findings) {
    if (!expand && f.kind === "UNMATCHED") {
      const page = findingPage(f);
      if (folded.has(page)) continue;
      folded.add(page);
      const ids = unmatchedByPage.get(page);
      const total = result.pages.find((p) => p.page === page)?.total ?? ids.length;
      lines.push(`${f.kind.padEnd(19)}${page}  ${ids.length} of ${total}  ${compressIds(ids)}`);
      continue;
    }
    const subject = f.id ?? `${f.file}:${f.line}`;
    lines.push(`${f.kind.padEnd(19)}${subject}  ${f.detail}`);
  }
  const count = `check-scenario-coverage: ${result.findings.length} finding(s)`;
  lines.push(filtered ? `${count} shown of ${result.totalFindings}` : count);
  return `${lines.join("\n")}\n`;
}

/** Run the checker; returns the exit code and writes to the given streams. */
export function main(
  argv,
  { stdout = process.stdout, stderr = process.stderr, resolver: injected } = {},
) {
  try {
    const options = parseArgs(argv);
    const root = resolve(options.root ?? process.cwd());
    const ledger = options.ledger ? resolve(options.ledger) : join(root, "scenario-ledger.json");
    const resolver =
      injected ??
      (options.offline
        ? new OfflineIssueResolver()
        : options.issues !== undefined
          ? new FileIssueResolver(resolve(options.issues))
          : new GhIssueResolver());
    if (options.checkInput) {
      readSpecIds(root);
      scanTestTags(root);
      readLedger(ledger);
      stdout.write("check-scenario-coverage: inputs OK\n");
      return 0;
    }
    const result = filterResult(checkCoverage({ root, ledger, resolver, pages: options.page }), {
      page: options.page,
      kind: options.kind,
    });
    const filtered = options.page !== undefined || options.kind !== undefined;
    stdout.write(
      options.json
        ? `${JSON.stringify(result, null, 2)}\n`
        : formatText(result, { expand: options.expand, filtered }),
    );
    return 0;
  } catch (err) {
    if (!(err instanceof InputError)) throw err;
    stderr.write(`check-scenario-coverage: ${err.message}\n`);
    return 2;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
