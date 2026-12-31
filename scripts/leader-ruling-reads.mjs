// leader-ruling-reads.mjs — what measure-annotation-reads.mjs measures of a project leader's
// rulings (#1259; leader-rulings system-design, "花多少"): 200,000 units, 20,000 of them in dispute
// and open to him, because nobody arbitrates or because the two who do are parties to each, and
// six units of 500 items; and a pool of 20,998 items. Everything may take 2 s. Only a ruling in a
// dry run, which looks whether the round is over, has the limit of a read, and is not held to it
// without statistics (#1479 Q7).

import { rulingOf } from "./arbitration-reads.mjs";

/** The most seconds anything may take, but for what counts the slots of a dry run. */
export const LEADER_LIMIT = 2;

const TIMES = 3;
const PAGE = 100;
/** How many units wait for him. */
export const OPEN = 20_000;
/** How many rulings the state "new" leaves behind: three large units, and three twice. */
const RULED_BEFORE = 3 * TIMES;
/** 19,998 units with one item and two with 500, all of them left to him. */
export const POOL = 19_998 + 1_000;

const at = ([task], part, query) =>
  `/api/v1/tasks/${task}/acting-roles/project_leader/${part}?${query}`;
const thrice = { times: TIMES, worst: true, limit: LEADER_LIMIT };

/** What a project leader reads of a run nobody can arbitrate, and his rulings on it. */
function ofARun(runType, counting, state) {
  const run = `runType=${runType}`;
  const later = OPEN - RULED_BEFORE;
  const unit = (id) => (made) => at(made, `leader-rulings/${id(made)}`, run);
  // The loader gives the last unit in dispute second, and six large ones from the fifth
  // on: three for each state, because a unit is ruled on only once.
  const small = unit((made) => made[1]);
  const first = state === "worked" ? 4 + TIMES : 4;
  const theirs = Array.from({ length: TIMES }, (_, index) => first + index);
  const large = unit((made) => made[first]);
  const page = (name, offset) => ({
    name: `units that wait, ${name}`,
    ...thrice,
    among: [OPEN, later],
    url: (made) => `${at(made, "leader-rulings", run)}&limit=${PAGE}&offset=${offset}`,
  });
  return [
    page("first page", 0),
    page("last page", later - PAGE),
    { name: "one unit", ...thrice, url: small },
    { name: "one unit of 500 items", ...thrice, url: large },
    {
      name: "task overview",
      times: TIMES,
      worst: true,
      ...counting,
      url: ([task]) => `/api/v1/tasks/${task}/task-overview`,
    },
    { name: "rule", times: TIMES, worst: true, ...counting, leads: "next", url: small },
    {
      name: "rule on 500 items",
      times: TIMES,
      worst: true,
      ...counting,
      leads: theirs,
      url: large,
    },
    ...Array.from({ length: TIMES }, (_, index) => ({
      name: `locks held, time ${index + 1}`,
      limit: Infinity,
      probe: "locks held",
      script: "leader_ruling_probe.py",
    })),
  ];
}

/** The pages of the exception pool in the task's detail. */
function ofThePool() {
  const page = (name, offset) => ({
    name: `the pool, ${name}`,
    ...thrice,
    total: POOL,
    url: (made) =>
      `${at(made, "final-exceptions", "runType=official_run")}&limit=${PAGE}&offset=${offset}`,
  });
  return [page("first page", 0), page("last page", POOL - PAGE)];
}

/**
 * The cases, by name; `judged` lets a read of a dry run go unjudged without statistics.
 *
 * @param {(state: string, reads: object[]) => object[]} judged
 */
export function leaderRulingCases(judged) {
  const official = { limit: LEADER_LIMIT };
  const run = (runType, counting) => (state) =>
    ofARun(runType, counting, state).flatMap((read) =>
      read.slots ? judged(state, [read]) : [read],
    );
  return {
    leader: run("official_run", official),
    "leader-trial": run("dry_run", { slots: true }),
    "leader-two": run("official_run", official),
    "leader-pool": ofThePool,
  };
}

/**
 * Rules on the first small unit ("next"), or on the one whose place among `made` stands at `round`
 * in `which`; returns the seconds of that alone.
 */
export async function leaderRuleOnce(stack, headers, url, made, which, round = 0) {
  const all = { ...headers, "Content-Type": "application/json", Connection: "close" };
  const read = async (path) => {
    const response = await fetch(`${stack.base}${path}`, { headers: all });
    if (response.status !== 200) throw new Error(`${path} answered ${response.status}`);
    return (await response.json()).data;
  };
  let unit = which === "next" ? undefined : made[which[round]];
  if (which === "next") {
    const { items } = await read(url.replace(/leader-rulings\/[^?]+/, "leader-rulings"));
    const row = items.find(({ unitId }) => !made.slice(4).includes(unitId));
    if (row === undefined) throw new Error("no unit waits for a ruling");
    unit = row.unitId;
  }
  const here = url.replace(/(leader-rulings\/)[^?]+/, `$1${unit}`);
  const body = JSON.stringify(rulingOf(await read(here)));
  const started = performance.now();
  const response = await fetch(`${stack.base}${here.replace("?", "/leader-ruling?")}`, {
    method: "PUT",
    headers: all,
    body,
  });
  const text = await response.text();
  const seconds = (performance.now() - started) / 1_000;
  if (response.status === 200 && JSON.parse(text).data.state !== "finalized")
    throw new Error("a ruling left its unit in dispute");
  return { status: response.status, seconds };
}
