// next-item-reads.mjs — what measure-annotation-reads.mjs measures of finding the next item among
// 200,000 that many annotators share (#1483; next-item-lookup, clarification Q2). With 4,000 items
// each of fifty may wait 0.1 s, from the call to the answer and in a new process, so building and
// compiling the statements counts; with 10,000 each it is only written down. Either is measured for
// somebody whose last item is left, for one who has just begun and for one who has the second half
// left; also while PostgreSQL has no statistics. What the database takes of it is told beside it.
//
// The case "recount" shows that PostgreSQL counts a table of 200,000 again once more than one
// percent of it has changed, and would not without the setting; it waits for that, up to six
// minutes. Both are of PostgreSQL alone, so SQLite has nothing to measure there.

/** The most seconds until the next item is found, on either tier (annotation-submission). */
export const SHARED_LIMIT = 0.1;
/** The most seconds until PostgreSQL has counted: three times its nap and some to spare. */
export const RECOUNT_LIMIT = 200;

const TIMES = 3;
/** Whose turn it is by the place of his first item, as tests/support/shared_run.py deals them. */
const WHOSE = { "the last one left": 1, "all but the first left": 2, "the second half left": 3 };
const TABLES = "task_annotation_assignment, annotation_record, annotation_review_unit";

function ofAShare(limit, state) {
  const searches = Object.entries(WHOSE).flatMap(([left, place]) =>
    Array.from({ length: TIMES }, (_, index) => `${left}, time ${index + 1}`).flatMap((which) => [
      { name: `next item, ${which}`, limit, probe: "next item", args: [String(place)] },
      { name: `the database's part, ${which}`, limit: Infinity, probe: "next item, database" },
    ]),
  );
  // Counting them ends the state without statistics, so it comes last there.
  const counted = {
    name: "counting the three tables",
    limit: Infinity,
    counting: `\\timing on\nANALYZE ${TABLES};\n`,
  };
  return state === "new" ? [...searches, counted] : searches;
}

/** The cases, by name. Only PostgreSQL has the state "new". */
export const nextItemCases = {
  "next-item": (state) => ofAShare(SHARED_LIMIT, state),
  "next-item-more": (state) => ofAShare(Infinity, state),
  recount: (state) =>
    state === "new"
      ? [
          { name: "counted again after 3,000 rows", limit: RECOUNT_LIMIT },
          { name: "waited for nothing without the setting", limit: RECOUNT_LIMIT },
        ]
      : [],
};

/** The seconds psql says a statement took. */
export function countingTime(output) {
  const [, milliseconds] = /^Time: ([\d.]+) ms/m.exec(output) ?? [];
  if (milliseconds === undefined) throw new Error("psql did not say how long counting took");
  return Number(milliseconds) / 1_000;
}

/** Loads the case and lets the check run; it ends with an error when PostgreSQL does not count. */
export function recount(load, check) {
  load();
  const found = check();
  const parts = ["counted again", "not without the setting"];
  return nextItemCases.recount("new").map(({ name }, index) => {
    const seconds = found[parts[index]];
    console.log(`| recount | new | ${name} | 200 | - | - | ${seconds.toFixed(1)} | - | - |`);
    return { state: "new", name, status: 200, seconds, bytes: 0 };
  });
}
