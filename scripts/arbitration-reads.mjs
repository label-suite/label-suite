// arbitration-reads.mjs — what measure-annotation-reads.mjs measures of ruling on disputes (#1350;
// annotation-arbitration system-design, "花多少"): 200,000 units with 20,000 in dispute, 2,000
// items left to the project leader and units of 500 items. Everything about the official run may
// take 2 s, and what counts the slots of a dry run, a ruling because it looks whether the round is
// over, as long as a read. Only that is not held to it without statistics (#1479 Q7).

/** The most seconds anything may take, but for what counts the slots of a dry run. */
export const ARBITRATION_LIMIT = 2;

const TIMES = 3;
const PAGE = 100;
/** How many rulings the state "new" leaves behind: one large unit, and three twice. */
const RULED_BEFORE = 1 + 2 * TIMES;

const at = ([task], part, query) => `/api/v1/tasks/${task}/acting-roles/reviewer/${part}?${query}`;

/** What an arbiter who also leads the task reads of a run, with the numbers that have to be right. */
function reads(runType, { units, next, exceptions }, counting) {
  const thrice = { times: TIMES, worst: true, limit: ARBITRATION_LIMIT };
  const run = `runType=${runType}`;
  const page = (name, offset) => ({
    name: `list, ${name}`,
    ...thrice,
    total: units,
    url: (made) => at(made, "review-units", `${run}&limit=${PAGE}&offset=${offset}`),
  });
  return [
    {
      name: "next unit",
      ...thrice,
      ...next,
      url: (made) => at(made, "next-review-unit", run),
    },
    page("first page", 0),
    page("last page", Math.max(units - PAGE, 0)),
    {
      name: "first page of the left column",
      ...thrice,
      total: units,
      url: (made) => at(made, "review-workspace-units", `${run}&limit=50&offset=0`),
    },
    {
      name: "the pools",
      ...thrice,
      exceptions,
      url: ([task]) => `/api/v1/tasks/${task}/task-member-overview`,
    },
    { name: "task overview", times: TIMES, worst: true, ...counting, url: overview },
  ];
}
const overview = ([task]) => `/api/v1/tasks/${task}/task-overview`;

/** Opening units and ruling on them. */
function rulings(runType, counting, state) {
  const thrice = { times: TIMES, worst: true };
  const run = `runType=${runType}`;
  const unit = (id) => (made) => at(made, `review-workspace-units/${id(made)}`, run);
  // The loader gives the last unit in dispute second, and two large ones from the fifth on.
  const small = unit((made) => made[1]);
  const large = unit((made) => made[state === "worked" ? 5 : 4]);
  const opened = { ...thrice, limit: ARBITRATION_LIMIT };
  return [
    { name: "unit in dispute", ...opened, branch: "arbitration", url: small },
    { name: "unit of 500 items", ...opened, branch: "arbitration", url: large },
    { name: "rule", ...thrice, ...counting, rule: "next", url: small },
    { name: "rule on 500 items", ...counting, rule: "this", url: large },
    { name: "settled unit of 500 items", ...opened, branch: "finalized", url: large },
    ...Array.from({ length: TIMES }, (_, index) => ({
      name: `locks held, time ${index + 1}`,
      limit: Infinity,
      probe: "locks held",
      script: "arbitration_probe.py",
    })),
  ];
}

/**
 * The cases, by name. Everything is held to its limit with and without statistics, but what counts
 * the slots of a dry run somebody has worked on: that is only told without them (`judged`).
 *
 * @param {(state: string, reads: object[]) => object[]} judged
 */
export function arbitrationCases(judged) {
  const official = { limit: ARBITRATION_LIMIT };
  const disputes = (runType, counting) => (state) => {
    const open = 16_200;
    const numbers = {
      units: 20_000,
      next: { among: [open, open - RULED_BEFORE] },
      exceptions: 2_000,
    };
    const all = [...reads(runType, numbers, counting), ...rulings(runType, counting, state)];
    return all.flatMap((read) => (read.slots ? judged(state, [read]) : [read]));
  };
  const quiet = (units) =>
    reads("official_run", { units, next: { total: 0 }, exceptions: 0 }, official);
  return {
    arbitrate: disputes("official_run", official),
    "arbitrate-trial": disputes("dry_run", { slots: true }),
    "arbitrate-elsewhere": disputes("official_run", official),
    "arbitrate-new": () => quiet(0),
    "arbitrate-done": () => quiet(38_000),
  };
}

/** The ruling that takes the reviewer's side in everything that is in dispute in a unit. */
export function rulingOf(data, now = new Date()) {
  return {
    reviewRevision: data.reviewRevision,
    startedAt: now.toISOString(),
    leadTimeMs: 0,
    items: data.arbitration.items.map(({ outputType, itemKey }) => ({
      ...{ outputType, itemKey, choice: "reviewer", reason: "" },
    })),
  };
}

/** Rules on the unit at `url`, or on the next one, and returns the seconds of that alone. */
export async function ruleOnce(stack, headers, url, which) {
  const all = { ...headers, "Content-Type": "application/json", Connection: "close" };
  const read = async (path) => {
    const response = await fetch(`${stack.base}${path}`, { headers: all });
    if (response.status !== 200) throw new Error(`${path} answered ${response.status}`);
    return (await response.json()).data;
  };
  let here = url;
  if (which === "next") {
    const { actionable } = await read(
      url.replace(/review-workspace-units\/[^?]+/, "next-review-unit"),
    );
    here = url.replace(/(review-workspace-units\/)[^?]+/, `$1${actionable.next.unitId}`);
  }
  const body = JSON.stringify(rulingOf(await read(here)));
  const started = performance.now();
  const response = await fetch(`${stack.base}${here.replace("?", "/review-arbitration?")}`, {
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
