// How much each API path may send through the public entry (frontend/nginx.conf).
// Run: node --test scripts/tests/nginx-task-limits.test.mjs
//
// Every path of backend/openapi.json is matched against the locations the way nginx does it: an
// exact one first, then the first regular expression, else what is around them. A path that is
// widened without being listed here fails, and so does a listed one that lost its limit (#1200);
// the same holds for the paths that may take longer to answer (#1338).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

/** The locations inside `location /api/v1/`, in order, with the directives of each. */
function apiLocations() {
  const lines = read("frontend/nginx.conf")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
  const first = lines.indexOf("location /api/v1/ {");
  assert.notEqual(first, -1);
  const found = [];
  for (let at = first + 1; lines[at] !== "}"; at += 1) {
    const opened = /^location (=|~) (\S+) \{$/.exec(lines[at]);
    if (opened === null) continue;
    const directives = {};
    for (at += 1; lines[at] !== "}"; at += 1) {
      const [name, ...value] = lines[at].replace(/;$/, "").split(" ");
      directives[name] = value.join(" ");
    }
    found.push({ kind: opened[1], pattern: opened[2], directives });
  }
  return found;
}

const LOCATIONS = apiLocations();

/** The directives nginx applies to a request for `path` beyond those of every API path. */
function directivesOf(path) {
  const matches = ({ kind, pattern }) =>
    kind === "=" ? pattern === path : new RegExp(pattern).test(path);
  const exact = LOCATIONS.find((location) => location.kind === "=" && matches(location));
  return (exact ?? LOCATIONS.find(matches))?.directives ?? {};
}

const TASK = "/api/v1/tasks/{taskId}";
const ITEM = `${TASK}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}`;
/** Every path that may send more than nginx's own 1 MB. */
const WIDENED = {
  "/api/v1/current-profile-avatar": "6m",
  "/api/v1/tasks": "1010m",
  [`${TASK}/task-guideline`]: "410m",
  [`${TASK}/task-dataset`]: "610m",
  [`${TASK}/task-dataset-impacts`]: "3m",
  [`${TASK}/task-basic-info`]: "3m",
  [`${TASK}/task-basic-info-impacts`]: "3m",
  [`${TASK}/task-label-config`]: "3m",
  [`${TASK}/task-sampling`]: "3m",
  [`${TASK}/task-review-roster`]: "3m",
  [`${TASK}/task-memberships`]: "3m",
  [`${TASK}/task-memberships/{membershipId}`]: "3m",
  [`${TASK}/task-membership-statuses/{membershipId}`]: "3m",
  [`${TASK}/task-member-invitations`]: "3m",
  [`${TASK}/task-member-invitations/{invitationId}`]: "3m",
  "/api/v1/task-invitation-acceptances": "3m",
  [`${ITEM}/annotation-draft`]: "6m",
  [`${ITEM}/annotation-submission`]: "6m",
  [`${TASK}/acting-roles/{actingRole}/review-workspace-units/{unitId}/review-submission`]: "6m",
  [`${TASK}/acting-roles/{actingRole}/review-workspace-units/{unitId}/review-arbitration`]: "6m",
  [`${TASK}/acting-roles/{actingRole}/leader-rulings/{unitId}/leader-ruling`]: "6m",
  [`${TASK}/acting-roles/{actingRole}/exception-items/{exceptionId}/exception-resolution`]: "6m",
};

test("only the listed paths may send more than usual, each up to its own limit", () => {
  const paths = Object.keys(JSON.parse(read("backend/openapi.json")).paths);
  const widened = paths
    .map((path) => [path, directivesOf(path).client_max_body_size])
    .filter(([, limit]) => limit !== undefined);
  assert.deepEqual(Object.fromEntries(widened), WIDENED);
});

test("replacing the source files streams, and each side waits five minutes", () => {
  const directives = directivesOf("/api/v1/tasks/0b9d/task-dataset");
  assert.deepEqual(directives, {
    client_max_body_size: "610m",
    proxy_request_buffering: "off",
    client_body_timeout: "300s",
    proxy_read_timeout: "300s",
    proxy_pass: "http://backend:8000",
  });
});

/** Every path the entry waits five minutes for; the others get nginx's own minute. */
const PATIENT = [
  "/api/v1/tasks",
  `${TASK}/task-dataset`,
  `${TASK}/task-guideline`,
  `${TASK}/task-publications`,
];

test("only the listed paths may take five minutes to answer", () => {
  const paths = Object.keys(JSON.parse(read("backend/openapi.json")).paths);
  const patient = paths
    .map((path) => [path, directivesOf(path).proxy_read_timeout])
    .filter(([, timeout]) => timeout !== undefined)
    .sort(([one], [other]) => (one < other ? -1 : 1));
  assert.deepEqual(
    patient,
    PATIENT.map((path) => [path, "300s"]),
  );
});

test("publishing waits five minutes in a location of its own, and nothing else changes", () => {
  const path = "/api/v1/tasks/0b9d/task-publications";
  // nginx applies the first expression that matches, so a second one would never count.
  const matching = LOCATIONS.filter(
    ({ kind, pattern }) => kind === "~" && new RegExp(pattern).test(path),
  );
  assert.equal(matching.length, 1);
  assert.deepEqual(directivesOf(path), {
    proxy_read_timeout: "300s",
    proxy_pass: "http://backend:8000",
  });
});

test("a path that only looks like it keeps the usual limit", () => {
  for (const path of [
    "/api/v1/tasks/0b9d/task-dataset/",
    "/api/v1/tasks/0b9d/task-dataset-lineage",
    "/api/v1/tasks/0b9d/task-datasets",
    "/api/v1/tasks/0b9d/more/task-dataset",
    "/api/v1/tasks/task-dataset",
    "/api/v1/tasks/0b9d/task-label-preview",
    "/api/v1/tasks/0b9d/task-publications/",
    "/api/v1/tasks/0b9d/task-publication-checks",
  ])
    assert.deepEqual(directivesOf(path), {}, path);
});
