#!/usr/bin/env node
// measure-annotation-reads.mjs — measures the reads of the annotation list and of the annotation
// workspace against design D6 of annotation-list-shell, which D9 of annotation-workspace-open takes
// over: 5 s on PostgreSQL and 10 s on SQLite for any single answer. A question whose answers start
// with 1 MiB of the dataset follows design D8 of annotation-answering. The case "submit" measures
// one write: finding the next item of 200,000 when only the last one is left may take 2 s
// (annotation-submission D6). The case "dialogue" reads and submits items of 500 and of 20,000 turns
// (dialogue-answering D5), each three times: the middle one counts, the longest is printed as well.
// The cases "review" and "review-arbiter" are read as somebody who reviews (annotation-review-unit
// D9): three times each, and the longest counts. One unit may take 0.5 s. The same reviewers read
// their annotation list there, and in "review-trial", with three annotators to an item, and in
// "review-left", with 5,000 annotators who left (reviewer-list-rows A-9). "review-large" has items
// of 20 answers of 5 MiB: one of them alone may take 20 s, and the backend at most 700 MB.
// "send-review" and "send-review-trial" send reviews that settle units, of the official run in 2 s
// and of a dry run in the time of a read, open a settled one in 2 s, and note how long the task is
// locked (annotation-review-submission A11). There the task's overview is read as well, and the
// official run is asked to be completed, which is refused once everything was counted.
// The "summary-" cases read what a reviewer is told of the whole task (reviewer-list-summary, "花多
// 少"): right after a publication, with twenty items left and once everything is settled, for the
// official run and for a dry run of 600,000 slots, and with very many excluded slots in this run or
// in another task, or with three hundred: PostgreSQL would rather read so small a table whole.
// The "next-item" cases and "recount" are in next-item-reads.mjs (#1483).
// The "arbitrate" cases are in arbitration-reads.mjs and the "resolve" cases in exception-reads.mjs.
// The "leader" cases, of what a project leader rules on himself, are in leader-ruling-reads.mjs.
// "leader-rulings-browser" is a page of the largest of them in a browser, in leader-rulings-view.mjs:
// it needs Chromium and no stack, and is measured only when --only names it.
// Nobody works on those any more; "worked" has statistics and nothing else. A run that was just
// published has to keep the limit without statistics as well. The later moments have to keep it
// with them: autovacuum, which is off only here, has normally counted before hundreds of thousands
// of rows are there, though PostgreSQL promises no time for it. How long they take without
// is printed as a NOTE, because it is a known limit.
//
//   node scripts/measure-annotation-reads.mjs --compose docker-compose.yml
//   node scripts/measure-annotation-reads.mjs --compose docker-compose.prod.yml
//
//   --only <case,...>  measure and judge these cases only (see CASES)
//   --port <number>    host port of the public entry (default 18260)
//   --kept-plans       PostgreSQL only: let it run every statement by the plan it may keep for all
//                      values, which it chooses by itself only now and then
//
// Run by hand, not in CI, on an idle machine: the load average is printed with the numbers. It
// needs Docker and `pnpm install`. For each case it starts the given compose file under a project,
// a network, a port and images of its own, with the backend limited to 2 CPUs and 1 GB, loads
// made-up rows (backend/tests/support/annotation_volume.py), reads through the public entry as the
// annotator who holds them, and takes everything down again.
//
// Exit codes: 0 every limit holds; 1 a limit is exceeded or a number is missing; 2 usage; 3 the
// measuring itself failed.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { cpus, loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { arbitrationCases, ruleOnce } from "./arbitration-reads.mjs";
import { nextItemCases, countingTime, recount } from "./next-item-reads.mjs";
import { exceptionCases, exceptionOnce } from "./exception-reads.mjs";
import { leaderRuleOnce, leaderRulingCases } from "./leader-ruling-reads.mjs";
import {
  VIEW_CASE,
  leaderViewCase,
  measureTheView,
  readsOfTheView,
} from "./leader-rulings-view.mjs";
import { Stack } from "./measure-dataset-import.mjs";
import { ROOT } from "./sample-tasks/transform.mjs";

/** The most seconds one answer may take, by tier. Lower the design, not these. */
export const LIMITS = { lite: 10, production: 5 };

const TIERS = { "docker-compose.yml": "lite", "docker-compose.prod.yml": "production" };
/**
 * The states a case is read in. PostgreSQL has no statistics of rows that were just written and
 * plans badly until it has. That is what a run is like right after it was published, "new": nobody
 * has worked on it. The records of "worked" arrive over days, so there are statistics by then.
 */
export const STATES = { lite: ["worked"], production: ["new", "worked"] };
const PAGE = 100;
const MINE = 200_000;
/** Of ten items worked on, four are submitted and one is a draft (annotation_volume.py). */
const TOTALS = {
  new: { "": MINE, submitted: 0, saved: 0, pending: MINE },
  worked: { "": MINE, submitted: MINE * 0.4, saved: MINE * 0.1, pending: MINE * 0.5 },
};

/** What is searched for: annotation_volume.py names the items ITEM-1 to ITEM-200000. */
const SEARCHES = [
  { name: "that finds all", search: "MADE-up", found: MINE, pages: [false, true] },
  { name: "that finds one", search: "item-200000", found: 1, pages: [false] },
  { name: "that finds nothing", search: "nobody wrote this", found: 0, pages: [false] },
];

/** The reads of one task: the first of a new process, the card, and the ends of each list. */
function readsOfOneTask(runType, state) {
  const path = (task, part) => `/api/v1/tasks/${task}/acting-roles/annotator/${part}`;
  const list = (name, status, last, fresh = false, { search, found } = {}) => {
    const total = found ?? TOTALS[state][status];
    const offset = last ? Math.max(total - PAGE, 0) : 0;
    const filter = status === "" ? "" : `&status=${status}`;
    const typed = search ? `&search=${encodeURIComponent(search)}&timeZone=Asia%2FTaipei` : "";
    const query = `runType=${runType}&limit=${PAGE}&offset=${offset}${filter}${typed}`;
    return { name, fresh, total, url: ([task]) => `${path(task, "annotation-items")}?${query}` };
  };
  const card = { url: ([task]) => `${path(task, "annotation-task")}?runType=${runType}` };
  return [
    list("first list of a new process", "", false, true),
    { name: "card", total: MINE, ...card },
    { name: "first card of a new process", fresh: true, total: MINE, ...card },
    ...Object.keys(TOTALS[state]).flatMap((status) =>
      [false, true].map((last) =>
        list(`${last ? "last" : "first"} page, ${status || "no filter"}`, status, last),
      ),
    ),
    ...SEARCHES.flatMap(({ name, pages, ...what }) =>
      pages.map((last) =>
        list(`${last ? "last" : "first"} page, search ${name}`, "", last, false, what),
      ),
    ),
  ];
}

const OWN = 2_000;
const QUEUE_PAGE = 50;
const OWN_SUBMITTED = { new: 0, worked: OWN * 0.4 };
const workspace = (task, part = "") =>
  `/api/v1/tasks/${task}/acting-roles/annotator/annotation-workspace${part}`;

/** The three reads of the workspace; the loader gives the task and the annotator's last item. */
function readsOfAWorkspace(runType, state) {
  const run = `runType=${runType}`;
  const counts = { total: OWN, submitted: OWN_SUBMITTED[state] };
  const frame = (name, query = "", fresh = false) => ({
    name,
    fresh,
    ...counts,
    url: ([task, ...items]) => `${workspace(task)}?${run}${query.replace("LAST", items.at(-1))}`,
  });
  const page = (name, offset, fresh = false) => ({
    name,
    fresh,
    total: OWN,
    url: ([task]) => `${workspace(task, "-items")}?${run}&limit=${QUEUE_PAGE}&offset=${offset}`,
  });
  return [
    frame("first frame of a new process", "&datasetItemId=LAST", true),
    frame("frame", "&datasetItemId=LAST"),
    frame("frame, an item that is not one's own", "&datasetItemId=none"),
    page("first page of a new process", 0, true),
    page("first page", 0),
    page("last page", OWN - QUEUE_PAGE),
    {
      name: "question",
      url: ([task, ...items]) => `${workspace(task, `-items/${items.at(-1)}`)}?${run}`,
    },
  ];
}

/** What a question of 1 MB may weigh; the most is spec annotation-workspace-access 5 MiB. */
const LARGE = { least: 1_000_000, most: 5 * 1024 * 1024 };

/** The largest contents: three questions, then a page of fifty texts and one of fifty lists. */
function readsOfLargeContents() {
  const question = (name, index) => ({
    name: `question, ${name}`,
    ...LARGE,
    url: ([task, ...items]) => `${workspace(task, `-items/${items[index]}`)}?runType=dry_run`,
  });
  const page = (name, offset) => ({
    name: `page of 50, ${name}`,
    total: 3 + 2 * QUEUE_PAGE,
    url: ([task]) =>
      `${workspace(task, "-items")}?runType=dry_run&limit=${QUEUE_PAGE}&offset=${offset}`,
  });
  return [
    question("1 MB of text", 0),
    question("1 MB in 100 levels", 1),
    question("2,097,152 indented bytes", 2),
    page("1 MB of text each", 3),
    page("1 MB of numbers each", 3 + QUEUE_PAGE),
    {
      name: "list page of 100, 1 MB each",
      total: 3 + 2 * QUEUE_PAGE,
      url: ([task]) =>
        `/api/v1/tasks/${task}/acting-roles/annotator/annotation-items?runType=dry_run&limit=${PAGE}&offset=3`,
    },
  ];
}

/**
 * A question that starts with almost 1 MiB of empty triples (`triples_content` in
 * large_contents.py), which grow most on their way out; spec annotation-prefill allows 10 MiB.
 */
const PREFILL = { least: 5_000_000, most: 10 * 1024 * 1024, total: 38_834 };

function readsOfAPrefill(largest = PREFILL, empty = { total: 0 }) {
  const question = (name, index, expected = {}) => ({
    name: `question, ${name}`,
    ...expected,
    url: ([task, ...items]) => `${workspace(task, `-items/${items[index]}`)}?runType=dry_run`,
  });
  return [question("1 MiB of triples", 0, largest), question("an empty list", 1, empty)];
}

/** The same triples as a reference in the question and, declared as the source, as its prefill. */
const SHOWN = { ...PREFILL, least: 7_000_000, shown: PREFILL.total };

/** The most seconds finding the next item may take, on either tier (annotation-submission D6). */
export const NEXT_ITEM_LIMIT = 2;
const TIMES = 3;

/**
 * One submission, three times. It is not read through the public entry: a probe does it inside the
 * back-end container, because only there can the search and the locks be told from the rest.
 */
function partsOfASubmission() {
  return Array.from({ length: TIMES }, (_, index) => `time ${index + 1}`).flatMap((time) => [
    // From the call to the answer, in a new process; the database's part of it is only told.
    { name: `next item, ${time}`, limit: NEXT_ITEM_LIMIT, probe: "next item" },
    { name: `the database's part, ${time}`, limit: Infinity, probe: "next item, database" },
    { name: `submission, ${time}`, probe: "submission" },
    { name: `locks held, ${time}`, probe: "locks held" },
  ]);
}

/** The most seconds to read a dialogue, or to submit its marks, by its turns, on either tier. */
export const DIALOGUE_LIMITS = { 500: 0.3, 20_000: 2 };
/** How many marks an answer to a dialogue has: one in every fourth turn. */
export const MARKS = { 500: 125, 20_000: 5_000 };
const ONE_MIB_OF_TURNS = 524_277;

/**
 * Marks in a dialogue of `dialogue_contents` in large_contents.py, whose turns begin with their own
 * number. Each round has another label, or the platform would find the same answer stored.
 */
export function marksOf(turns, round) {
  const label = ["PER", "LOC"][round % 2];
  return Array.from({ length: turns / 4 }, (_, index) => {
    const utterance = 4 * index + 1;
    const text = `t${String(utterance).padStart(5, "0")}`;
    return { label, text, start: 0, end: text.length, utterance };
  });
}

/** Dialogues: the submission of each comes first, so that the question is read with its marks. */
function partsOfDialogues(state) {
  const path = ([task, ...items], index) => workspace(task, `-items/${items[index]}`);
  const question = (name, index, expected) => ({
    name: `question, ${name}`,
    times: TIMES,
    ...expected,
    url: (made) => `${path(made, index)}?runType=dry_run`,
  });
  const both = [500, 20_000].flatMap((turns, index) => [
    {
      name: `submission, ${turns.toLocaleString("en")} turns`,
      times: TIMES,
      limit: DIALOGUE_LIMITS[turns],
      url: (made) => `${path(made, index)}?runType=dry_run`,
      send: (round) => marksOf(turns, state === "worked" ? round + 1 : round),
    },
    question(`${turns.toLocaleString("en")} turns`, index, {
      limit: DIALOGUE_LIMITS[turns],
      turns,
      marks: MARKS[turns],
      least: 60 * turns,
      most: LARGE.most,
    }),
  ]);
  return [
    ...both,
    question("no turn with a text", 2, { turns: 0, least: 1, most: 2_048 }),
    // Spec: everything is given and no time is promised, so this one is only noted.
    question("one turn with a text", 3, { turns: ONE_MIB_OF_TURNS, limit: Infinity }),
  ];
}

/** The most seconds one review unit may take, on either tier (annotation-review-unit D9). */
export const UNIT_LIMIT = 0.5;

/**
 * What a reviewer reads of a run of 200,000 items: his units, how many he has reviewed and what he
 * can do with the last one. The loader gives the task, that unit, its item and its annotator.
 */
function readsOfAReview({ total, submitted, branch }) {
  const run = "runType=official_run";
  const path = ([task], part) =>
    `/api/v1/tasks/${task}/acting-roles/reviewer/review-workspace${part}`;
  const thrice = { times: TIMES, worst: true };
  const frame = (name, address, more = thrice) => ({
    name,
    ...more,
    total,
    submitted,
    url: (made) => `${path(made, "")}?${run}${address(made)}`,
  });
  const page = (name, offset) => ({
    name,
    ...thrice,
    total,
    url: (made) => `${path(made, "-units")}?${run}&limit=${QUEUE_PAGE}&offset=${offset}`,
  });
  const unit = (made) => `${path(made, `-units/${made[1]}`)}?${run}`;
  return [
    frame("first frame of a new process", () => "", { fresh: true, ...thrice }),
    frame("frame", () => ""),
    frame("frame, the last unit", ([, , item, who]) => `&datasetItemId=${item}&annotatorId=${who}`),
    page("first page", 0),
    page("last page", total - QUEUE_PAGE),
    { name: "unit", ...thrice, limit: UNIT_LIMIT, branch, url: unit },
    ...(branch === "reviewable" ? [{ name: "save", ...thrice, save: true, url: unit }] : []),
  ];
}

/**
 * The most seconds to send a review of the official run and to open a settled unit, on either tier
 * (annotation-review-submission A11).
 */
export const SEND_LIMIT = 2;

/**
 * A reviewer settles three of his 20,000 units, one after the other as he is led on, and opens the
 * first of them. A probe inside the back-end container settles three more, because only there can
 * be told how long the task is locked; that is noted and has no limit.
 */
function partsOfSending(runType, limit, more = []) {
  const thrice = { times: TIMES, worst: true };
  const url = (made) =>
    `/api/v1/tasks/${made[0]}/acting-roles/reviewer/review-workspace-units/${made[1]}?runType=${runType}`;
  return [
    { name: "send", ...thrice, ...(limit && { limit }), review: true, url },
    { name: "unit, settled", ...thrice, limit: SEND_LIMIT, branch: "finalized", url },
    { name: "task overview", ...thrice, url: ([task]) => `/api/v1/tasks/${task}/task-overview` },
    ...more.map((part) => ({ ...thrice, ...part })),
    ...Array.from({ length: TIMES }, (_, index) => ({
      name: `locks held, time ${index + 1}`,
      limit: Infinity,
      probe: "locks held",
      script: "review_probe.py",
    })),
  ];
}

/** The most seconds the answers of one item may take alone, on either tier (A-9 there). */
export const ITEM_LIMIT = 20;
/** The most MB the backend may take while it reads the largest answers. */
export const MEMORY_LIMIT = 700;

const reviewList = ([task], part) => `/api/v1/tasks/${task}/acting-roles/reviewer/${part}`;

/**
 * What a reviewer's annotation list reads: both ends of it and of every state that has two pages,
 * and searches that find everything, one unit, nothing and the units of one annotator.
 */
function readsOfAReviewList({ runType, states, byOne }) {
  const total = states.pending + states.disputed + states.finalized;
  const read = (name, { found, last = false, fresh = false, ...query }) => ({
    name: `list, ${name}`,
    fresh,
    times: TIMES,
    worst: true,
    total: found,
    url: (made) => {
      const offset = last ? Math.max(found - PAGE, 0) : 0;
      const asked = new URLSearchParams({ runType, limit: PAGE, offset, ...query });
      return `${reviewList(made, "review-units")}?${asked}`;
    },
  });
  const search = (words) => ({ search: words, timeZone: "Asia/Taipei" });
  return [
    read("first page of a new process", { found: total, fresh: true }),
    read("first page", { found: total }),
    read("last page", { found: total, last: true }),
    ...Object.entries(states).flatMap(([state, found]) => [
      read(`first page, ${state}`, { found, state }),
      ...(found > PAGE ? [read(`last page, ${state}`, { found, state, last: true })] : []),
    ]),
    ...SEARCHES.flatMap(({ name, search: words, found, pages }) =>
      pages.map((last) => {
        const units = Math.min(found, total);
        return read(`${last ? "last" : "first"} page, search ${name}`, {
          found: units,
          last,
          ...search(words),
        });
      }),
    ),
    read("search for one annotator", { found: byOne, ...search("Annotator 9") }),
    read("search for a code", { found: 0, ...search("#") }),
    {
      name: "list, one item alone",
      times: TIMES,
      worst: true,
      limit: ITEM_LIMIT,
      least: 1,
      most: LARGE.most,
      url: (made) => `${reviewList(made, `review-items/${made[2]}`)}?runType=${runType}`,
    },
  ];
}

const PENDING = { pending: 20_000, disputed: 0, finalized: 0 };
const ARBITER = { pending: 9_900, disputed: 1_000, finalized: 10_000 };
const TRIAL = { pending: 60_000, disputed: 0, finalized: 0 };

/** A page whose first items have 20 answers of 5 MiB each, and one of those items alone. */
function readsOfLargeAnswers() {
  const more = { times: TIMES, worst: true, memory: MEMORY_LIMIT };
  const run = "runType=dry_run";
  return [
    {
      name: "list, 20 answers of 5 MiB to an item",
      ...more,
      total: LARGE_UNITS,
      url: (made) => `${reviewList(made, "review-units")}?${run}&limit=${PAGE}`,
    },
    {
      name: "list, one item of 20 answers of 5 MiB",
      ...more,
      limit: ITEM_LIMIT,
      url: (made) => `${reviewList(made, `review-items/${made[2]}`)}?${run}`,
    },
  ];
}
/** Of ten items with 20 answers each every tenth unit is his; the first three items are large. */
const LARGE_UNITS = 20;

/**
 * What a reviewer is told of the whole task: the summary, both ends of the items nobody submitted
 * and the unit to go on with. The numbers have to be right, or the wrong data was measured. The
 * three counts are also timed one by one inside the back-end container; those are only noted.
 */
function readsOfASummary(runType, { units, pending, open, next }) {
  const thrice = { times: TIMES, worst: true };
  const url = (part, more = "") => {
    return (made) => `${reviewList(made, part)}?runType=${runType}${more}`;
  };
  const summary = {
    ...thrice,
    total: MINE,
    summary: [units, pending, open, open === 0 && pending === 0].join("/"),
    url: url("review-summary"),
  };
  const entries = (name, offset) => ({
    name: `entries, ${name}`,
    ...thrice,
    total: open,
    url: url("unsubmitted-items", `&limit=${PAGE}&offset=${offset}`),
  });
  const alone = ["slot counts", "unit counts", "item counts"];
  return [
    { name: "summary of a new process", fresh: true, ...summary },
    { name: "summary", ...summary },
    entries("first page", 0),
    entries("last page", Math.max(open - PAGE, 0)),
    { name: "next unit", ...thrice, total: next, url: url("next-review-unit") },
    ...alone.map((probe, index) => ({
      name: `${probe} alone`,
      limit: Infinity,
      probe,
      ...(index === 0 && { script: "summary_probe.py" }),
    })),
  ];
}

const LEFT = 20;
/** The reads of a later moment: before there are statistics their time is told and not judged. */
const judgedWithStatistics = (state, reads) =>
  state === "new"
    ? reads.map((read) => ({ ...read, held: read.limit, limit: Infinity, noted: !read.probe }))
    : reads;
/** The three moments of a run whose items have so many slots; a tenth of the units is his. */
const summaries = (runType, slots) => ({
  new: () => readsOfASummary(runType, { units: 0, pending: 0, open: MINE, next: 0 }),
  late: (state) => {
    const units = (MINE - LEFT) * slots;
    const numbers = { units, pending: units, open: LEFT, next: units / 10 };
    return judgedWithStatistics(state, readsOfASummary(runType, numbers));
  },
  done: (state) => {
    const numbers = { units: MINE * slots, pending: 0, open: 0, next: 0 };
    return judgedWithStatistics(state, readsOfASummary(runType, numbers));
  },
});
const OF_THE_OFFICIAL_RUN = summaries("official_run", 1);
const OF_A_DRY_RUN = summaries("dry_run", 3);

/** The cases nobody works on after they were loaded: what is there is what is measured. */
const AS_LOADED = new Set([
  "summary-new",
  "summary-late",
  "summary-done",
  "summary-trial-new",
  "summary-trial-late",
  "summary-trial-done",
  "summary-excluded",
  "summary-elsewhere",
  "summary-trial-few",
  "arbitrate",
  "arbitrate-trial",
  "arbitrate-elsewhere",
  "arbitrate-new",
  "arbitrate-done",
  "resolve",
  "resolve-trial",
  "resolve-elsewhere",
  "resolve-wide",
  "next-item",
  "next-item-more",
]);

/** Every case with its reads in a state; the amounts of data are in volume_cases.py. */
export const CASES = {
  official: (state) => readsOfOneTask("official_run", state),
  trial: (state) => readsOfOneTask("dry_run", state),
  tasks: () =>
    [20, 100].map((limit) => ({
      name: `limit ${limit}`,
      total: 100,
      url: () => `/api/v1/annotation-tasks?limit=${limit}`,
    })),
  "own-official": (state) => readsOfAWorkspace("official_run", state),
  "own-trial": (state) => readsOfAWorkspace("dry_run", state),
  content: () => readsOfLargeContents(),
  "prefill-small": () => readsOfAPrefill(),
  prefill: () => readsOfAPrefill(),
  "prefill-shown": () => readsOfAPrefill(SHOWN, { total: 0, shown: 0 }),
  submit: () => partsOfASubmission(),
  dialogue: (state) => partsOfDialogues(state),
  review: () => [
    ...readsOfAReview({ total: 20_000, submitted: 0, branch: "reviewable" }),
    ...readsOfAReviewList({ runType: "official_run", states: PENDING, byOne: 5_000 }),
  ],
  "review-arbiter": () => [
    ...readsOfAReview({ total: 20_900, submitted: 10_100, branch: "arbitration" }),
    ...readsOfAReviewList({ runType: "official_run", states: ARBITER, byOne: 5_000 }),
  ],
  "review-trial": () => readsOfAReviewList({ runType: "dry_run", states: TRIAL, byOne: 15_000 }),
  "review-left": () =>
    readsOfAReviewList({ runType: "official_run", states: PENDING, byOne: 5_000 }),
  "review-large": () => readsOfLargeAnswers(),
  "send-review": () =>
    partsOfSending("official_run", SEND_LIMIT, [
      {
        name: "completing, refused",
        complete: true,
        url: ([task]) => `/api/v1/tasks/${task}/task-cycle-closures`,
      },
    ]),
  "send-review-trial": () => partsOfSending("dry_run"),
  "summary-new": OF_THE_OFFICIAL_RUN.new,
  "summary-late": OF_THE_OFFICIAL_RUN.late,
  "summary-done": OF_THE_OFFICIAL_RUN.done,
  "summary-trial-new": OF_A_DRY_RUN.new,
  "summary-trial-late": OF_A_DRY_RUN.late,
  "summary-trial-done": OF_A_DRY_RUN.done,
  "summary-excluded": () => {
    const units = MINE / 2 - LEFT;
    return readsOfASummary("official_run", { units, pending: units, open: LEFT, next: units / 10 });
  },
  "summary-elsewhere": () => {
    const units = MINE - LEFT;
    return readsOfASummary("official_run", { units, pending: units, open: LEFT, next: units / 10 });
  },
  "summary-trial-few": OF_A_DRY_RUN.late,
  ...arbitrationCases(judgedWithStatistics),
  ...exceptionCases(judgedWithStatistics),
  ...leaderRulingCases(judgedWithStatistics),
  ...nextItemCases,
};

/** What is measured in a browser and not read from a stack. */
const BROWSER_CASES = { [VIEW_CASE]: leaderViewCase };
const readsOf = (name, state) => (CASES[name] ?? BROWSER_CASES[name])(state);

/**
 * Every limit the measurements break; a read that is missing counts as broken.
 *
 * @param {"lite" | "production"} tier
 * @param {Record<string, {state: string, name: string, status: number, seconds: number, total?: number, submitted?: number, turns?: number, marks?: number, bytes: number}[]>} measured
 *   what was read, by case
 * @param {string[]} [cases] the cases that had to be measured
 * @returns {string[]} one line per problem, naming the case and the read; empty when all is well
 */
export function judge(tier, measured, cases = Object.keys(CASES)) {
  return cases.flatMap((name) =>
    STATES[tier].flatMap((state) =>
      readsOf(name, state).flatMap((expected) => {
        const what = `${name} (${state}), ${expected.name}`;
        const limit = expected.limit ?? LIMITS[tier];
        const read = (measured[name] ?? []).find(
          (one) => one.state === state && one.name === expected.name,
        );
        if (read === undefined || !Number.isFinite(read.seconds)) return [`${what}: not measured`];
        if (read.status !== 200) return [`${what}: answered ${read.status}`];
        const { among = [expected.total] } = expected;
        if (!among.includes(read.total))
          return [`${what}: ${read.total} rows, expected ${among.join(" or ")}`];
        const left = [expected.exceptions].flat();
        if (!left.includes(read.exceptions))
          return [`${what}: ${read.exceptions} left, expected ${left.join(" or ")}`];
        if (read.submitted !== expected.submitted)
          return [`${what}: ${read.submitted} submitted, expected ${expected.submitted}`];
        if (read.shown !== expected.shown)
          return [`${what}: ${read.shown} triples shown, expected ${expected.shown}`];
        if (read.turns !== expected.turns)
          return [`${what}: ${read.turns} turns, expected ${expected.turns}`];
        if (expected.marks !== undefined && read.marks !== expected.marks)
          return [`${what}: ${read.marks} marks, expected ${expected.marks}`];
        if (read.branch !== expected.branch)
          return [`${what}: branch ${read.branch}, expected ${expected.branch}`];
        if (read.summary !== expected.summary)
          return [`${what}: ${read.summary}, expected ${expected.summary}`];
        const { least, most } = expected;
        if (most !== undefined && !(read.bytes >= least && read.bytes <= most))
          return [`${what}: ${read.bytes} bytes, expected ${least} to ${most}`];
        if (expected.memory !== undefined && !(read.memory <= expected.memory))
          return [`${what}: ${read.memory} MB, limit ${expected.memory} MB`];
        if (read.seconds > limit)
          return [`${what}: ${secondsOf(read.seconds, limit)} s, limit ${limit} s`];
        return [];
      }),
    ),
  );
}

/** Seconds as they are told: a limit of a tenth needs more digits than one of some seconds. */
function secondsOf(seconds, limit) {
  return seconds.toFixed(limit <= 0.1 ? 3 : 2);
}

/** The reads that are not judged without statistics and took longer than what holds with them. */
export function notes(tier, measured, cases) {
  return cases.flatMap((name) =>
    STATES[tier].flatMap((state) => {
      const noted = readsOf(name, state).filter((read) => read.noted);
      return (measured[name] ?? [])
        .filter((one) => one.state === state)
        .map((one) => ({ ...one, expected: noted.find((read) => read.name === one.name) }))
        .filter(({ expected }) => expected !== undefined)
        .map((one) => ({ ...one, limit: one.expected.held ?? LIMITS[tier] }))
        .filter(({ seconds, limit }) => seconds > limit)
        .map(({ name: read, seconds, limit }) => {
          const over = `over the ${limit} s that hold with them; a known limit`;
          return `${name} (${state}), ${read}: ${seconds.toFixed(2)} s without statistics, ${over}`;
        });
    }),
  );
}

/** Prints the verdict and returns the exit code: 0 only when there is no problem. */
export function report(problems, cases) {
  for (const problem of problems) console.log(`FAIL: ${problem}`);
  if (problems.length === 0) console.log(`OK: every limit holds (${cases.join(", ")})`);
  return problems.length === 0 ? 0 : 1;
}

/** Loads a case for the account, or with "records" the work on it; returns what `url` takes. */
function load(stack, name, email) {
  return runModule(stack, "annotation_volume", name, email);
}

/** Runs a module of the tests' support beside the back end; returns the JSON it prints last. */
function runModule(stack, module, ...args) {
  const output = stack.compose([
    "run",
    "--rm",
    "--no-deps",
    "-T",
    "--volume",
    `${join(ROOT, "backend/tests")}:/measure/tests:ro`,
    "--env",
    "PYTHONPATH=/measure:/app",
    "migrate",
    "python",
    "-m",
    `tests.support.${module}`,
    ...args,
  ]);
  return JSON.parse(output.trim().split("\n").at(-1));
}

/** Sends SQL to the database container as its owner. */
function sql(stack, statements) {
  const psql = 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"';
  return stack.compose(["exec", "-T", "db", "sh", "-c", psql], statements);
}

/** Starts the backend process anew and waits until it is healthy. */
function restart(stack) {
  stack.compose(["restart", "backend"]);
  stack.compose(["up", "--no-recreate", "--wait", "--wait-timeout", "300"]);
}

const PART = '{"text":"","position":null}';
const GIVEN = `{"first":${PART},"relation":${PART},"second":${PART},"relationType":null}`;
const WRITTEN = '{"e1":"","rel":"","e2":""}';

const sameAs = (items, whole) => items.filter((item) => JSON.stringify(item) === whole).length;

/**
 * How many whole triples a question starts with, as `total`, and how many its reference shows, as
 * `shown`; each only when the question has one. A triple with a part missing does not count.
 */
export function triplesOf({ fields = [], prefills = [] }) {
  const reference = fields.find(({ role }) => role === "evidence");
  return {
    ...(prefills.length > 0 && { total: sameAs(prefills[0].value.value, GIVEN) }),
    ...(reference && { shown: sameAs(JSON.parse(reference.text), WRITTEN) }),
  };
}

/** How many turns a question has and how many marks its stored answer; each only when it can. */
function turnsOf({ fields = [], answer }) {
  const talk = fields.find(({ turns }) => Array.isArray(turns));
  if (talk === undefined) return {};
  return { turns: talk.turns.length, marks: answer.outputs?.[0].value?.spans?.length ?? 0 };
}

/** The middle of some rounds by their seconds, with the longest; one that failed is the result. */
export function ofRounds(rounds) {
  const failed = rounds.find(({ status }) => status !== 200);
  if (failed !== undefined) return failed;
  const sorted = rounds.toSorted((one, other) => one.seconds - other.seconds);
  return { ...sorted[(sorted.length - 1) / 2], longest: sorted.at(-1).seconds };
}

/** The longest of some rounds; one that failed is the result. */
export function worstOf(rounds) {
  const failed = rounds.find(({ status }) => status !== 200);
  if (failed !== undefined) return failed;
  const longest = rounds.toSorted((one, other) => one.seconds - other.seconds).at(-1);
  return { ...longest, longest: longest.seconds };
}

/** Saves decisions on the unit at `url`, others each time, and returns the seconds of that alone. */
async function saveOnce(stack, headers, url, round) {
  const all = { ...headers, "Content-Type": "application/json", Connection: "close" };
  const read = await fetch(`${stack.base}${url}`, { headers: all });
  const { data } = await read.json();
  const [{ outputType, answerMark }] = data.answer.outputs;
  const decision = { outputType, answerMark, decision: "bypass", edited: false };
  const reason = `made up ${data.draft.revision} ${round}`;
  const started = performance.now();
  const response = await fetch(`${stack.base}${url.replace("?", "/review-draft?")}`, {
    method: "PUT",
    headers: all,
    body: JSON.stringify({
      revision: data.draft.revision,
      decisions: [{ ...decision, reason }],
    }),
  });
  await response.arrayBuffer();
  return { status: response.status, seconds: (performance.now() - started) / 1_000 };
}

/**
 * Settles the unit the reviewer was led to, `made[1]` at first, and returns the seconds of sending
 * alone. `made.next` is the unit to go on with.
 */
async function reviewOnce(stack, headers, url, made) {
  const all = { ...headers, "Content-Type": "application/json", Connection: "close" };
  const here = url.replace(made[1], made.next ?? made[1]);
  const read = await fetch(`${stack.base}${here}`, { headers: all });
  const { data } = await read.json();
  const outputs = data.answer.outputs.map(({ outputType, value, bypassed, bypassReason }) => ({
    ...{ outputType, value, bypassed, bypassReason },
    ...{ decision: "accept", reason: "" },
  }));
  const body = JSON.stringify({
    answerRevision: data.answer.revision,
    reviewRevision: data.reviewRevision,
    startedAt: new Date().toISOString(),
    leadTimeMs: 0,
    outputs,
  });
  const started = performance.now();
  const response = await fetch(`${stack.base}${here.replace("?", "/review-submission?")}`, {
    method: "PUT",
    headers: all,
    body,
  });
  const text = await response.text();
  const seconds = (performance.now() - started) / 1_000;
  if (response.status !== 200) return { status: response.status, seconds };
  const sent = JSON.parse(text).data;
  if (sent.state !== "finalized") throw new Error(`a review left its unit ${sent.state}`);
  made.next = sent.actionable.next.unitId;
  return { status: 200, seconds };
}

/** The status to judge completing by: it was measured when it was refused for what is left. */
export function countedOf(status, body) {
  return status === 400 && body?.code === "TASK_CLOSURE_INVALID" ? 200 : status;
}

/** Asks for the task to be completed while units are waiting: all is counted, nothing changes. */
async function completeOnce(stack, headers, url) {
  const started = performance.now();
  const response = await fetch(`${stack.base}${url}`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json", Connection: "close" },
    body: JSON.stringify({ kind: "completed", cycleNo: 1, roundNo: 1, reason: "" }),
  });
  const body = await response.json().catch(() => null);
  const seconds = (performance.now() - started) / 1_000;
  return { status: countedOf(response.status, body), seconds };
}

/** Submits marks to the item at `url` and returns the status and the seconds of that alone. */
async function sendOnce(stack, headers, url, spans) {
  const all = { ...headers, "Content-Type": "application/json", Connection: "close" };
  const read = await fetch(`${stack.base}${url}`, { headers: all });
  const { data } = await read.json();
  const body = JSON.stringify({
    revision: data.answer.revision,
    startedAt: new Date().toISOString(),
    leadTimeMs: 0,
    outputs: [
      { outputType: "sequence_tagging", value: { spans }, bypassed: false, bypassReason: "" },
    ],
  });
  const started = performance.now();
  const response = await fetch(`${stack.base}${url.replace("?", "/annotation-submission?")}`, {
    method: "PUT",
    headers: all,
    body,
  });
  await response.arrayBuffer();
  const seconds = (performance.now() - started) / 1_000;
  return { status: response.status, seconds };
}

/** The units, the pending ones, the items nobody submitted and "completed" of a summary. */
export function summaryOf(data) {
  if (data.coverageRate === undefined) return undefined;
  const { unitCount, pendingCount, unsubmittedItemCount, isCompleted } = data;
  return [unitCount, pendingCount, unsubmittedItemCount, isCompleted].join("/");
}

async function readOnce(stack, headers, url) {
  const started = performance.now();
  // A kept connection would lead to the stack of the case before, which is gone.
  const response = await fetch(`${stack.base}${url}`, {
    headers: { ...headers, Connection: "close" },
  });
  const body = await response.text();
  const seconds = (performance.now() - started) / 1_000;
  if (response.status !== 200) return { status: response.status, seconds };
  const { data } = JSON.parse(body);
  return {
    status: 200,
    seconds,
    total:
      data.total ?? data.itemCount ?? data.unitCount ?? data.actionable?.count ?? data.pendingCount,
    summary: summaryOf(data),
    ...triplesOf(data),
    ...turnsOf(data),
    submitted: data.submittedCount,
    exceptions: data.reviewAssignments?.exceptionsPending,
    branch: data.branch,
    bytes: Buffer.byteLength(body),
  };
}

/** What PostgreSQL is told before anything is measured. */
export function settingsOf(keptPlans) {
  const plans = keptPlans ? "ALTER SYSTEM SET plan_cache_mode = 'force_generic_plan';\n" : "";
  return `ALTER SYSTEM SET autovacuum = off;\n${plans}SELECT pg_reload_conf();\n`;
}

async function measureCase(stack, name, keptPlans) {
  const headers = await stack.signIn();
  const email = stack.emailOf(stack.accounts);
  const production = stack.tier === "production";
  if (name === "recount")
    return production
      ? recount(
          () => load(stack, name, email),
          () => runModule(stack, "recount_check"),
        )
      : [];
  if (production) sql(stack, settingsOf(keptPlans));
  const tasks = load(stack, name, email);
  const reads = [];
  if (production) await readAll(stack, name, headers, tasks, reads, "new");
  if (!AS_LOADED.has(name)) load(stack, "records", email);
  if (production) sql(stack, "ANALYZE;\n");
  await readAll(stack, name, headers, tasks, reads, "worked");
  return reads;
}

/** Runs a probe inside the back-end container, which submits once; the seconds of each part. */
function submitOnce(stack, script = "submission_probe.py", args = []) {
  const output = stack.compose(
    ["exec", "-T", "backend", "python", "-", ...args],
    readFileSync(join(ROOT, "backend/tests/support", script), "utf8"),
  );
  return JSON.parse(output.trim().split("\n").at(-1));
}

/** Does a read as often as it says; one of a new process gets a new process each time. */
export async function roundsOf({ fresh, times = 1 }, renew, read) {
  const rounds = [];
  for (let round = 0; round < times; round += 1) {
    if (fresh) renew();
    rounds.push(await read(round));
  }
  return rounds;
}

/** Does every read of a case in one state and adds the results to `reads`. */
async function readAll(stack, name, headers, tasks, reads, state) {
  let parts;
  for (const part of CASES[name](state)) {
    const { name: read, url, probe, script, times = 1, worst } = part;
    const { send, save, review, complete, rule, exception, leads } = part;
    const load1 = loadavg()[0];
    stack.resetMemory();
    if (probe === "next item" || script) parts = submitOnce(stack, script, part.args);
    const renew = () => {
      restart(stack);
      stack.resetMemory();
    };
    const once = (round) => {
      if (send) return sendOnce(stack, headers, url(tasks), send(round));
      if (exception) return exceptionOnce(stack, headers, url(tasks), tasks, exception);
      if (leads) return leaderRuleOnce(stack, headers, url(tasks), tasks, leads, round);
      if (rule) return ruleOnce(stack, headers, url(tasks), rule);
      if (complete) return completeOnce(stack, headers, url(tasks));
      if (review) return reviewOnce(stack, headers, url(tasks), tasks);
      if (save) return saveOnce(stack, headers, url(tasks), round);
      return readOnce(stack, headers, url(tasks));
    };
    if (part.counting) {
      const seconds = countingTime(sql(stack, part.counting));
      reads.push({ state, name: read, status: 200, memory: 0, bytes: 0, seconds });
      console.log(
        `| ${[name, state, read, 200, "-", "-", seconds.toFixed(3), "-", "-"].join(" | ")} |`,
      );
      continue;
    }
    const rounds = probe ? [] : await roundsOf(part, renew, once);
    const found = probe
      ? { status: 200, seconds: parts[probe] }
      : (worst ? worstOf : ofRounds)(rounds);
    const memory = Number(stack.memoryMb().toFixed(0));
    reads.push({ state, name: read, memory, ...found });
    const { status, seconds, longest, total, turns, bytes } = reads.at(-1);
    const time =
      times > 1
        ? `${seconds.toFixed(2)} (longest ${longest?.toFixed(2)})`
        : seconds.toFixed(probe ? 3 : 2);
    const cells = [name, state, read, status, total ?? turns ?? "-", bytes ?? "-", time];
    console.log(`| ${[...cells, memory, load1.toFixed(1)].join(" | ")} |`);
  }
}

function usage(message) {
  console.error(
    `${message}\nusage: node scripts/measure-annotation-reads.mjs --compose <${Object.keys(TIERS).join("|")}> [--only ${Object.keys(CASES).join(",")}] [--port 18260] [--kept-plans]`,
  );
  return 2;
}

async function main(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        compose: { type: "string" },
        only: { type: "string", default: Object.keys(CASES).join(",") },
        port: { type: "string", default: "18260" },
        "kept-plans": { type: "boolean", default: false },
      },
    }));
  } catch (error) {
    return usage(error.message);
  }
  const tier = TIERS[values.compose];
  const chosen = values.only.split(",");
  if (tier === undefined) return usage("--compose names no orchestration file of this repository");
  if (!chosen.every((name) => Object.hasOwn({ ...CASES, ...BROWSER_CASES }, name)))
    return usage("--only names an unknown case");
  if (!/^\d+$/.test(values.port)) return usage("--port is not a number");
  const keptPlans = values["kept-plans"];
  if (keptPlans && tier !== "production") return usage("--kept-plans is for PostgreSQL only");

  const dir = mkdtempSync(join(tmpdir(), "measure-annotation-reads-"));
  const stack = new Stack(values.compose, tier, Number(values.port), dir, {
    name: "ls-measure-reads",
    subnet: "10.77.248",
  });
  const measured = {};
  const interrupted = () => {
    stack.down();
    stack.removeImages();
    rmSync(dir, { recursive: true, force: true });
    process.exit(3);
  };
  process.on("SIGINT", interrupted);
  process.on("SIGTERM", interrupted);
  console.log(`${tier}: ${values.compose}, backend with 2 CPUs and 1 GB, on ${cpus().length} CPUs`);
  console.log(
    "| case | state | read | status | rows | bytes | seconds | memory MB | load average |",
  );
  console.log("| :-- | :-- | :-- | --: | --: | --: | --: | --: | --: |");
  try {
    for (const name of chosen) {
      if (name === VIEW_CASE) {
        const found = await measureTheView();
        const { busy, heap, kept } = found;
        console.log(`${name}: longest task ${busy.toFixed(2)} s, heap ${heap} MB, ${kept} kept`);
        measured[name] = readsOfTheView(found, STATES[tier]);
        continue;
      }
      stack.up();
      measured[name] = await measureCase(stack, name, keptPlans);
      stack.down();
    }
  } catch (error) {
    console.error(`the measuring failed: ${error.message}`, error.cause ?? "");
    return 3;
  } finally {
    stack.down();
    stack.removeImages();
    rmSync(dir, { recursive: true, force: true });
  }
  for (const note of notes(tier, measured, chosen)) console.log(`NOTE: ${note}`);
  return report(judge(tier, measured, chosen), chosen);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main(process.argv.slice(2));
