// exception-reads.mjs — what measure-annotation-reads.mjs measures of the exception pool (#1517;
// final-exceptions system-design, "花多少"): 200,000 units, 20,000 of which an arbiter took neither
// side of and half of those resolved, and two units of 500 items. Everything may take 2 s, also an
// answer of the leader's own that resolves 500 items at once. Only a resolution in a dry run, which
// looks whether the round is over, has the limit of a read, and is not held to it without
// statistics (#1479 Q7).

/** The most seconds anything may take, but for what counts the slots of a dry run. */
export const EXCEPTION_LIMIT = 2;

const TIMES = 3;
const PAGE = 100;
/** 19,998 units with one item and two with 500, without the 10,000 that are resolved. */
export const LEFT = 19_998 + 1_000 - 10_000;
/** What the state "new" takes from it: three through the entry, three by the probe, a large unit. */
const resolvedBefore = (runType) => 2 * TIMES + (runType === "official_run" ? 500 : 0);
/** The first item of a hundred units that have 500 each stands behind forty small ones. */
const WIDE_FROM = 40;

const at = ([task], part, query) =>
  `/api/v1/tasks/${task}/acting-roles/project_leader/${part}?${query}`;

/** What a project leader reads of a run and what he resolves in it. */
function ofARun(runType, counting, state) {
  const thrice = { times: TIMES, worst: true, limit: EXCEPTION_LIMIT };
  const run = `runType=${runType}`;
  const later = LEFT - resolvedBefore(runType);
  const items = (made) => at(made, "exception-items", run);
  // The loader gives the large units from the fifth place on; each state has one of its own.
  const large = (made) => made[state === "worked" ? 5 : 4];
  const page = (name, offset) => ({
    name: `exceptions, ${name}`,
    ...thrice,
    among: [LEFT, later],
    url: (made) => `${items(made)}&limit=${PAGE}&offset=${offset}`,
  });
  return [
    {
      name: "frame, the first one to open",
      ...thrice,
      among: [LEFT, later],
      url: (made) => at(made, "exception-workspace", run),
    },
    page("first page", 0),
    page("last page", later - PAGE),
    { name: "one exception", ...thrice, exception: {}, url: items },
    { name: "one exception of 500 items", ...thrice, exception: { unit: large }, url: items },
    {
      name: "the pools",
      ...thrice,
      exceptions: [LEFT, later],
      url: ([task]) => `/api/v1/tasks/${task}/task-member-overview`,
    },
    {
      name: "task overview",
      times: TIMES,
      worst: true,
      ...counting,
      url: ([task]) => `/api/v1/tasks/${task}/task-overview`,
    },
    { name: "resolve", times: TIMES, worst: true, ...counting, exception: { send: 1 }, url: items },
    // An answer of his own is only taken in the official run.
    ...(runType === "official_run"
      ? [
          {
            name: "resolve 500 items at once",
            limit: EXCEPTION_LIMIT,
            exception: { unit: large, send: 500 },
            url: items,
          },
        ]
      : []),
    ...Array.from({ length: TIMES }, (_, index) => ({
      name: `locks held, time ${index + 1}`,
      limit: Infinity,
      probe: "locks held",
      script: "exception_probe.py",
    })),
  ];
}

/**
 * The cases, by name; `judged` lets a read of a dry run go unjudged without statistics.
 *
 * @param {(state: string, reads: object[]) => object[]} judged
 */
export function exceptionCases(judged) {
  const official = { limit: EXCEPTION_LIMIT };
  const run = (runType, counting) => (state) =>
    ofARun(runType, counting, state).flatMap((read) =>
      read.slots ? judged(state, [read]) : [read],
    );
  return {
    resolve: run("official_run", official),
    "resolve-trial": run("dry_run", { slots: true }),
    "resolve-elsewhere": run("official_run", official),
    "resolve-wide": () => [
      {
        name: "exceptions, a page of 100 units with 500 items each",
        times: TIMES,
        worst: true,
        limit: EXCEPTION_LIMIT,
        total: 1_000,
        url: (made) =>
          `${at(made, "exception-items", "runType=official_run")}&limit=${PAGE}&offset=${WIDE_FROM}`,
      },
    ],
  };
}

/** The decision on an item: the annotator's side, or an answer of his own for 500 items. */
export function resolutionOf(data, count, now = new Date()) {
  const [own] = data.answer;
  const [first] = own.value.spans ?? [];
  return {
    resolutionRevision: data.resolutionRevision,
    action: count > 1 ? "custom" : "annotator",
    reason: "",
    customAnswer: count > 1 ? { value: { spans: [first] }, bypassed: false } : null,
    startedAt: now.toISOString(),
    leadTimeMs: 0,
  };
}

/**
 * Reads an exception, the first of the list or of a unit, or resolves it; returns the seconds of
 * that alone.
 */
export async function exceptionOnce(stack, headers, url, made, { unit, send }) {
  const all = { ...headers, "Content-Type": "application/json", Connection: "close" };
  const ask = async (path, more = {}) => {
    const started = performance.now();
    const response = await fetch(`${stack.base}${path}`, { headers: all, ...more });
    const text = await response.text();
    const seconds = (performance.now() - started) / 1_000;
    if (response.status !== 200) throw new Error(`${path} answered ${response.status}`);
    return { seconds, data: JSON.parse(text).data };
  };
  const wanted = unit
    ? ({ unitId }) => unitId === unit(made)
    : ({ unitId }) => !made.slice(4).includes(unitId);
  // The second large unit stands behind the 500 items of the first one.
  let page;
  let row;
  for (let offset = 0; row === undefined; offset += PAGE) {
    ({ data: page } = await ask(`${url}&limit=${PAGE}&offset=${offset}`));
    if (page.items.length === 0) throw new Error("the exception to measure is not in the list");
    row = page.items.find(wanted);
  }
  const here = url.replace("exception-items", `exception-items/${row.exceptionId}`);
  const { seconds, data } = await ask(here);
  if (!send) return { status: 200, seconds };
  const sent = await ask(here.replace("?", "/exception-resolution?"), {
    method: "PUT",
    body: JSON.stringify(resolutionOf(data, send)),
  });
  const resolved = page.total - sent.data.pendingCount;
  if (resolved !== send) throw new Error(`${resolved} items were resolved, not ${send}`);
  return { status: 200, seconds: sent.seconds };
}
