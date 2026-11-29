#!/usr/bin/env node
// Mechanical checks for the business-process flow components under
// .notecraft/components/*-flow.tsx and the spec chapters they belong to.
// See https://github.com/label-suite/label-suite/issues/163 for why each
// assertion exists. Run: node scripts/check-flows.mjs

import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AcceptanceTableError,
  scenarios as acceptanceScenarios,
  stripIgnored,
} from "./check-specs.mjs";

// The two banner comments that bracket the part a component must copy
// verbatim. Matching on the banners, never on a line number, because the
// skeleton grows -- and never on the bare 【流程】 string, which also appears
// in the file's own header comment nine lines in.
export const SKELETON_BANNER = /^\/\* =+ 【骨架】不可修改 =+ \*\/$/;
export const FLOWS_BANNER = /^\/\* =+ 【流程】/;

// The body between the banners: everything a component copies unchanged.
export function skeletonBody(src) {
  const lines = src.split("\n");
  const from = lines.findIndex((l) => SKELETON_BANNER.test(l));
  const to = lines.findIndex((l) => FLOWS_BANNER.test(l));
  if (from < 0 || to < 0 || to <= from) return null;
  return lines.slice(from, to).join("\n") + "\n";
}

const HERE = dirname(fileURLToPath(import.meta.url));
export const SKELETON = join(
  HERE,
  "..",
  ".claude",
  "skills",
  "spec-writing",
  "references",
  "flow-skeleton.tsx",
);

// Constants the geometry needs. Read from the skeleton every run so that a
// skeleton edit moves the checker with it instead of silently disagreeing.
const CONSTS = [
  "LANE_LABEL_W",
  "GRID_LEFT",
  "COL_W",
  "LANE_H",
  "NODE_W",
  "NODE_H",
  "DIAMOND",
  "START_R",
];

// A constant may be written as an expression over the ones before it, e.g.
// `const GRID_LEFT = LANE_LABEL_W + 28;`. Resolve those instead of demanding a
// literal, but only over names already read and only with arithmetic.
function resolve(expr, known, name) {
  const substituted = expr.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (word) => {
    if (!(word in known))
      throw new Error(
        `${name} in flow-skeleton.tsx refers to ${word}, which is not a geometry constant`,
      );
    return String(known[word]);
  });
  if (!/^[\d+\-*/(). ]+$/.test(substituted)) {
    throw new Error(`${name} in flow-skeleton.tsx is not plain arithmetic: ${expr}`);
  }
  const value = Function(`"use strict"; return (${substituted});`)();
  if (!Number.isFinite(value))
    throw new Error(`${name} in flow-skeleton.tsx did not evaluate to a number`);
  return value;
}

export function geometryFrom(src) {
  const n = {};
  const missing = [];
  for (const name of CONSTS) {
    const m = src.match(new RegExp(`const ${name}\\s*=\\s*([^;]+);`));
    if (m) n[name] = resolve(m[1].trim(), n, name);
    else missing.push(name);
  }
  if (missing.length > 0) {
    throw new Error(
      `flow-skeleton.tsx no longer declares ${missing.join(", ")}; the geometry cannot be derived`,
    );
  }
  const colX = (c) => n.GRID_LEFT + c * n.COL_W + n.COL_W / 2;
  const laneY = (l) => l * n.LANE_H + n.LANE_H / 2;
  return {
    ...n,
    colX,
    laneY,
    laneTop: (l) => l * n.LANE_H,
    laneBottom: (l) => (l + 1) * n.LANE_H,
    // Ported from the skeleton; kept honest by PINNED_GEOMETRY_FINGERPRINT.
    half: (kind) =>
      kind === "start"
        ? [n.START_R, n.START_R]
        : kind === "decision"
          ? [n.DIAMOND, n.DIAMOND]
          : [n.NODE_W / 2, n.NODE_H / 2],
    center: (node) => [
      node.kind === "start" ? n.LANE_LABEL_W + 14 : colX(node.col),
      laneY(node.lane),
    ],
  };
}

// Everything the checker re-implements lives in the skeleton's 幾何 section,
// so hash that whole section rather than naming functions one by one -- naming
// them is how isHorizontal was missed once already. The constants sit just
// above it, so start from the first of them.
const GEOMETRY_FROM = /^const LANE_LABEL_W /m;
const GEOMETRY_TO = /^\/\* -+ 圖形/m;

export function geometrySection(src) {
  const from = src.search(GEOMETRY_FROM);
  const to = src.search(GEOMETRY_TO);
  if (from < 0 || to < 0 || to <= from) {
    throw new Error(
      "flow-skeleton.tsx no longer has a 幾何 section between the constants and 圖形",
    );
  }
  return src.slice(from, to);
}

export function geometryFingerprint(src) {
  return createHash("sha256").update(geometrySection(src)).digest("hex");
}

// sha256 over the ten geometry declarations above plus the eight constants.
// If this fails, re-derive the ported geometry by hand before updating it.
export const PINNED_GEOMETRY_FINGERPRINT =
  "d55addf06ec7785febb8500c0300898740f1e38e5383cc6d565b5ceaf8f6d52f";

export const COMPONENTS_DIR = join(HERE, "..", ".notecraft", "components");

export const FLOWS_DECL = "const FLOWS: Flow[] = [";

export function flowComponents(dir = COMPONENTS_DIR) {
  return readdirSync(dir)
    .filter((f) => f.endsWith("-flow.tsx"))
    .sort()
    .map((f) => join(dir, f));
}

// Only components copied from flow-skeleton.tsx are in scope. The PRD's own
// lifecycle diagram is hand-written with its own geometry, so none of these
// assertions apply to it; it is skipped rather than reported.
export function skeletonDerived(files = flowComponents()) {
  return files.filter((f) => {
    const src = readFileSync(f, "utf8");
    return (
      FLOWS_BANNER.test(src.split("\n").find((l) => FLOWS_BANNER.test(l)) ?? "") &&
      src.includes(FLOWS_DECL)
    );
  });
}

// The components are generated files whose shape the skeleton fixes, so a small
// parser is enough. It is pinned by tests against every component in the repo.
const strList = (s) =>
  [...s.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\"/g, '"'));

function objects(src) {
  // split a `[ { ... }, { ... } ]` body into its top-level `{ ... }` chunks
  const out = [];
  let depth = 0;
  let start = -1;
  let str = null;
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (str) {
      if (c === "\\") i += 1;
      else if (c === str) str = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      str = c;
      continue;
    }
    if (c === "{") {
      if (depth === 0) start = i;
      depth += 1;
      continue;
    }
    if (c === "}") {
      depth -= 1;
      if (depth === 0) out.push(src.slice(start, i + 1));
    }
  }
  return out;
}

function balanced(src, from) {
  // the `[ ... ]` that starts at or after `from`, with its brackets balanced
  const open = src.indexOf("[", from);
  if (open < 0) return null;
  let depth = 0;
  let str = null;
  for (let i = open; i < src.length; i += 1) {
    const c = src[i];
    if (str) {
      if (c === "\\") i += 1;
      else if (c === str) str = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      str = c;
      continue;
    }
    if (c === "[") depth += 1;
    else if (c === "]") {
      depth -= 1;
      if (depth === 0) return { body: src.slice(open + 1, i), end: i };
    }
  }
  return null;
}

const field = (src, name) =>
  src.match(new RegExp(`\\b${name}:\\s*"((?:[^"\\\\]|\\\\.)*)"`))?.[1]?.replace(/\\"/g, '"');
const flag = (src, name) => new RegExp(`\\b${name}:\\s*true`).test(src);

function viaOf(src, geo) {
  const m = src.match(/\bvia:\s*lane(Top|Bottom)\((\d+)\)\s*([+-])\s*(\d+(?:\.\d+)?)/);
  if (m) {
    const base = m[1] === "Top" ? geo.laneTop(Number(m[2])) : geo.laneBottom(Number(m[2]));
    return base + Number(m[4]) * (m[3] === "+" ? 1 : -1);
  }
  const plain = src.match(/\bvia:\s*(-?\d+(?:\.\d+)?)\s*[,}]/);
  return plain ? Number(plain[1]) : undefined;
}

export function parseFlows(tsx, geo = geometryFrom(readFileSync(SKELETON, "utf8"))) {
  // eslint-disable-next-line no-use-before-define -- flows is built below
  const at = tsx.indexOf(FLOWS_DECL);
  if (at < 0) throw new Error(`component has no \`${FLOWS_DECL}\``);
  // start after the `=`, or the `[` inside `Flow[]` would close immediately
  const list = balanced(tsx, tsx.indexOf("=", at));
  if (!list) throw new Error("the FLOWS array is not balanced");
  const flows = objects(list.body).map((chunk) => {
    const sub = (name) => balanced(chunk, chunk.indexOf(`${name}:`))?.body ?? "";
    const nodes = objects(sub("nodes")).map((n) => ({
      id: field(n, "id"),
      lane: Number(n.match(/\blane:\s*(\d+)/)?.[1]),
      col: Number(n.match(/\bcol:\s*(\d+)/)?.[1]),
      kind: field(n, "kind"),
      end: flag(n, "end"),
      exception: flag(n, "exception"),
      label: strList(balanced(n, n.indexOf("label:"))?.body ?? ""),
    }));
    const edges = objects(sub("edges")).map((e) => ({
      id: field(e, "id"),
      from: field(e, "from"),
      to: field(e, "to"),
      label: field(e, "label"),
      exception: flag(e, "exception"),
      exit: field(e, "exit"),
      enter: field(e, "enter"),
      via: viaOf(e, geo),
    }));
    const steps = objects(sub("steps")).map((s) => ({
      title: field(s, "title"),
      body: field(s, "body"),
      ref: field(s, "ref"),
      scenarios: strList(balanced(s, s.indexOf("scenarios:"))?.body ?? ""),
      highlight: strList(balanced(s, s.indexOf("highlight:"))?.body ?? ""),
    }));
    return {
      id: field(chunk, "id"),
      label: field(chunk, "label"),
      trigger: field(chunk, "trigger"),
      result: field(chunk, "result"),
      lanes: strList(balanced(chunk, chunk.indexOf("lanes:"))?.body ?? ""),
      nodes,
      edges,
      steps,
    };
  });
  // A field this parser cannot read becomes NaN or undefined, and NaN makes
  // every geometry comparison false -- the node would simply stop being
  // checked, with nothing said. Refuse instead.
  for (const f of flows) {
    const where = `flow ${f.id ?? "(unnamed)"}`;
    if (!f.id || !f.label) throw new Error(`${where}: id or label did not parse`);
    if (f.lanes.length === 0) throw new Error(`${where}: lanes did not parse`);
    for (const n of f.nodes) {
      if (!n.id || !n.kind) throw new Error(`${where}: a node is missing id or kind`);
      if (!Number.isFinite(n.lane) || !Number.isFinite(n.col)) {
        throw new Error(`${where}/${n.id}: lane or col did not parse as a number`);
      }
    }
    for (const e of f.edges) {
      if (!e.id || !e.from || !e.to) throw new Error(`${where}: an edge is missing id, from or to`);
      if (!f.nodes.some((n) => n.id === e.from))
        throw new Error(`${where}/${e.id}: from="${e.from}" is not a node`);
      if (!f.nodes.some((n) => n.id === e.to))
        throw new Error(`${where}/${e.id}: to="${e.to}" is not a node`);
    }
    for (const st of f.steps)
      if (!st.ref) throw new Error(`${where}: a walkthrough step has no ref`);
  }
  // Every `via:` written in the source must have been understood. flow.md
  // allows colX(...) too, which the via reader does not handle yet; this
  // turns that gap into a failure instead of a silently dropped route.
  // count only inside the FLOWS array: the copied skeleton body carries a
  // `via: number | undefined` in routePath's own signature
  const written = [...list.body.matchAll(/\bvia:/g)].length;
  const parsed = flows.flatMap((f) => f.edges).filter((e) => e.via !== undefined).length;
  if (written !== parsed) {
    throw new Error(
      `${written} \`via:\` written but ${parsed} understood; check-flows cannot read one of them`,
    );
  }
  return flows;
}

// ---------------------------------------------------------------- geometry ---

const HORIZ = (side) => side === "left" || side === "right";

export function anchorOf(node, side, geo) {
  const [cx, cy] = geo.center(node);
  const [hw, hh] = geo.half(node.kind);
  if (side === "left") return [cx - hw, cy];
  if (side === "right") return [cx + hw, cy];
  if (side === "top") return [cx, cy - hh];
  return [cx, cy + hh];
}

export function defaultSides(from, to) {
  if (from.kind !== "start" && from.col === to.col) {
    return to.lane > from.lane ? ["bottom", "top"] : ["top", "bottom"];
  }
  if (from.lane === to.lane) {
    return to.col > from.col || from.kind === "start" ? ["right", "left"] : ["bottom", "bottom"];
  }
  return ["right", to.lane > from.lane ? "top" : "bottom"];
}

export function segmentsOf(edge, nodes, geo) {
  const from = nodes.find((n) => n.id === edge.from);
  const to = nodes.find((n) => n.id === edge.to);
  const [d0, d1] = defaultSides(from, to);
  const s0 = edge.exit ?? d0;
  const s1 = edge.enter ?? d1;
  const p0 = anchorOf(from, s0, geo);
  const p1 = anchorOf(to, s1, geo);
  let pts;
  if (HORIZ(s0) && HORIZ(s1)) {
    const mx = edge.via ?? (p0[0] + p1[0]) / 2;
    pts = [p0, [mx, p0[1]], [mx, p1[1]], p1];
  } else if (!HORIZ(s0) && !HORIZ(s1)) {
    const my = edge.via ?? (p0[1] + p1[1]) / 2;
    pts = [p0, [p0[0], my], [p1[0], my], p1];
  } else if (HORIZ(s0)) {
    pts = [p0, [p1[0], p0[1]], p1];
  } else {
    pts = [p0, [p0[0], p1[1]], p1];
  }
  const segs = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [a, b] = [pts[i], pts[i + 1]];
    if (a[0] === b[0] && a[1] === b[1]) continue;
    // a straight run comes out of routePath as two collinear halves; join them
    const last = segs.at(-1);
    const collinear =
      last &&
      ((last[0][0] === last[1][0] && a[0] === b[0] && last[1][0] === a[0]) ||
        (last[0][1] === last[1][1] && a[1] === b[1] && last[1][1] === a[1]));
    if (collinear) last[1] = b;
    else segs.push([a, b]);
  }
  return { segs, s0, s1, p0, p1 };
}

export function labelBox(p0, s0, text, geo) {
  // fontSize 11.5 in the skeleton; one CJK glyph is about one em wide.
  const w = text.length * 11.5;
  const [x, y] =
    s0 === "left"
      ? [p0[0] - 6, p0[1] - 6]
      : s0 === "bottom"
        ? [p0[0] + 10, p0[1] + 4]
        : [p0[0] + 6, p0[1] - 6];
  const x0 = s0 === "left" ? x - w : x;
  return [x0, y - 9, x0 + w, y + 2.5];
}

const overlap = (a0, a1, b0, b1) =>
  Math.min(Math.max(a0, a1), Math.max(b0, b1)) - Math.max(Math.min(a0, a1), Math.min(b0, b1));

function boxOf(node, geo) {
  const [cx, cy] = geo.center(node);
  const [hw, hh] = geo.half(node.kind);
  return [cx - hw, cy - hh, cx + hw, cy + hh];
}

function distSegBox(seg, box) {
  const [[ax, ay], [bx, by]] = seg;
  const [x0, y0, x1, y1] = box;
  const dx =
    ax === bx
      ? Math.max(x0 - ax, ax - x1, 0)
      : Math.max(x0 - Math.max(ax, bx), Math.min(ax, bx) - x1, 0);
  const dy =
    ay === by
      ? Math.max(y0 - ay, ay - y1, 0)
      : Math.max(y0 - Math.max(ay, by), Math.min(ay, by) - y1, 0);
  return Math.hypot(dx, dy);
}

export function checkGeometry(flow, geo, report, warn = () => {}) {
  const { nodes, edges, id: fid } = flow;
  const routes = new Map(edges.map((e) => [e.id, segmentsOf(e, nodes, geo)]));
  // a line must not run through a node that is not one of its endpoints
  const through_ = new Set();
  for (const e of edges) {
    for (const seg of routes.get(e.id).segs) {
      for (const n of nodes) {
        if (n.id === e.from || n.id === e.to || n.kind === "start") continue;
        const [x0, y0, x1, y1] = boxOf(n, geo);
        const vertical = seg[0][0] === seg[1][0];
        const through = vertical
          ? x0 < seg[0][0] && seg[0][0] < x1 && overlap(seg[0][1], seg[1][1], y0, y1) > 0
          : y0 < seg[0][1] && seg[0][1] < y1 && overlap(seg[0][0], seg[1][0], x0, x1) > 0;
        if (through) through_.add(`${fid}/${e.id} runs through node ${n.id}`);
      }
    }
  }
  for (const m of through_) report.error(m);
  // two different lines must not lie on top of each other
  const flat = edges.flatMap((e) => routes.get(e.id).segs.map((s) => [e.id, s]));
  for (let i = 0; i < flat.length; i += 1) {
    for (let j = i + 1; j < flat.length; j += 1) {
      const [e1, s1] = flat[i];
      const [e2, s2] = flat[j];
      if (e1 === e2) continue;
      const vertical = s1[0][0] === s1[1][0] && s2[0][0] === s2[1][0] && s1[0][0] === s2[0][0];
      const horizontal = s1[0][1] === s1[1][1] && s2[0][1] === s2[1][1] && s1[0][1] === s2[0][1];
      if (vertical && overlap(s1[0][1], s1[1][1], s2[0][1], s2[1][1]) > 0.5) {
        report.error(`${fid}/${e1} and ${fid}/${e2} overlap on x=${s1[0][0]}`);
      }
      if (horizontal && overlap(s1[0][0], s1[1][0], s2[0][0], s2[1][0]) > 0.5) {
        report.error(`${fid}/${e1} and ${fid}/${e2} overlap on y=${s1[0][1]}`);
      }
    }
  }
  // two arrows must not land on the same anchor
  const landing = new Map();
  for (const e of edges) {
    const key = `${e.to}:${routes.get(e.id).s1}`;
    if (landing.has(key))
      report.error(
        `${fid}/${e.id} and ${fid}/${landing.get(key)} both enter ${e.to} on its ${routes.get(e.id).s1} side`,
      );
    landing.set(key, e.id);
  }
  // a label must keep its distance from every line, including its own turns
  for (const e of edges) {
    if (!e.label) continue;
    const { p0, s0 } = routes.get(e.id);
    const box = labelBox(p0, s0, e.label, geo);
    for (const other of edges) {
      for (const seg of routes.get(other.id).segs) {
        const d = distSegBox(seg, box);
        if (other.id === e.id) {
          // labelPos deliberately places the text beside this edge's own line,
          // so only an actual crossing is a defect — that happens when the
          // edge turns underneath its own label.
          if (d === 0) report.error(`${fid}/${e.id} label "${e.label}" is crossed by its own line`);
        } else if (d === 0) {
          report.error(`${fid}/${e.id} label "${e.label}" is crossed by ${fid}/${other.id}`);
        } else if (d < 4) {
          // the label box is estimated from fontSize and glyph count, so a
          // near miss is a hint, not a verdict (see issue #163)
          warn(
            `${fid}/${e.id} label "${e.label}" is only about ${d.toFixed(1)}px from ${fid}/${other.id}`,
          );
        }
      }
    }
  }
}

// ------------------------------------------------------------- structure ---

export const PROMPT_KEYS = ["骨架", "核心洞察", "泳道", "流程", "走查對應"];
const LIMITS = { nodes: 8, cols: 7, lanes: [2, 4], steps: [4, 10] };

// flow.md counts 「字」 as what fits on a line, so measure visual width: a CJK
// glyph is one, a Latin letter or digit about half.
export const width = (text) =>
  [...text].reduce((w, c) => w + (/[\u3000-\u9fff\uff00-\uffef]/.test(c) ? 1 : 0.5), 0);

export function checkShape(flow, report) {
  const { id: fid, nodes, edges, steps, lanes } = flow;
  const real = nodes.filter((n) => n.kind !== "start");
  if (real.length > LIMITS.nodes)
    report.error(`${fid} has ${real.length} nodes, over the limit of ${LIMITS.nodes}`);
  const cols = Math.max(...nodes.map((n) => n.col)) + 1;
  if (cols > LIMITS.cols)
    report.error(`${fid} spans ${cols} columns, over the limit of ${LIMITS.cols}`);
  if (lanes.length < LIMITS.lanes[0] || lanes.length > LIMITS.lanes[1]) {
    report.error(`${fid} has ${lanes.length} lanes, outside ${LIMITS.lanes.join("-")}`);
  }
  if (steps.length < LIMITS.steps[0] || steps.length > LIMITS.steps[1]) {
    report.error(`${fid} has ${steps.length} walkthrough steps, outside ${LIMITS.steps.join("-")}`);
  }
  const cells = new Map();
  for (const n of real) {
    const key = `${n.lane},${n.col}`;
    if (cells.has(key))
      report.error(`${fid}: nodes ${cells.get(key)} and ${n.id} share cell (${key})`);
    cells.set(key, n.id);
  }
  for (const n of real) {
    const limit = n.kind === "decision" ? 4 : 6;
    for (const line of n.label) {
      if (width(line) > limit)
        report.error(`${fid}/${n.id} label line "${line}" is ${width(line)} wide, over ${limit}`);
    }
    if (n.label.length > 2)
      report.error(`${fid}/${n.id} label has ${n.label.length} lines, over 2`);
    if (n.kind === "decision" && !n.label.at(-1)?.endsWith("？")) {
      report.error(`${fid}/${n.id} is a decision but its label does not end with 「？」`);
    }
  }
  for (const s of steps) {
    if (/[*`]|\]\(/.test(s.body ?? ""))
      report.error(
        `${fid}: step "${s.title}" body contains Markdown, which the skeleton renders literally`,
      );
  }
}

export function checkGraph(flow, report) {
  const { id: fid, nodes, edges, steps } = flow;
  for (const n of nodes.filter((x) => x.kind === "decision")) {
    const out = edges
      .filter((e) => e.from === n.id)
      .map((e) => e.label)
      .sort();
    if (out.length !== 2 || out[0] !== "否" || out[1] !== "是") {
      report.error(
        `${fid}/${n.id} is a decision whose exits are [${out.join(", ")}] instead of 是 and 否`,
      );
    }
  }
  for (const n of nodes.filter((x) => x.end)) {
    const out = edges.filter((e) => e.from === n.id);
    if (out.length > 0)
      report.error(`${fid}/${n.id} is marked end but ${out.map((e) => e.id).join(", ")} leaves it`);
  }
  const start = nodes.find((n) => n.kind === "start");
  if (!start) report.error(`${fid} has no start node`);
  else {
    const seen = new Set([start.id]);
    for (let grew = true; grew;) {
      grew = false;
      for (const e of edges)
        if (seen.has(e.from) && !seen.has(e.to)) {
          seen.add(e.to);
          grew = true;
        }
    }
    for (const n of nodes)
      if (!seen.has(n.id)) report.error(`${fid}/${n.id} is not reachable from the start node`);
  }
  const lit = new Set(steps.flatMap((s) => s.highlight));
  for (const n of nodes)
    if (!lit.has(n.id))
      report.error(`${fid}/${n.id} is never highlighted, so clicking it does nothing`);
  for (const e of edges) if (!lit.has(e.id)) report.error(`${fid}/${e.id} is never highlighted`);
  for (const h of lit) {
    if (!nodes.some((n) => n.id === h) && !edges.some((e) => e.id === h)) {
      report.error(`${fid}: a step highlights "${h}", which is neither a node nor an edge`);
    }
  }
}

export function checkWalkthrough(flow, report) {
  const { id: fid, steps } = flow;
  for (const s of steps) {
    if (/^A\d/.test(s.ref ?? "") && !s.title?.startsWith("替代：")) {
      report.error(`${fid}: step for ${s.ref} should start with 「替代：」 but is "${s.title}"`);
    }
    if (/^E\d/.test(s.ref ?? "") && !s.title?.startsWith("例外：")) {
      report.error(`${fid}: step for ${s.ref} should start with 「例外：」 but is "${s.title}"`);
    }
  }
  if (steps.at(-1)?.ref !== "結果") {
    report.error(`${fid}: the last walkthrough step is "${steps.at(-1)?.ref}" instead of 結果`);
  }
}

export function checkAgainstSpec(flow, page, report) {
  const { id: fid } = flow;
  for (const name of new Set(flow.steps.flatMap((s) => s.scenarios))) {
    if (!page.scenarios.has(name)) {
      report.error(`${fid}: scenario "${name}" is not in the acceptance table of ${page.rel}`);
    }
  }
  // 05/06 use ### headings for each flow, 03/07 use bold list items; both count.
  if (!page.flowTitles.includes(flow.label)) {
    report.error(`${fid}: tab label "${flow.label}" is not a flow title in ${page.rel} §業務流程`);
  }
  for (const lane of flow.lanes) {
    // A lane name is a role from §使用角色, 系統, or roles joined with 或.
    const named = (part) => page.roles.has(part);
    const ok = lane === "系統" || named(lane) || lane.split(/或|、|／/).every(named);
    if (!ok) report.error(`${fid}: lane "${lane}" is not a role in ${page.rel} §使用角色`);
  }
}

export function checkRefs(flow, page, report) {
  for (const code of new Set(flow.steps.map((s) => s.ref).filter((r) => /^[AE]\d/.test(r ?? "")))) {
    // pages use two conventions: 「A1（第 2 步）…」 and 「…（替代流程 **A1**）」
    if (!new RegExp(`(^|[^A-Za-z0-9])${code}([^0-9]|$)`, "m").test(page.processChapter)) {
      report.error(
        `${flow.id}: walkthrough step ${code} is not mentioned in ${page.rel} §業務流程`,
      );
    }
  }
}

export function weakJumpWarnings(flow, warn) {
  const cards = flow.steps.map((s) => [s.highlight, `${s.title ?? ""}${s.body ?? ""}`]);
  for (const n of flow.nodes) {
    const words = n.label.filter(Boolean);
    if (words.length === 0) continue;
    const hit = cards.find(([h]) => h.includes(n.id));
    if (hit && !words.some((w) => hit[1].includes(w))) {
      warn(
        `${flow.id}/${n.id}: the first step that lights it does not mention "${words.join("")}"`,
      );
    }
  }
}

// ------------------------------------------------------- pages and markers ---

const DOCS_DIR = join(HERE, "..", "docs");

function chapter(text, title) {
  const re = new RegExp(`^## ${title}\\s*$`, "m");
  const at = text.search(re);
  if (at < 0) return "";
  const rest = text.slice(at).split("\n").slice(1).join("\n");
  const next = rest.search(/^## /m);
  return next < 0 ? rest : rest.slice(0, next);
}

export function readPage(path, rel) {
  const text = readFileSync(path, "utf8");
  // The Scenario column is found by the table header, through the one parser
  // check-specs owns; a header without a Scenario column throws instead of
  // letting the first cell stand in for the name.
  const scenarios = new Set(
    acceptanceScenarios(stripIgnored(text))
      .map((row) => row.name)
      .filter(Boolean),
  );
  const processChapter = chapter(text, "業務流程");
  const flowTitles = [
    ...[...processChapter.matchAll(/^### (.+)$/gm)].map((m) => m[1].trim()),
    ...[...processChapter.matchAll(/^- \*\*(.+?)\*\*\s*$/gm)].map((m) => m[1].trim()),
  ];
  const rolesChapter = chapter(text, "使用角色");
  const roles = new Set([...rolesChapter.matchAll(/:ref\[([^\]]+)\]/g)].map((m) => m[1]));
  // Some pages name a participant in prose rather than with :ref (06-01's
  // 受邀的使用者). Take the entry heads -- list items, table cells and bold
  // runs -- rather than the whole chapter text, which would accept any word
  // that happens to appear in it.
  for (const m of rolesChapter.matchAll(/^[-*] \*\*([^*]+)\*\*/gm)) roles.add(m[1].trim());
  for (const m of rolesChapter.matchAll(/^[-*] ([^:：（(\n]{2,14})[（(:：]/gm))
    roles.add(m[1].trim());
  for (const m of rolesChapter.matchAll(/^\| ([^|]{2,16}) \|/gm))
    roles.add(m[1].trim().replace(/\*\*/g, ""));
  return { text, rel, scenarios, flowTitles, roles, rolesChapter, processChapter };
}

export function readMarker(page, componentId, report) {
  const open = page.text.indexOf("{/* @ai-visualize");
  if (open < 0) {
    report.error(`${page.rel}: no @ai-visualize marker for ${componentId}`);
    return null;
  }
  const close = page.text.indexOf("*/}", open);
  const block = page.text.slice(open, close);
  for (const key of ["id", "type", "status", "prompt", "caption"]) {
    const times = [...block.matchAll(new RegExp(`^${key}:`, "gm"))].length;
    if (times !== 1)
      report.error(`${page.rel}: the marker has ${times} \`${key}:\` lines, expected exactly 1`);
  }
  const id = block.match(/^id:\s*(\S+)/m)?.[1];
  if (id !== componentId)
    report.error(`${page.rel}: marker id "${id}" does not match component ${componentId}`);
  const status = block.match(/^status:\s*(\S+)/m)?.[1];
  const caption = block.match(/^caption:\s*(.+)$/m)?.[1]?.trim();
  const body = block.split("prompt: |\n")[1]?.split("\ncaption:")[0] ?? "";
  const prompt = body.replace(/^ {2}/gm, "").replace(/\s*$/, "") + "\n";
  for (const key of PROMPT_KEYS) {
    if (!prompt.includes(`${key}：`))
      report.error(`${page.rel}: the marker prompt has no 「${key}：」 line`);
  }
  if (status !== "generated") {
    report.error(
      `${page.rel}: component ${componentId} exists but the marker says status: ${status}`,
    );
  }
  const frame = page.text.match(
    /<GeneratedFrame\s+id="([^"]+)"[^>]*?prompt=\{(".*?")\}\s+caption="([^"]*)"/s,
  );
  if (!frame) {
    report.error(
      `${page.rel}: status is generated but there is no <GeneratedFrame> with prompt and caption`,
    );
    return { prompt, caption };
  }
  if (frame[1] !== componentId)
    report.error(`${page.rel}: GeneratedFrame id "${frame[1]}" does not match ${componentId}`);
  let attr;
  try {
    attr = JSON.parse(frame[2]);
  } catch {
    report.error(`${page.rel}: the GeneratedFrame prompt attribute is not a JSON string`);
    return { prompt, caption };
  }
  if (attr !== prompt)
    report.error(`${page.rel}: the marker prompt and the GeneratedFrame prompt differ`);
  if (frame[3] !== caption)
    report.error(`${page.rel}: the marker caption and the GeneratedFrame caption differ`);
  if (!new RegExp(`import \\w+ from '@notes/components/${componentId}'`).test(page.text)) {
    report.error(`${page.rel}: the component is not imported`);
  }
  return { prompt, caption };
}

// 05-01 → docs/specs/05-dataset/01-analysis-list.mdx, found by its number pair.
export function pageFor(componentId, docsDir = DOCS_DIR) {
  const m = componentId.match(/^spec-(\d\d)-(\d\d)-/);
  if (!m) return null;
  const moduleDir = readdirSync(join(docsDir, "specs")).find((d) => d.startsWith(`${m[1]}-`));
  if (!moduleDir) return null;
  const file = readdirSync(join(docsDir, "specs", moduleDir)).find(
    (f) => f.startsWith(`${m[2]}-`) && f.endsWith(".mdx"),
  );
  if (!file) return null;
  const rel = `specs/${moduleDir}/${file}`;
  return { path: join(docsDir, "specs", moduleDir, file), rel };
}

export function checkFlowsIn({
  files = skeletonDerived(),
  docsDir = DOCS_DIR,
  skeleton = SKELETON,
} = {}) {
  const errors = [];
  const warnings = [];
  const report = { error: (m) => errors.push(m) };
  const warn = (m) => warnings.push(m);
  const skeletonSrc = readFileSync(skeleton, "utf8");
  const geo = geometryFrom(skeletonSrc);
  if (geometryFingerprint(skeletonSrc) !== PINNED_GEOMETRY_FINGERPRINT) {
    errors.push(
      "flow-skeleton.tsx geometry changed; re-derive the ported functions in check-flows.mjs, then update PINNED_GEOMETRY_FINGERPRINT",
    );
  }
  const wanted = skeletonBody(skeletonSrc);
  if (wanted === null) {
    errors.push(
      "flow-skeleton.tsx has lost one of its 【骨架】/【流程】 banners, so nothing can be compared against it",
    );
    return { errors, warnings };
  }
  if (files.length === 0) {
    errors.push(
      "no skeleton-derived flow components were found; check-flows would pass by doing nothing",
    );
    return { errors, warnings };
  }
  for (const file of files) {
    const base = file
      .split("/")
      .at(-1)
      .replace(/\.tsx$/, "");
    const src = readFileSync(file, "utf8");
    const body = skeletonBody(src);
    if (body === null) report.error(`${base}: has no 【骨架】/【流程】 banners to compare`);
    else if (body !== wanted)
      report.error(`${base}: the 【骨架】 section differs from flow-skeleton.tsx`);
    const located = pageFor(base, docsDir);
    if (!located) {
      report.error(`${base}: no spec page matches this component name`);
      continue;
    }
    let page;
    try {
      page = readPage(located.path, located.rel);
    } catch (err) {
      if (!(err instanceof AcceptanceTableError)) throw err;
      report.error(`${base}: ${located.rel}: ${err.message}`);
      continue;
    }
    // flow ids repeat across files (`enter` is in both 05-01 and 05-02), so
    // every message carries the component name
    const scoped = { error: (m) => errors.push(`${base}: ${m}`) };
    const scopedWarn = (m) => warnings.push(`${base}: ${m}`);
    readMarker(page, base, report);
    const flows = parseFlows(src, geo);
    const labels = flows.map((f) => f.label);
    const order = page.flowTitles.filter((t) => labels.includes(t));
    if (order.join("|") !== labels.join("|")) {
      report.error(
        `${base}: the tabs are ordered [${labels.join(", ")}] but §業務流程 has [${order.join(", ")}]`,
      );
    }
    for (const flow of flows) {
      checkShape(flow, scoped);
      checkGraph(flow, scoped);
      checkWalkthrough(flow, scoped);
      checkAgainstSpec(flow, page, scoped);
      checkRefs(flow, page, scoped);
      checkGeometry(flow, geo, scoped, scopedWarn);
      weakJumpWarnings(flow, scopedWarn);
    }
  }
  return { errors, warnings };
}

// ------------------------------------------------------ Logic Flow layout ---
//
// The module-level Logic Flow components (spec-<NN>-<module>-logic-flow.tsx,
// copied from logic-flow-skeleton.tsx, plus the system-wide overview
// spec-index-logic-flow.tsx copied from the same skeleton) carry hand-placed coordinates instead
// of the lane/col grid above, so none of checkGeometry applies to them. Two
// layout defects slipped through review there (#558): arrowheads that stop
// short of a slanted diamond side, and edge labels pushed off the canvas. The
// checks below catch exactly those two.

export const LOGIC_SECTIONS_DECL = "const SECTIONS: Section[] = [";

export function logicFlowComponents(dir = COMPONENTS_DIR) {
  return readdirSync(dir)
    .filter((f) => /^spec-(?:\d\d-.+|index)-logic-flow\.tsx$/.test(f))
    .sort()
    .map((f) => join(dir, f));
}

const NUM = String.raw`-?\d+(?:\.\d+)?`;
// n(id, kind, lines, x, y, w, h) from the skeleton's node helper
const NODE_CALL = new RegExp(
  String.raw`\bn\(\s*"([^"]+)",\s*"([^"]+)",\s*\[(?:\s*"(?:[^"\\]|\\.)*"\s*,?)*\s*\],\s*(${NUM}),\s*(${NUM}),\s*(${NUM}),\s*(${NUM})\s*\)`,
  "g",
);

export function parseLogicFlow(tsx) {
  const at = tsx.indexOf(LOGIC_SECTIONS_DECL);
  if (at < 0) throw new Error(`component has no \`${LOGIC_SECTIONS_DECL}\``);
  const list = balanced(tsx, tsx.indexOf("=", at));
  if (!list) throw new Error("the SECTIONS array is not balanced");
  const chunks = objects(list.body);
  // an empty SECTIONS would check nothing and pass; refuse it
  if (chunks.length === 0) throw new Error("the SECTIONS array has no sections");
  return chunks.map((chunk) => {
    const sub = (name) => {
      const at = chunk.search(new RegExp(`\\b${name}:`));
      return at < 0 ? null : balanced(chunk, at);
    };
    const nodesArr = sub("nodes");
    const edgesArr = sub("edges");
    const gapsArr = sub("gaps");
    // the section's own w/h sit outside its nodes/edges/gaps arrays
    let own = chunk;
    for (const name of ["nodes", "edges", "gaps"]) {
      const arr = sub(name);
      if (arr) own = own.replace(arr.body, "");
    }
    const id = field(own, "id");
    const where = `section ${id ?? "(unnamed)"}`;
    const w = Number(own.match(/\bw:\s*(\d+(?:\.\d+)?)/)?.[1]);
    const h = Number(own.match(/\bh:\s*(\d+(?:\.\d+)?)/)?.[1]);
    if (!id || !Number.isFinite(w) || !Number.isFinite(h))
      throw new Error(`${where}: id, w or h did not parse`);
    if (!nodesArr || !edgesArr) throw new Error(`${where}: nodes or edges did not parse`);
    const nodes = [...nodesArr.body.matchAll(NODE_CALL)].map((m) => ({
      id: m[1],
      kind: m[2],
      x: Number(m[3]),
      y: Number(m[4]),
      w: Number(m[5]),
      h: Number(m[6]),
    }));
    // a node call this regex cannot read would silently go unchecked; refuse
    const written = [...nodesArr.body.matchAll(/\bn\(/g)].length;
    if (written !== nodes.length)
      throw new Error(`${where}: ${written} n(...) calls written but ${nodes.length} understood`);
    const edges = objects(edgesArr.body).map((e) => {
      const eid = field(e, "id");
      const ptsAt = e.search(/\bpts:/);
      const pts = ptsAt < 0 ? null : balanced(e, ptsAt);
      const lp = e.match(new RegExp(String.raw`\blp:\s*\[\s*(${NUM}),\s*(${NUM})\s*\]`));
      const edge = {
        id: eid,
        from: field(e, "from"),
        to: field(e, "to"),
        label: field(e, "label"),
        pts: pts ? JSON.parse(`[${pts.body}]`) : null,
        lp: lp ? [Number(lp[1]), Number(lp[2])] : null,
      };
      if (!edge.id || !edge.to || !edge.pts || edge.pts.length < 2)
        throw new Error(`${where}/${eid ?? "(unnamed)"}: id, to or pts did not parse`);
      if (/\blp:/.test(e) && !edge.lp)
        throw new Error(`${where}/${eid}: lp is written but did not parse`);
      if (!nodes.some((nd) => nd.id === edge.to))
        throw new Error(`${where}/${eid}: to="${edge.to}" is not a node in this section`);
      return edge;
    });
    const gaps = (gapsArr ? objects(gapsArr.body) : []).map((g) => {
      const x = g.match(new RegExp(String.raw`\bx:\s*(${NUM})`));
      const y = g.match(new RegExp(String.raw`\by:\s*(${NUM})`));
      const linesAt = g.search(/\blines:/);
      const lines = linesAt < 0 ? null : balanced(g, linesAt);
      if (!x || !y || !lines) throw new Error(`${where}: a gap's x, y or lines did not parse`);
      return { x: Number(x[1]), y: Number(y[1]), lines: strList(lines.body) };
    });
    return { id, w, h, nodes, edges, gaps };
  });
}

// The outline the skeleton's <Shape> draws: a diamond for a decision, a box
// for everything else. x and y are the centre.
export function outlineOf(node) {
  const { x, y } = node;
  const [hw, hh] = [node.w / 2, node.h / 2];
  return node.kind === "decision"
    ? [
        [x, y - hh],
        [x + hw, y],
        [x, y + hh],
        [x - hw, y],
      ]
    : [
        [x - hw, y - hh],
        [x + hw, y - hh],
        [x + hw, y + hh],
        [x - hw, y + hh],
      ];
}

function distPointSeg([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function insidePolygon([px, py], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Signed distance from a point to the node's outline, in px: positive outside
// the shape, negative inside it, zero on it.
export function distToOutline(point, node) {
  const poly = outlineOf(node);
  const d = Math.min(...poly.map((a, i) => distPointSeg(point, a, poly[(i + 1) % poly.length])));
  return d > 0 && insidePolygon(point, poly) ? -d : d;
}

// How far an arrow tip may sit from the outline, on each side. The arrowhead
// marker is 7 x strokeWidth 1.5 = 10.5px long and its tip overshoots the end
// point by about 1px (refX 9 of a 10-unit box); the node outline is 1.5px
// wide. Outside, a tip within 3px still visibly touches the outline, while at
// 4px a gap opens. Inside, the node is drawn over the edge, so the overshoot
// alone already puts the tip under the outline; 1px more is all that still
// shows the point, and 2px hides it under the fill. Integer coordinates on a
// slanted diamond side round by at most about 0.7px, which both absorb.
export const ENDPOINT_TOLERANCE = 3;
export const ENDPOINT_TOLERANCE_INSIDE = 1;

// Edge labels, gap notes and node ids are all drawn by the skeleton at
// fontSize 12 with the given y as the baseline. A CJK or full-width glyph is
// about one em wide. A Latin capital is given 0.75 em, which covers the wide
// ones (M, W, Q, O) in the system sans fonts. Every other glyph -- lower case,
// digits, spaces, ASCII punctuation -- is given 0.6 em: that covers digits and
// most lower case, but m and w run to about 0.8 em, so a label made mostly of
// those can be underestimated. Above the baseline the box takes 11px (the
// ascent of the CJK system fonts, about 0.88 em, rounded up); below it, 3px
// for descenders. The white halo is not counted: it is invisible on the white
// canvas.
export const LABEL_FONT = 12;
export const LATIN_CAPITAL_EM = 0.75;
export const OTHER_EM = 0.6;
export const LABEL_ASCENT = 11;
export const LABEL_DESCENT = 3;

export function textWidth(text) {
  return (
    [...text].reduce(
      (sum, c) =>
        sum +
        (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/.test(c)
          ? 1
          : /[A-Z]/.test(c)
            ? LATIN_CAPITAL_EM
            : OTHER_EM),
      0,
    ) * LABEL_FONT
  );
}

export function labelExtent(text, [x, y]) {
  const w = textWidth(text) / LABEL_FONT;
  const half = (w * LABEL_FONT) / 2;
  return [x - half, y - LABEL_ASCENT, x + half, y + LABEL_DESCENT];
}

// The box of one line of a gap note. The skeleton anchors a note at its start
// when it sits in the right half of the canvas and at its middle otherwise, and
// puts each further line 15px lower.
export function gapLineExtent(gap, i, canvasW) {
  const y = gap.y + 15 * i;
  if (gap.x > canvasW / 2) {
    return [gap.x, y - LABEL_ASCENT, gap.x + textWidth(gap.lines[i]), y + LABEL_DESCENT];
  }
  return labelExtent(gap.lines[i], [gap.x, y]);
}

// The skeleton writes a node's id above its top-left corner (baseline 4px over
// the top edge); a decision's id goes inside its top-right corner instead
// (baseline 8px under the top vertex). Either may be pushed off the top.
export function nodeIdBaseline(node) {
  const top = node.y - node.h / 2;
  return node.kind === "decision" ? top + 8 : top - 4;
}

function outside([x0, y0, x1, y1], w, h) {
  const out = [];
  if (x0 < 0) out.push(`left by ${(-x0).toFixed(1)}px`);
  if (y0 < 0) out.push(`top by ${(-y0).toFixed(1)}px`);
  if (x1 > w) out.push(`right by ${(x1 - w).toFixed(1)}px`);
  if (y1 > h) out.push(`bottom by ${(y1 - h).toFixed(1)}px`);
  return out;
}

export function checkLogicLayout(section, report) {
  const { id: sid, w, h, nodes, edges, gaps = [] } = section;
  for (const e of edges) {
    const to = nodes.find((nd) => nd.id === e.to);
    const tip = e.pts.at(-1);
    const d = distToOutline(tip, to);
    if (d > ENDPOINT_TOLERANCE || d < -ENDPOINT_TOLERANCE_INSIDE) {
      const where = d > 0 ? "outside" : "inside";
      report.error(
        `${sid}/${e.id}: the arrow ends at (${tip.join(", ")}), ${Math.abs(d).toFixed(1)}px ${where} the outline of ${e.to}${to.kind === "decision" ? " (a diamond)" : ""}`,
      );
    }
    if (e.label && e.lp) {
      const out = outside(labelExtent(e.label, e.lp), w, h);
      if (out.length > 0) {
        report.error(
          `${sid}/${e.id}: label "${e.label}" at (${e.lp.join(", ")}) leaves the ${w}x${h} canvas (${out.join(", ")})`,
        );
      }
    }
  }
  gaps.forEach((g, gi) => {
    g.lines.forEach((line, i) => {
      const out = outside(gapLineExtent(g, i, w), w, h);
      if (out.length > 0) {
        report.error(
          `${sid}: gap note ${gi + 1} line ${i + 1} "${line}" at (${g.x}, ${g.y + 15 * i}) leaves the ${w}x${h} canvas (${out.join(", ")})`,
        );
      }
    });
  });
  for (const nd of nodes) {
    const top = nodeIdBaseline(nd) - LABEL_ASCENT;
    if (top < 0) {
      report.error(
        `${sid}/${nd.id}: the node id is cut off by the top of the canvas (top by ${(-top).toFixed(1)}px)`,
      );
    }
  }
}

export function checkLogicFlowsIn({ files = logicFlowComponents() } = {}) {
  const errors = [];
  if (files.length === 0) {
    errors.push(
      "no Logic Flow components were found; the layout check would pass by doing nothing",
    );
    return { errors };
  }
  for (const file of files) {
    const base = file
      .split("/")
      .at(-1)
      .replace(/\.tsx$/, "");
    const report = { error: (m) => errors.push(`${base}: ${m}`) };
    let sections;
    try {
      sections = parseLogicFlow(readFileSync(file, "utf8"));
    } catch (err) {
      report.error(err.message);
      continue;
    }
    for (const s of sections) checkLogicLayout(s, report);
  }
  return { errors };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const flows = checkFlowsIn();
  const logic = checkLogicFlowsIn();
  const warnings = flows.warnings;
  const errors = [...flows.errors, ...logic.errors];
  for (const w of warnings) console.warn(`WARN  ${w}`);
  for (const e of errors) console.error(`ERROR ${e}`);
  if (errors.length > 0) process.exit(1);
  console.log(
    `check-flows: ${skeletonDerived().length} components OK, ${logicFlowComponents().length} Logic Flow layouts OK`,
  );
}
