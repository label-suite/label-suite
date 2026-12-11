// The New Task dataset case names (task-new-basics design D3, tasks 3.1): the
// frontend sample builder and the e2e fixture each export a `caseNames` list,
// and the two must name the same cases. The packages cannot import each
// other, so both lists are read as text.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..");

const FRONTEND_SAMPLES =
  "frontend/src/features/task-management/task-new/dataset/dataset-samples.test-helper.ts";
const E2E_SAMPLES = "e2e/shared/fixtures/task-new-datasets.ts";

/**
 * The string literals of `export const caseNames = [...]` in a source text.
 *
 * @param {string} source The file's text.
 * @returns {string[]} The names, in order.
 */
export function readCaseNames(source) {
  const list = /export const caseNames = \[([^\]]*)\]/.exec(source);
  assert.ok(list, "no `export const caseNames = [...]` found");
  return [...list[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

describe("New Task dataset case names", () => {
  it("reads the literals of a caseNames list", () => {
    assert.deepEqual(readCaseNames('export const caseNames = [\n  "a",\n  "b",\n] as const;'), [
      "a",
      "b",
    ]);
  });

  it("names the same cases in the frontend builder and the e2e fixture", () => {
    const frontend = readCaseNames(readFileSync(path.join(repo, FRONTEND_SAMPLES), "utf8"));
    const e2e = readCaseNames(readFileSync(path.join(repo, E2E_SAMPLES), "utf8"));

    assert.ok(frontend.length > 0);
    assert.deepEqual(new Set(e2e), new Set(frontend));
    assert.equal(e2e.length, frontend.length);
  });
});
