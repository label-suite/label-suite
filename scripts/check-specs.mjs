#!/usr/bin/env node
// Structural checks for the PRD, glossary and module specs under docs/specs/.
// The writing rules live in .claude/skills/prd-writing/SKILL.md and
// .claude/skills/spec-writing/SKILL.md; this script enforces the parts of them
// that a machine can verify.
//
// Usage: node scripts/check-specs.mjs [docs-dir] [--base <git-ref>]   (default: docs)
//        node scripts/check-specs.mjs --extract-legacy <legacy spec.md>
// The first form exits 1 when any ERROR is reported and 2 on a usage error or
// when <git-ref> is not a commit. With --base, every spec page is also compared
// with its version at <git-ref> so issued Scenario IDs stay append-only (#820);
// without it, a line says those rules were not checked whenever a page has an
// ID column. A lone "--" (as pnpm may forward it) is skipped. The second form
// prints the IDs a legacy spec defines, one per line, to seed
// docs/specs/legacy/*.ids.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const PRD_PATH = "specs/00-prd.mdx";
export const GLOSSARY_PATH = "specs/glossary.mdx";

export const PRD_CHAPTERS = [
  "文件資訊",
  "專案概述",
  "使用者角色",
  "專案範圍",
  "Site Map",
  "模組架構與串接",
  "術語",
];

export const SPEC_CHAPTERS = [
  "目標",
  "使用角色",
  "業務流程",
  "規格",
  "卡控機制",
  "邊界情況（Edge Case）",
  "驗收標準",
  "待釐清",
  "已確認決議",
  "變更紀錄",
  "Q&A",
];

export const MAPPING_CHAPTER = "附錄：舊編號對照";
export const ACCEPTANCE_CHAPTER = "驗收標準";

// docs/specs/NN-<module>/NN-<page>.mdx; index.mdx inside a module is not a spec.
const MODULE_DIR_RE = /^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SPEC_FILE_RE = /^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.mdx$/;

// The numbering the legacy specs actually use: FR-001, FR-004a, FR-004aaa,
// FR-0010, FR-002c-1, FR-009A1, FR-024A-1, SC-003aa, AC-1.3, AC-2A.1,
// AC-2A.2a, AC-3.1A.
const ID_SOURCE = String.raw`(?:FR|SC)-\d{2,4}[A-Za-z]{0,3}\d*(?:-\d+)?|AC-\d+[A-Za-z]?(?:\.\d+[A-Za-z]?)+`;
// A page that collects two legacy sources prefixes each ID with its source
// ("shared:FR-001", "foundation:FR-001"), so same-named IDs stay distinct.
const SOURCE_PREFIX = String.raw`(?:[a-z][a-z0-9-]*:)?`;
const ID_RE = new RegExp(String.raw`^${SOURCE_PREFIX}(?:${ID_SOURCE})$`);
const DELETED_MARK = "刪除";
const SCENARIO_PREFIX_RE = /^Scenario[：:]\s*/;

// Blank out fenced code, MDX comments and inline code so examples inside them
// are not checked, while keeping line numbers stable for the report. Headings
// keep their inline code, since it is part of the rendered anchor.
export function stripIgnored(text) {
  const blank = (s) => s.replace(/[^\n]/g, "");
  return text
    .replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, blank)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank)
    .replace(/^(?!#{1,6} ).*$/gm, (line) =>
      line.replace(/(`+)[^`\n]+?\1/g, (s) => " ".repeat(s.length)),
    );
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

// Headings of the given depth with their line numbers.
function headings(text, depth) {
  const out = [];
  const re = new RegExp(String.raw`^#{${depth}} +(.+?)\s*$`, "gm");
  let m;
  while ((m = re.exec(text)) !== null)
    out.push({ title: m[1], line: lineOf(text, m.index), index: m.index });
  return out;
}

export const chapters = (text) => headings(text, 2);

function checkChapterOrder(file, text, expected, allowedTail, report) {
  const found = chapters(text);
  const titles = found.map((c) => c.title);
  const tail = allowedTail && titles.at(-1) === allowedTail ? 1 : 0;
  const body = titles.slice(0, titles.length - tail);

  for (const name of expected) {
    if (!body.includes(name)) report.error(file, 1, `missing chapter "## ${name}"`);
  }
  for (const c of found.slice(0, found.length - tail)) {
    if (!expected.includes(c.title))
      report.error(file, c.line, `unexpected chapter "## ${c.title}"`);
  }
  const present = body.filter((t) => expected.includes(t));
  const order = expected.filter((t) => present.includes(t));
  if (present.join("\n") !== order.join("\n")) {
    report.error(file, 1, `chapters out of order; expected: ${order.join(" > ")}`);
  }
}

// Slice of text belonging to one H2 chapter, as [start, end) offsets.
function chapterRange(text, title) {
  const found = chapters(text);
  const i = found.findIndex((c) => c.title === title);
  if (i < 0) return null;
  return [found[i].index, found[i + 1]?.index ?? text.length];
}

// Heading anchors as NoteCraft renders them (github-slugger rules): lowercase,
// drop punctuation, spaces to "-", and a "-N" suffix for repeated headings.
//
// A heading may hold links, images and inline code, and the anchor comes from
// the text the reader sees (@astrojs/markdown-remark's rehypeHeadingIds walks
// the HTML tree and collects text nodes only). So a link contributes its text
// and not its URL, an image contributes nothing because its alt is an
// attribute, and inline code contributes its contents verbatim — including any
// `[a](b)` inside it, which is not a link at all.
export function slug(title) {
  const code = [];
  // Trim the written heading, not what is left after an image is dropped: a
  // heading that opens with an image really does start its anchor with "-".
  return (
    title
      .trim()
      .replace(/`[^`]*`/g, (m) => `\u0000${code.push(m) - 1}\u0000`)
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\u0000(\d+)\u0000/g, (_, i) => code[Number(i)])
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M} _-]/gu, "")
      .replace(/ /g, "-")
      // Astro drops one trailing dash after github-slugger runs
      // (rehype-collect-headings.js: `if (slug.endsWith("-")) slug = slug.slice(0, -1)`),
      // which is what a heading ending in an emoji leaves behind.
      .replace(/-$/, "")
  );
}

function anchors(text) {
  const seen = new Map();
  const out = new Set();
  for (const h of [1, 2, 3, 4, 5, 6]
    .flatMap((d) => headings(text, d))
    .sort((a, b) => a.index - b.index)) {
    const base = slug(h.title);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.add(n === 0 ? base : `${base}-${n}`);
  }
  return out;
}

// Every define/ref id, whatever its namespace; term.* ids are also resolved.
const DEF_ID_RE = /^:{3,}define\{[^}]*\bid="([^"]*)"/gm;
// The same define, read for its label so a reference can be held to it.
// Directive attributes are unordered, so the brace body is read whole and each
// attribute picked out of it; keying on id-then-label missed label-first ones.
const DEF_ATTRS_RE = /^:{3,}define\{([^}\n]*)/gm;
const attrOf = (attrs, name) => attrs.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
const REF_ID_RE = /(?<![:\\]):ref\[([^\]]*)\]\{[^}]*\bid="([^"]*)"/g;
// Letters, digits, _ and -, in .-separated segments. NoteCraft fails the whole
// build on anything else, such as a space.
const ID_FORMAT_RE = /^[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*$/u;
// Glossary terms: term.<English kebab-case>, e.g. term.system-role.
const TERM_ID_RE = /^term\.[a-z0-9]+(?:-[a-z0-9]+)*$/;

function checkTerms(files, glossaryRel, report) {
  const defined = new Map();
  const checkFormat = (f, id, line) => {
    if (!ID_FORMAT_RE.test(id)) {
      report.error(
        f.rel,
        line,
        `id "${id}" may only use letters, digits, _ and - in .-separated segments`,
      );
    } else if (id.startsWith("term.") && !TERM_ID_RE.test(id)) {
      report.error(f.rel, line, `term id "${id}" must be term.<english-kebab-case>`);
    }
  };
  for (const f of files) {
    for (const m of f.text.matchAll(DEF_ID_RE)) {
      const line = lineOf(f.text, m.index);
      checkFormat(f, m[1], line);
      if (!m[1].startsWith("term.")) continue;
      if (f.rel !== glossaryRel) {
        report.error(f.rel, line, `term "${m[1]}" must be defined in ${glossaryRel}`);
      }
      if (defined.has(m[1])) {
        report.error(f.rel, line, `term "${m[1]}" is already defined in ${defined.get(m[1])}`);
      } else {
        defined.set(m[1], `${f.rel}:${line}`);
      }
    }
  }
  // Labels, so a reference can be held to the wording the glossary settled on.
  // A term.* label is the glossary's to settle (any other definition of one is
  // already an error above) and the first definition of any other id wins, so a
  // stray copy cannot turn every correct reference into a mismatch.
  const labels = new Map();
  for (const f of files) {
    for (const m of f.text.matchAll(DEF_ATTRS_RE)) {
      const id = attrOf(m[1], "id");
      const label = attrOf(m[1], "label");
      if (id === undefined || label === undefined) continue;
      if (id.startsWith("term.") && f.rel !== glossaryRel) continue;
      if (!labels.has(id)) labels.set(id, label);
    }
  }
  for (const f of files) {
    for (const m of f.text.matchAll(REF_ID_RE)) {
      const [, display, id] = m;
      const line = lineOf(f.text, m.index);
      checkFormat(f, id, line);
      if (id.startsWith("term.") && !defined.has(id)) {
        report.error(f.rel, line, `reference to undefined term "${id}"`);
        continue;
      }
      // A reference that renames the term quietly forks the vocabulary: the
      // glossary says one thing and the page says another, and check:specs used
      // to pass because the id resolved (#150).
      // The display text has to be the bare label: emphasis or padding around it
      // renders differently, so it is a rename like any other.
      const label = labels.get(id);
      if (label !== undefined && display !== label) {
        report.error(
          f.rel,
          line,
          `ref text "${display}" does not match the label "${label}" of ${id}`,
        );
      }
    }
  }
}

export const FRONTMATTER_FIELDS = [
  "title",
  "description",
  "category",
  "tags",
  "createdAt",
  "updatedAt",
];
const DATE_FIELDS = ["createdAt", "updatedAt"];
// NoteCraft drops a page whose dates YAML parses as Date objects, so they stay quoted strings.
const QUOTED_DATE_RE = /^(["'])\d{4}-\d{2}-\d{2}\1$/;

function checkFrontmatter(file, text, report) {
  const m = text.match(/^---\n([\s\S]*?)\n---[ \t]*$/m);
  if (!m || m.index !== 0) {
    report.error(file, 1, "frontmatter is missing");
    return;
  }
  const fields = new Map();
  m[1].split("\n").forEach((raw, i) => {
    const f = raw.match(/^([A-Za-z]\w*):[ \t]*(.*?)\s*$/);
    if (f) fields.set(f[1], { value: f[2], line: i + 2 });
  });
  for (const name of FRONTMATTER_FIELDS) {
    if (!fields.has(name)) report.error(file, 1, `frontmatter field "${name}" is missing`);
  }
  for (const name of DATE_FIELDS) {
    const f = fields.get(name);
    if (f && !QUOTED_DATE_RE.test(f.value)) {
      report.error(
        file,
        f.line,
        `${name} must be a quoted "YYYY-MM-DD" string, got ${f.value || "nothing"}`,
      );
    }
  }
}

function tableRows(text, start, end) {
  const rows = [];
  const lines = text.slice(start, end).split("\n");
  const first = lineOf(text, start);
  lines.forEach((raw, i) => {
    if (!/^\s*\|/.test(raw) || /^\s*\|[\s:|-]+\|\s*$/.test(raw)) return;
    const cells = raw
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((c) => c.trim());
    rows.push({ cells, line: first + i });
  });
  return rows;
}

// Scenario IDs (#820): NN-NN-S<n>, the page number then at least two digits.
// Uniqueness is by value, so S07 and S007 are the same number; S00 has the
// shape but is rejected by checkScenarios, since numbering starts at 1.
export const SCENARIO_ID_RE = /^(\d{2}-\d{2})-S(\d{2,})$/;

// "01-01-S007" -> { page: "01-01", number: 7, key: "01-01-S7" }; null when the
// text is not a Scenario ID at all.
export function parseScenarioId(id) {
  const m = SCENARIO_ID_RE.exec(id);
  if (!m) return null;
  const number = Number(m[2]);
  return { page: m[1], number, key: `${m[1]}-S${number}` };
}

const NO_SCENARIO_COLUMN = "the acceptance table has no Scenario column";

// Thrown by acceptanceTable() for a header without a Scenario column, so that
// no caller can fall back to reading the first cell.
export class AcceptanceTableError extends Error {
  constructor(message, line) {
    super(message);
    this.name = "AcceptanceTableError";
    this.line = line;
  }
}

// The first table in "## 驗收標準", located by its header: the cell reading
// "Scenario" is the name column and the cell reading "ID", when present, is the
// ID column. `text` is expected to have been through stripIgnored() already, so
// rows inside MDX comments and fences are gone. Returns null when the page has
// no acceptance chapter or the chapter has no table; throws
// AcceptanceTableError when the header has no Scenario column.
export function acceptanceTable(text) {
  const range = chapterRange(text, ACCEPTANCE_CHAPTER);
  if (!range) return null;
  // Offsets of the first run of "|" lines inside the chapter.
  const isRow = (l) => /^\s*\|/.test(l);
  let start = -1;
  let end = range[1];
  let at = range[0];
  for (const l of text.slice(range[0], range[1]).split("\n")) {
    if (start < 0 && isRow(l)) start = at;
    else if (start >= 0 && !isRow(l)) {
      end = at;
      break;
    }
    at += l.length + 1;
  }
  if (start < 0) return null;
  const [head, ...rest] = tableRows(text, start, Math.min(end, range[1]));
  if (!head) return null;
  const scenarioColumn = head.cells.indexOf("Scenario");
  if (scenarioColumn < 0) throw new AcceptanceTableError(NO_SCENARIO_COLUMN, head.line);
  const idColumn = head.cells.indexOf("ID");
  return {
    header: head.cells,
    headerLine: head.line,
    scenarioColumn,
    idColumn,
    rows: rest.map(({ cells, line }) => ({
      id: idColumn < 0 ? null : (cells[idColumn] ?? ""),
      name: cells[scenarioColumn] ?? "",
      line,
    })),
  };
}

// Every row of the acceptance table as { id, name, line }; id is null on a page
// without an ID column. An empty array when there is no table; throws
// AcceptanceTableError when the header has no Scenario column.
export function scenarios(text) {
  const table = acceptanceTable(text);
  if (!table) return [];
  return table.rows;
}

function checkScenarioIds(file, rows, page, report) {
  const seen = new Map();
  for (const { id, line } of rows) {
    if (!id) {
      report.error(file, line, "a Scenario row has no ID");
      continue;
    }
    const parsed = parseScenarioId(id);
    if (!parsed) {
      report.error(file, line, `ID "${id}" is not NN-NN-S<n> with at least two digits`);
      continue;
    }
    if (parsed.number < 1) {
      report.error(file, line, `ID "${id}" must be numbered from 1`);
      continue;
    }
    if (page && parsed.page !== page) {
      report.error(file, line, `ID "${id}" belongs to ${parsed.page}, this page is ${page}`);
      continue;
    }
    const before = seen.get(parsed.key);
    if (before)
      report.error(
        file,
        line,
        `ID "${id}" is the same number as "${before.id}" on line ${before.line}`,
      );
    else seen.set(parsed.key, { id, line });
  }
}

function checkScenarios(file, text, report, page = null) {
  let table;
  try {
    table = acceptanceTable(text);
  } catch (err) {
    if (!(err instanceof AcceptanceTableError)) throw err;
    report.error(file, err.line, err.message);
    return new Set();
  }
  const rows = table ? table.rows : [];
  const seen = new Map();
  for (const { name, line } of rows) {
    if (!name) {
      report.error(file, line, "a Scenario row has no name");
      continue;
    }
    if (seen.has(name))
      report.error(file, line, `Scenario "${name}" is already used on line ${seen.get(name)}`);
    else seen.set(name, line);
  }
  if (table && table.idColumn >= 0) checkScenarioIds(file, rows, page, report);
  return new Set(seen.keys());
}

const LINK_RE = /^\[[^\]]*\]\(#([^)\s]+)\)$/;
// A legacy spec split across two pages points at the other one: "見 規格 04-02".
const CROSS_PAGE_RE = /^見\s*§?規格\s*(\d{2}-\d{2})(?:\s+§.+)?$/;

function checkMapping(file, text, legacyIds, scenarioNames, specNumbers, self, report) {
  const mapping = chapterRange(text, MAPPING_CHAPTER);
  if (!legacyIds) {
    if (mapping)
      report.error(
        file,
        chapters(text).at(-1).line,
        `"## ${MAPPING_CHAPTER}" exists but there is no legacy ID list`,
      );
    return;
  }
  if (!mapping) {
    report.error(file, 1, `legacy ID list exists but chapter "## ${MAPPING_CHAPTER}" is missing`);
    return;
  }

  const known = anchors(text.slice(0, mapping[0]));
  const covered = new Map();
  for (const { cells, line } of tableRows(text, mapping[0], mapping[1]).slice(1)) {
    const [old, target = "", note = ""] = cells;
    if (!ID_RE.test(old)) {
      report.error(
        file,
        line,
        `"${old}" is not a legacy ID (FR-NNN, SC-NNN, AC-N.N, optionally "<source>:" prefixed)`,
      );
      continue;
    }
    if (!legacyIds.has(old)) report.error(file, line, `${old} is not in the legacy ID list`);
    if (covered.has(old))
      report.error(file, line, `${old} is mapped twice (line ${covered.get(old)})`);
    covered.set(old, line);

    if (target === DELETED_MARK) {
      if (!note) report.error(file, line, `${old} is marked ${DELETED_MARK} without a reason`);
      continue;
    }
    const link = target.match(LINK_RE);
    if (link) {
      const anchor = decodeURIComponent(link[1]);
      if (!known.has(anchor))
        report.error(file, line, `${old} links to #${anchor}, which is not a heading in this spec`);
      continue;
    }
    if (SCENARIO_PREFIX_RE.test(target)) {
      const name = target.replace(SCENARIO_PREFIX_RE, "");
      if (!scenarioNames.has(name))
        report.error(
          file,
          line,
          `${old} maps to Scenario "${name}", which "## ${ACCEPTANCE_CHAPTER}" does not list`,
        );
      continue;
    }
    const cross = target.match(CROSS_PAGE_RE);
    if (cross) {
      const [, number] = cross;
      if (number === self)
        report.error(
          file,
          line,
          `${old} maps to 規格 ${number}, which is this spec; point at a section instead`,
        );
      else if (!specNumbers.has(number))
        report.error(file, line, `${old} maps to 規格 ${number}, which does not exist`);
      continue;
    }
    report.error(
      file,
      line,
      `${old} maps to "${target}"; use a section link, "Scenario：<name>", "見 規格 NN-NN" or ${DELETED_MARK}`,
    );
  }
  for (const id of legacyIds) {
    if (!covered.has(id))
      report.error(file, 1, `legacy ${id} is missing from "## ${MAPPING_CHAPTER}"`);
  }
}

// Legacy IDs a legacy spec defines: a bold ID opening a list item
// ("- **FR-001**：", "1. **AC-1.1**：") or the first cell of a table row.
// The bold header may carry a version note, which the legacy specs add instead
// of deleting superseded clauses: "**AC-1.10（v4.2.0 廢止）**". Those notes nest
// parentheses ("約束（a）～（c）"), so the note is anything up to the closing "**".
const DEF_NOTE = String.raw`[^*\n]*`;
const LEGACY_DEF_RE = new RegExp(
  String.raw`^(?:\s*(?:[-*]|\d+\.) +\*\*(${ID_SOURCE})${DEF_NOTE}\*\*|\|\s*(${ID_SOURCE})\s*\|)`,
  "gm",
);

export function legacyIdsIn(text) {
  const ids = new Set();
  for (const m of text.matchAll(LEGACY_DEF_RE)) ids.add(m[1] ?? m[2]);
  return ids;
}

export function readLegacyIds(path) {
  if (!existsSync(path)) return null;
  const ids = readFileSync(path, "utf8")
    .split("\n")
    .map((l) => l.replace(/#.*/, "").trim())
    .filter(Boolean);
  return new Set(ids);
}

// Every page under docs/, both extensions. docs/development/ holds five .md
// files (spec-authoring, notecraft-writing, commit-and-release, notecraft-present,
// notecraft-visualize) that walking only ".mdx" left out of every check (#236).
// Only specParts() decides what counts as a spec page, and it keys on
// NN-<module>/NN-<page>.mdx, so a .md file still skips the frontmatter,
// chapter-order, scenario, decision-basis and legacy-mapping checks.
function listMdx(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return listMdx(p);
    return name.endsWith(".mdx") || name.endsWith(".md") ? [p] : [];
  });
}

// "02-task-management/01-task-list.mdx" -> the reference number "02-01" and
// the legacy list name "02-01-task-list"; null when the path is not a spec.
export function specParts(path) {
  const parts = path.split("/");
  if (parts.length !== 3 || parts[0] !== "specs") return null;
  const [, dir, file] = parts;
  if (!MODULE_DIR_RE.test(dir) || !SPEC_FILE_RE.test(file)) return null;
  const module = dir.slice(0, 2);
  return {
    number: `${module}-${file.slice(0, 2)}`,
    legacyName: `${module}-${file.replace(/\.mdx$/, "")}`,
  };
}

// Links of the form "](path.mdx#anchor)" and "](#anchor)": the target file must
// exist and the anchor must match one of its headings. Neither check:specs' own
// chapter checks nor the site build verify this, so a renamed heading silently
// leaves dead links behind (#129).
//
// Deliberately narrow, so that what it does check, it checks exactly:
//   - only inline "](...)" links, and only those whose target is empty
//     (same file) or ends in ".mdx"; an external URL or an asset may carry a
//     fragment that means nothing here
//   - only ".mdx" link targets, although listMdx now also walks ".md" pages.
//     Widening the target to ".md" would flag the five links docs/ makes into
//     .claude/, which exist on disk but are outside docsDir and so are not in
//     the known set; teaching this check about files outside docs/ is a
//     separate change (#236)
// Reference-style links, bare <a href>, links carrying a title, links split
// across lines, angle-bracket targets and extension-less in-site links are all
// skipped. Writing a link one of those ways therefore bypasses this check.
const ANCHOR_LINK_RE = /\]\(([^)\s#]*)#([^)\s]+)\)/g;
// The same links written without a fragment: the target still has to exist.
const PLAIN_LINK_RE = /\]\(([^)\s#]+\.mdx)\)/g;

// A fragment copied from the browser's address bar arrives percent-encoded, and
// every anchor here is Chinese, so compare against the decoded form.
function decodeAnchor(anchor) {
  try {
    return decodeURIComponent(anchor);
  } catch {
    return anchor;
  }
}

function checkAnchorLinks(files, report) {
  const known = new Set(files.map((f) => f.path));
  const anchorsOf = new Map(files.map((f) => [f.path, anchors(f.text)]));
  for (const f of files) {
    const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
    for (const m of f.text.matchAll(ANCHOR_LINK_RE)) {
      const [, target, anchor] = m;
      if (target !== "" && !target.endsWith(".mdx")) continue;
      const line = lineOf(f.text, m.index);
      const where = target === "" ? f.path : posix.normalize(posix.join(dir, target));
      if (target !== "" && !known.has(where)) {
        report.error(f.rel, line, `link target "${target}" does not exist`);
        continue;
      }
      if (!anchorsOf.get(where).has(decodeAnchor(anchor))) {
        report.error(
          f.rel,
          line,
          `link anchor "${target}#${anchor}" has no matching heading in ${where}`,
        );
      }
    }
    for (const m of f.text.matchAll(PLAIN_LINK_RE)) {
      const [, target] = m;
      const where = posix.normalize(posix.join(dir, target));
      if (!known.has(where))
        report.error(f.rel, lineOf(f.text, m.index), `link target "${target}" does not exist`);
    }
  }
}

// "### Q12." question headings. The number is how the page is cited elsewhere;
// it is append-only and never reused, so two of the same in one page make any
// tool that locates a question by its number work on the wrong one in silence
// (#131 landed a settled decision in the wrong chapter exactly this way).
const QUESTION_RE = /^#{3} +(Q\d+)\./gm;
// A page citing a question: a link to the chapter, then the numbers. Only the
// numbers written directly after the link are resolved, joined by nothing but
// the list punctuation below — a full-width comma or semicolon ends the clause,
// so a number past one belongs to a different thought and is not attributed to
// this link.
const QUESTION_CITE_RE = /\]\(([^)\s#]*)#([^)\s]+)\)((?:[ 、與和]*Q\d+)+)/g;
// The same citation written as a row of the open-questions index, where the
// number sits in its own cell *before* the link and so is invisible to the
// regex above. The row carries the page twice, which is itself worth checking.
const QUESTION_ROW_RE = /^\|\s*(\d{2}-\d{2}) +(Q\d+)\s*\|.*$/gm;
// Still uncovered: a citation written without a link at all ("見該頁 §已確認決議
// Q10"). There the page really cannot be read off the text, so resolving it
// would mean guessing which page "該頁" is.
const QUESTION_CHAPTERS = ["待釐清", "已確認決議"];

function checkQuestions(files, report) {
  const known = new Set(files.map((f) => f.path));
  // Every question number in a page, with the chapter and line it sits in. Two
  // pages' numbers are unrelated, so this is kept per page.
  const questionsOf = new Map();
  // Which of the two chapters a page has at all: a page missing one is
  // checkAnchorLinks' error, not a missing-question error here.
  const chaptersOf = new Map();
  for (const f of files) {
    const found = new Map();
    for (const chapter of QUESTION_CHAPTERS) {
      const range = chapterRange(f.text, chapter);
      if (!range) continue;
      for (const m of f.text.slice(range[0], range[1]).matchAll(QUESTION_RE)) {
        const line = lineOf(f.text, range[0] + m.index);
        if (!found.has(m[1])) found.set(m[1], []);
        found.get(m[1]).push({ chapter, line });
      }
    }
    questionsOf.set(f.path, found);
    chaptersOf.set(f.path, new Set(QUESTION_CHAPTERS.filter((c) => chapterRange(f.text, c))));
    for (const [q, at] of found) {
      if (at.length < 2) continue;
      // Every occurrence is reported: a tool reading only the first one is the
      // failure this check exists to catch, so the report must not do the same.
      const where = at.map((a) => `§${a.chapter}:${a.line}`).join(", ");
      for (const a of at) {
        report.error(
          f.rel,
          a.line,
          `question number "${q}" is used ${at.length} times in this page (${where})`,
        );
      }
    }
  }
  for (const f of files) {
    const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
    // Where a link in this file points, or null when nothing here should judge it.
    const resolve = (target, chapter) => {
      if (!QUESTION_CHAPTERS.includes(chapter)) return null;
      if (target !== "" && !target.endsWith(".mdx")) return null;
      const where = target === "" ? f.path : posix.normalize(posix.join(dir, target));
      // A target or an anchor that does not exist is checkAnchorLinks' to report.
      if (!known.has(where) || !chaptersOf.get(where).has(chapter)) return null;
      return where;
    };
    const check = (where, chapter, q, line) => {
      if (
        !questionsOf
          .get(where)
          .get(q)
          ?.some((a) => a.chapter === chapter)
      ) {
        report.error(f.rel, line, `"${q}" is not in §${chapter} of ${where}`);
      }
    };
    for (const m of f.text.matchAll(QUESTION_CITE_RE)) {
      const [, target, anchor, cited] = m;
      const chapter = decodeAnchor(anchor);
      const where = resolve(target, chapter);
      if (!where) continue;
      const line = lineOf(f.text, m.index);
      for (const q of cited.match(/Q\d+/g)) check(where, chapter, q, line);
    }
    for (const m of f.text.matchAll(QUESTION_ROW_RE)) {
      const [row, number, q] = m;
      // The row names its own page in its last cell. An earlier cell may cite
      // another page's chapter — that citation is prose, caught by the loop
      // above — so the row's own link is the last one, not the first.
      const link = [...row.matchAll(ANCHOR_LINK_RE)]
        .filter((l) => QUESTION_CHAPTERS.includes(decodeAnchor(l[2])))
        .at(-1);
      if (!link) continue;
      const chapter = decodeAnchor(link[2]);
      const where = resolve(link[1], chapter);
      if (!where) continue;
      const line = lineOf(f.text, m.index);
      if (specParts(where)?.number !== number) {
        report.error(f.rel, line, `row names 規格 ${number} but links to ${where}`);
        continue;
      }
      check(where, chapter, q, line);
    }
  }
}

// "規格 03-03 任務詳情（未撰寫）" and its variants. Each migrated page leaves
// these behind in the pages that referenced it, and nothing notices: a reader
// who sees "未撰寫" does not go looking for a page that has in fact shipped
// (#150). The spec number may sit before or after the page name and the 規格
// prefix is optional, so this looks backwards from 未撰寫 for a number rather
// than matching one fixed phrasing.
//
// 00-prd.mdx is left out on purpose: it is maintained by the prd-writing skill,
// not by spec migration, and its own stale markers are tracked in #85.
// The claim is written several ways, so match them all; a page that has shipped
// is just as badly described by 還沒撰寫 as by 未撰寫.
const UNWRITTEN_RE = /(未撰寫|還沒撰寫|尚未撰寫)/g;
// How far back to look for the number. Clamped to the containing line, so the
// window never reaches into the line above or across a blanked code fence.
const UNWRITTEN_LOOKBACK = 24;
// A spec number, rejecting the MM-DD tail of a date such as 2026-02-01.
const SPEC_NUMBER_NEAR_RE = /(?<![\d-])(\d{2}-\d{2})(?![\d-])/g;

function checkStaleUnwritten(files, specPathByNumber, report) {
  for (const f of files) {
    // 00-prd.mdx is maintained by the prd-writing skill, not by spec migration,
    // and its own stale markers are tracked in #85.
    if (f.path === PRD_PATH) continue;
    for (const m of f.text.matchAll(UNWRITTEN_RE)) {
      const at = m.index;
      const lineStart = f.text.lastIndexOf("\n", at) + 1;
      const before = f.text.slice(Math.max(at - UNWRITTEN_LOOKBACK, lineStart), at);
      const seen = new Set();
      for (const n of before.matchAll(SPEC_NUMBER_NEAR_RE)) {
        const number = n[1];
        if (seen.has(number)) continue;
        seen.add(number);
        const target = specPathByNumber.get(number);
        if (target)
          report.error(
            f.rel,
            lineOf(f.text, at),
            `spec ${number} is called ${m[1]} but ${target} exists`,
          );
      }
    }
  }
}

// --- the basis of a settled decision (#90) -----------------------------------

// Unlike the other checks this one reads the raw text: a legacy ID is almost
// always written as inline code, and stripIgnored blanks that, which would hide
// the strongest basis there is.
// 「已確認決議」 may only rest on a basis the migration document's general rule 4
// lists, plus the writing method the maintainer added on 2026-11-09 (#203); that
// document's own table is updated by the same issue. This does not judge whether the stated basis holds —
// that still needs a reader — it only fails a decision that names none at all,
// which is how the same rule was broken three times in a row (#67, #68, #69).
const SETTLED_CHAPTER = "已確認決議";
const DECISION_RE = /^#{3} +(Q\d+)\./gm;

const SOURCE_WORD = /來源|舊規格/;
const SOURCE_ARTEFACT =
  /Clarification|釐清紀錄|拍板|明寫|明訂|定成|定義|條文|規格常數|行為規則|使用者故事|舊編號|逐字/;
const LEGACY_ID = /(?:FR|SC|AC)-\d/;
const METHOD_DOC = /spec-writing|搬移設計文件/;
// 鐵律 covers technical vocabulary and 非目標 covers technical design, so
// neither reaches a decision about layout or button order. The rule that does
// is the skill's 「畫面長相以 prototype 為準」, so citing it has to count too
// (#203): otherwise the check pushes a writer toward a rule that does not
// actually govern the decision.
const METHOD_RULE = /鐵律|非目標|黑名單|以 prototype 為準/;
const DATE = String.raw`\d{4}-\d{2}-\d{2}`;

// Naming a basis only to say it is absent is not a citation. 「舊規格沒有定義這
// 一條，由我自己判斷」 mentions the source and what it would have defined, and
// without this the co-occurrence below would read it as a source citation.
const DENIAL =
  /(?:PRD|術語表|來源|舊規格|舊來源)[^。\n]{0,12}(?:沒有|沒寫|沒說|未寫|未定義|不存在|從來沒|並未)/g;
const withoutDenials = (text) => text.replace(DENIAL, (s) => " ".repeat(s.length));

const BASES = [
  // PRD or the glossary, both already settled elsewhere.
  (t) => /PRD/.test(t) || /術語表/.test(t),
  // A cross-page decision of the migration document itself: D1 to D10.
  (t) => /(?<![A-Za-z0-9])D(?:10|[1-9])(?![0-9])/.test(t),
  // This page's own source: a legacy ID, or the source plus what it settled.
  (t) => LEGACY_ID.test(t) || (SOURCE_WORD.test(t) && SOURCE_ARTEFACT.test(t)),
  // The maintainer, with the date the ruling was given.
  (t) => new RegExp(`維護者[^。\\n]{0,30}${DATE}|${DATE}[^。\\n]{0,20}維護者`).test(t),
  // The writing method, which settles what belongs in a spec at all rather than
  // how the product behaves (maintainer ruling 2026-11-09, #203). Both halves
  // are required, like the source basis above: name the document that carries
  // the rule, and name the kind of rule. A bare 「非目標」 in a question title
  // with 「我自己判斷」 for a reason is exactly what this check exists to fail.
  (t) => METHOD_DOC.test(t) && METHOD_RULE.test(t),
  // An admitted gap, which must name the issue that tracks it. This keeps a
  // missing basis visible instead of letting it read as settled.
  (t) => /依據待補[^。\n]{0,20}#\d+/.test(t),
];

function checkDecisionBases(file, text, report) {
  const range = chapterRange(text, SETTLED_CHAPTER);
  if (!range) return;
  const chapter = text.slice(range[0], range[1]);
  const found = [...chapter.matchAll(DECISION_RE)];
  for (const [i, m] of found.entries()) {
    const end = i + 1 < found.length ? found[i + 1].index : chapter.length;
    const block = chapter.slice(m.index, end);
    if (BASES.some((has) => has(withoutDenials(block)))) continue;
    report.error(
      file,
      lineOf(text, range[0] + m.index),
      `decision "${m[1]}" states no basis; cite the PRD or the glossary, a D rule of the migration document, this page's source, a dated maintainer ruling, or the writing method (name spec-writing or the migration document, and the 鐵律 or 非目標 you cite)`,
    );
  }
}

// A document in docs/ cites another document two ways: by section name
// ("`AGENTS.md` §Hard Rules") and by quoting a name or a sentence out of it
// ("`AGENTS.md` 的「No hardcoded task logic」"). Neither was checked, and all
// three drifts found on 2026-11-16 were of exactly this shape: 06-01 cited
// 「ADR-024『零前置條件啟動』」 (that ADR is about the two database tiers) and
// 05-02 cited spec-migration's 「大頁分階段」 (a section that never existed).
// Both read as evidence and neither was.

// Where a cited name is resolved. openspec/ is deliberately absent: its
// template file names (api-contract.md, design.md, tasks.md) collide with the
// reference projects' rule files that the 附錄：來源對照 tables cite, so every
// such row would resolve to the wrong file — and `openspec update` rewrites
// those templates anyway.
const CITED_ROOTS = [
  "docs",
  "scripts",
  "design/prototype",
  ".github",
  ".claude/skills",
  ".agents/skills",
];
const CITED_EXT = /\.(mdx|md|mjs|cjs|js|ts|tsx|json|css|html|svg|sh|ya?ml)$/;

// The document: a file name in inline code, or a link to a page. stripIgnored
// blanks inline code, so this one check reads the raw page.
const CITED_DOC = String.raw`(?:\`([^\`\n]*\.[A-Za-z][A-Za-z0-9]*)\`|\]\(([^)\s#]+\.(?:mdx|md))(?:#[^)\s]*)?\))`;
// "§節名". The run stops at punctuation and crosses a space only when an ASCII
// word follows, so "§Hard Rules" survives whole while "§審核設定那條規則" does
// not swallow the Chinese prose that is not part of the heading.
const CITED_SECTION = String.raw`(?:[ \t]*§[ \t]*((?:[^\s\`「」『』，。、；：（）()|]|[ \t](?=[A-Za-z])){1,40}))?`;
// The quoted name, with or without the 的 that usually introduces it.
const CITED_QUOTE = String.raw`(?:(?:[ \t]*的)?[ \t]*(?:「([^」\n]{1,80})」|『([^』\n]{1,80})』))?`;
const CITED_RE = new RegExp(CITED_DOC + CITED_SECTION + CITED_QUOTE, "g");

const CHANGELOG_CHAPTER = "變更紀錄";
// Bold, inline code, the full-width bar and all whitespace are formatting, not
// wording; an ellipsis marks text the citation left out, so each side of it is
// matched on its own.
const citeNorm = (s) =>
  s.replace(/\*\*/g, "").replace(/`/g, "").replace(/｜/g, "|").replace(/\s+/g, "");
const citeParts = (s) =>
  s
    .split(/…+|\.{3,}/)
    .map(citeNorm)
    .filter((part) => part.length > 1);

// Fenced code and MDX comments, blanked so line numbers stay put. Inline code
// is kept: the file name being cited is written in it.
function withoutBlocks(text) {
  const blank = (s) => s.replace(/[^\n]/g, "");
  return text
    .replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, blank)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank);
}

export function citedFiles(root) {
  const paths = [];
  const walk = (rel) => {
    const abs = join(root, ...rel.split("/"));
    if (!existsSync(abs)) return;
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (e.name === "node_modules") continue;
      const next = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(next);
      else if (CITED_EXT.test(e.name)) paths.push(next);
    }
  };
  for (const r of CITED_ROOTS) walk(r);
  // Root-level rule documents: AGENTS.md, CLAUDE.md, README.md.
  for (const e of readdirSync(root, { withFileTypes: true })) {
    if (e.isFile() && CITED_EXT.test(e.name)) paths.push(e.name);
  }
  const cache = new Map();
  return {
    resolve: (doc) => paths.filter((p) => p === doc || p.endsWith(`/${doc}`)),
    // Blanked the same way the citing page is: a heading or a sentence that
    // only exists inside a fenced example is not something to cite.
    read: (p) => {
      if (!cache.has(p))
        cache.set(p, withoutBlocks(readFileSync(join(root, ...p.split("/")), "utf8")));
      return cache.get(p);
    },
  };
}

// Every heading with its depth and position, in document order, so a cited
// section can be turned into the slice of the page that belongs to it.
function citedHeadings(text) {
  return [1, 2, 3, 4, 5, 6]
    .flatMap((d) => headings(text, d).map((h) => ({ ...h, depth: d, name: citeNorm(h.title) })))
    .sort((a, b) => a.index - b.index);
}

// Either direction counts: a citation may name the heading only as far as it
// is unique ("§本文件作者自行決定的事" for a heading that goes on
// "（維護者可推翻）"), and prose is often glued straight onto the name
// ("§審核設定那條").
const headingMatches = (h, wanted) => h.name.includes(wanted) || wanted.startsWith(h.name);

// The text under a heading, down to the next heading of the same or a higher
// level. A quotation that names a section has to be in that section, which is
// the whole point of naming it: 06-01 cited an ADR section whose page did
// carry the words somewhere else.
function sectionSlice(text, wanted) {
  const hs = citedHeadings(text);
  const i = hs.findIndex((h) => headingMatches(h, wanted));
  if (i < 0) return null;
  const end = hs.slice(i + 1).find((h) => h.depth <= hs[i].depth);
  return text.slice(hs[i].index, end ? end.index : text.length);
}

function checkCitedNames(files, docsRel, repoRoot, repo, report) {
  for (const f of files) {
    const raw = withoutBlocks(f.raw);
    const changelog = chapterRange(raw, CHANGELOG_CHAPTER);
    const here = docsRel === "" ? f.path : `${docsRel}/${f.path}`;
    for (const m of raw.matchAll(CITED_RE)) {
      const [, inCode, inLink, section, outer, inner] = m;
      const quote = outer ?? inner;
      if (section === undefined && quote === undefined) continue;
      // The changelog is where a page records the wording it used to carry, so
      // a citation quoted there is history and not a claim about today.
      if (changelog && m.index >= changelog[0] && m.index < changelog[1]) continue;
      const doc = inCode ?? inLink;
      const targets = inLink
        ? [posix.normalize(posix.join(posix.dirname(here), inLink))].filter((p) =>
            existsSync(join(repoRoot, ...p.split("/"))),
          )
        : repo.resolve(doc);
      // A rule file of one of the reference projects: nothing here to read it
      // against, so nothing to assert.
      if (targets.length === 0) continue;
      const line = lineOf(raw, m.index);
      const where = targets.join('", "');
      const wanted = section === undefined ? null : citeNorm(section);
      // What the quotation is held against: the named section where there is
      // one, the whole page otherwise. A section that matches nothing is
      // reported on its own and leaves the quotation on the whole page, so one
      // mistake is not reported twice.
      let scopes = targets.map((p) => repo.read(p));
      if (wanted !== null) {
        const found = targets.map((p) => sectionSlice(repo.read(p), wanted)).filter(Boolean);
        if (found.length === 0) {
          report.error(
            f.rel,
            line,
            `cited section "${section}" has no matching heading in "${where}"`,
          );
        } else {
          scopes = found;
        }
      }
      if (quote !== undefined) {
        const inScope = scopes.map(citeNorm);
        for (const part of citeParts(quote)) {
          if (!inScope.some((text) => text.includes(part))) {
            const place = wanted === null ? `"${where}"` : `"${where}" §${section}`;
            report.error(f.rel, line, `quoted "${part}" does not appear in ${place}`);
          }
        }
      }
    }
  }
}

// --- issued Scenario IDs are append-only (#820) -------------------------------

// Raised when --base does not name a commit: a broken tool or CI setup, which
// must never pass as "no base, nothing to compare".
export class BaseRefError extends Error {}

export const APPEND_ONLY_UNCHECKED = "check-specs: append-only rules not checked (no --base)";

const ANY_SCENARIO_ID_RE = /(?<![\w-])(\d{2}-\d{2})-S(\d{2,})(?![\w])/g;

function gitIn(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

/** Throw BaseRefError unless `ref` resolves to a commit in the repository at `cwd`. */
export function verifyBaseRef(ref, cwd) {
  try {
    gitIn(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  } catch {
    throw new BaseRefError(`base ref ${ref} is not a commit`);
  }
}

/**
 * The text of `path` (relative to `cwd`) at commit `ref`, or null when the file
 * does not exist there. `ref` must already have passed verifyBaseRef().
 */
export function readBaseText(ref, path, cwd) {
  try {
    gitIn(cwd, ["cat-file", "-e", `${ref}:./${path}`]);
  } catch {
    return null;
  }
  return gitIn(cwd, ["show", `${ref}:./${path}`]);
}

// This page's Scenario IDs that a piece of text mentions, keyed by value.
function idsMentioned(text, page) {
  const out = new Map();
  for (const m of text.matchAll(ANY_SCENARIO_ID_RE)) {
    const parsed = parseScenarioId(`${m[1]}-S${m[2]}`);
    if (parsed && parsed.page === page) out.set(parsed.key, parsed);
  }
  return out;
}

function rowsOf(text) {
  try {
    return acceptanceTable(stripIgnored(text));
  } catch (err) {
    if (err instanceof AcceptanceTableError) return null;
    throw err;
  }
}

// A removal written the one way the writing guide allows: 刪除 `NN-NN-Snn`.
// Any other wording ("移除 01-01-S12") is not a removal record.
export const REMOVAL_RE = /刪除\s*`?(\d{2}-\d{2}-S\d{2,})`?/g;

// The changelog table rows of `text`, keyed by their trimmed cells joined
// with "|", so realigning a row's padding does not make it a different row.
function changelogKeys(text) {
  const range = chapterRange(text, CHANGELOG_CHAPTER);
  if (!range) return [];
  return tableRows(text, range[0], range[1]).map((r) => ({ ...r, key: r.cells.join("|") }));
}

// The changelog table rows this change adds: the rows of `raw` minus the rows
// of `baseRaw`, as a multiset. Only these rows can record this change, since
// the base changelog may already mention the same number for another reason.
function addedChangelogRows(raw, baseRaw) {
  const left = new Map();
  for (const { key } of changelogKeys(baseRaw)) left.set(key, (left.get(key) ?? 0) + 1);
  return changelogKeys(raw).filter(({ key }) => {
    const n = left.get(key) ?? 0;
    if (n === 0) return true;
    left.set(key, n - 1);
    return false;
  });
}

// This page's IDs that `rows` record as removed with REMOVAL_RE, keyed by
// value, each with the ID as written.
function removalsIn(rows, page) {
  const out = new Map();
  for (const { key: text } of rows)
    for (const m of text.matchAll(REMOVAL_RE)) {
      const parsed = parseScenarioId(m[1]);
      if (parsed && parsed.page === page && !out.has(parsed.key))
        out.set(parsed.key, { ...parsed, id: m[1] });
    }
  return out;
}

/**
 * Rules A0-A5 for one spec page. `raw` is the current text, `baseRaw` the text
 * at the base (null for a page the base does not have). A0 applies to every
 * page; A1 and A3 to a page whose current table has an ID column; A2, A4 and
 * A5 only when the base table has an ID column too, and they read only the
 * changelog rows this change adds.
 */
export function checkAppendOnly(file, raw, baseRaw, page, report) {
  const current = rowsOf(raw);
  const hasIds = current !== null && current.idColumn >= 0;
  if (baseRaw === null) {
    if (!hasIds)
      report.error(file, current?.headerLine ?? 1, "a new spec page starts with the ID column");
    return;
  }
  if (!hasIds) return;
  const base = rowsOf(baseRaw);
  const baseHasIds = base !== null && base.idColumn >= 0;
  const baseRows = baseHasIds ? base.rows : [];
  const range = chapterRange(raw, CHANGELOG_CHAPTER);
  const added = baseHasIds ? addedChangelogRows(raw, baseRaw) : [];
  const removals = removalsIn(added, page);
  const named = idsMentioned(added.map((r) => r.key).join("\n"), page);

  const parsedRows = (rows) =>
    rows.flatMap((r) => {
      const parsed = r.id ? parseScenarioId(r.id) : null;
      return parsed && parsed.page === page ? [{ ...r, ...parsed }] : [];
    });
  const now = parsedRows(current.rows);
  const then = parsedRows(baseRows);
  const nowKeys = new Set(now.map((r) => r.key));
  const thenKeys = new Set(then.map((r) => r.key));

  // A1: the high-water mark is the larger of the base table's highest number
  // and the highest of this page's IDs the base changelog mentions. The base
  // changelog, not the current one: this change may log the very ID it adds.
  const baseRange = chapterRange(baseRaw, CHANGELOG_CHAPTER);
  const baseRecorded = idsMentioned(
    baseRange ? baseRaw.slice(baseRange[0], baseRange[1]) : "",
    page,
  );
  let high = null;
  for (const r of [...then, ...baseRecorded.values()])
    if (high === null || r.number > high.number) high = r;
  for (const r of now) {
    if (thenKeys.has(r.key)) continue;
    if (high !== null && r.number <= high.number)
      report.error(
        file,
        r.line,
        `ID "${r.id}" is new but not above ${high.page}-S${String(high.number).padStart(2, "0")}, the highest number this page has issued`,
      );
  }
  // A2: an ID that disappeared is recorded as 刪除 `ID` in a new changelog row.
  for (const r of then) {
    if (!nowKeys.has(r.key) && !removals.has(r.key))
      report.error(
        file,
        range ? lineOf(raw, range[0]) : 1,
        `ID "${r.id}" was removed; record it as 刪除 \`${r.id}\` in a new row of ## ${CHANGELOG_CHAPTER}`,
      );
  }
  if (baseHasIds) {
    // A4: a Scenario renamed under the same ID names that ID in a new row.
    const thenByKey = new Map(then.map((r) => [r.key, r]));
    for (const r of now) {
      const before = thenByKey.get(r.key);
      if (before && before.name !== r.name && !named.has(r.key))
        report.error(
          file,
          r.line,
          `Scenario ${r.id} was renamed from "${before.name}" to "${r.name}"; record ${r.id} in a new row of ## ${CHANGELOG_CHAPTER}`,
        );
    }
    // A5: an ID a new row records as removed is not still in the table.
    for (const r of now) {
      const removed = removals.get(r.key);
      if (removed)
        report.error(
          file,
          r.line,
          `ID ${removed.id} is recorded as removed in ## ${CHANGELOG_CHAPTER} but is still in the table; issue a new number instead`,
        );
    }
  }
  // A3: a Scenario kept under the same name keeps its ID.
  const thenByName = new Map(then.map((r) => [r.name, r]));
  for (const r of now) {
    const before = thenByName.get(r.name);
    if (before && before.key !== r.key)
      report.error(
        file,
        r.line,
        `Scenario "${r.name}" moved from ${before.id} to ${r.id}; an issued ID never changes`,
      );
  }
}

/**
 * Check every page under `docsDir`; return the ERROR lines.
 *
 * options.base: a git ref to compare spec pages against for the append-only
 * rules; throws BaseRefError when it is not a commit. options.notes: an array
 * that receives informational lines, such as APPEND_ONLY_UNCHECKED.
 */
export function checkDocs(docsDir, repoRoot = dirname(resolve(docsDir)), options = {}) {
  const errors = [];
  const report = { error: (file, line, msg) => errors.push(`${file}:${line}: ${msg}`) };

  const { base = null, notes = [] } = options;
  const docsAbs = resolve(docsDir);
  if (base !== null) verifyBaseRef(base, docsAbs);
  let anyIdColumn = false;

  const files = listMdx(docsDir).map((p) => {
    const raw = readFileSync(p, "utf8");
    const path = relative(docsDir, p).split(sep).join("/");
    return { path, rel: relative(process.cwd(), p), raw, text: stripIgnored(raw) };
  });

  const specNumbers = new Set(files.map((f) => specParts(f.path)?.number).filter(Boolean));
  const specPathByNumber = new Map(
    files.flatMap((f) => {
      const n = specParts(f.path)?.number;
      return n ? [[n, f.path]] : [];
    }),
  );

  for (const f of files) {
    if (f.path === PRD_PATH) {
      checkFrontmatter(f.rel, f.raw, report);
      checkChapterOrder(f.rel, f.text, PRD_CHAPTERS, null, report);
    } else if (f.path === GLOSSARY_PATH) {
      checkFrontmatter(f.rel, f.raw, report);
    } else {
      const spec = specParts(f.path);
      if (!spec) continue;
      checkFrontmatter(f.rel, f.raw, report);
      checkChapterOrder(f.rel, f.text, SPEC_CHAPTERS, MAPPING_CHAPTER, report);
      const names = checkScenarios(f.rel, f.text, report, spec.number);
      if (rowsOf(f.raw)?.idColumn >= 0) anyIdColumn = true;
      if (base !== null)
        checkAppendOnly(f.rel, f.raw, readBaseText(base, f.path, docsAbs), spec.number, report);
      checkDecisionBases(f.rel, f.raw, report);
      const legacy = readLegacyIds(join(docsDir, "specs", "legacy", `${spec.legacyName}.ids`));
      checkMapping(f.rel, f.text, legacy, names, specNumbers, spec.number, report);
    }
  }
  checkAnchorLinks(files, report);
  checkCitedNames(
    files,
    relative(repoRoot, resolve(docsDir)).split(sep).join("/"),
    repoRoot,
    citedFiles(repoRoot),
    report,
  );
  checkStaleUnwritten(files, specPathByNumber, report);
  checkQuestions(files, report);
  checkTerms(files, relative(process.cwd(), join(docsDir, GLOSSARY_PATH)), report);
  if (base === null && anyIdColumn) notes.push(APPEND_ONLY_UNCHECKED);
  return errors;
}

/**
 * Parse the check form's arguments: at most one docs directory and an optional
 * `--base <ref>`. A lone "--" is skipped, since a package manager may forward
 * one; anything else unexpected throws.
 */
export function parseCheckArgs(argv) {
  let dir = null;
  let base = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "--base") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("-")) throw new Error("--base needs a git ref");
      base = value;
      i += 1;
    } else if (arg.startsWith("-")) {
      throw new Error(`unknown option ${arg}`);
    } else if (dir === null) {
      dir = arg;
    } else {
      throw new Error(`unexpected argument ${arg}`);
    }
  }
  return { dir: dir ?? "docs", base };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === "--extract-legacy") {
  const text = stripIgnored(readFileSync(process.argv[3], "utf8"));
  for (const id of legacyIdsIn(text)) console.log(id);
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let args;
  try {
    args = parseCheckArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`check-specs: ${err.message}`);
    console.error("usage: node scripts/check-specs.mjs [docs-dir] [--base <git-ref>]");
    process.exit(2);
  }
  const notes = [];
  let errors;
  try {
    errors = checkDocs(args.dir, undefined, { base: args.base, notes });
  } catch (err) {
    if (!(err instanceof BaseRefError)) throw err;
    console.error(`check-specs: ${err.message}`);
    process.exit(2);
  }
  for (const e of errors) console.error(`ERROR ${e}`);
  for (const n of notes) console.log(n);
  if (errors.length > 0) process.exit(1);
  console.log(`check-specs: ${args.dir} OK`);
}
