/**
 * isRecord, the one object guard (app-shell-review-findings design D5): a
 * plain object passes; null, arrays and primitives do not. The two callers
 * that used to accept arrays lock the same outcome in their own tests
 * (route-declaration.test.ts, shortcut-registry.test.tsx), since lib/ may not
 * import a feature (frontend-agent-rules F1).
 */
import { describe, expect, it } from "vitest";

import { isRecord } from "./type-guards";

describe("isRecord", () => {
  it.each([{}, { navKey: "dashboard" }, Object.create(null)])("accepts the object %j", (value) => {
    expect(isRecord(value)).toBe(true);
  });

  it.each([null, undefined, [], [{ navKey: "dashboard" }], "dashboard", 0, 3, true])(
    "rejects %j",
    (value) => {
      expect(isRecord(value)).toBe(false);
    },
  );
});
