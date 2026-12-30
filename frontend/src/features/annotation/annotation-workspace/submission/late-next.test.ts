/** Where a submission leads when others were answered while it was on its way (#1483). */
import { afterEach, describe, expect, it } from "vitest";

import { land, nextByNow, takeOff, type Flight } from "./late-next";

const HERE = "tab\u0000task\u0000dry_run";
const open: [string, Flight][] = [];
const begin = (workspace = HERE) => {
  const flight = takeOff(workspace);
  open.push([workspace, flight]);
  return flight;
};

afterEach(() => {
  for (const [workspace, flight] of open.splice(0)) land(workspace, flight);
});

describe("nextByNow", () => {
  it("is what the platform said when nothing else was answered", () => {
    expect(nextByNow(HERE, begin(), "1", "2")).toBe("2");
    expect(nextByNow(HERE, begin(), "1", null)).toBeNull();
  });

  it("goes past those that were submitted meanwhile, one after the other", () => {
    const late = begin();
    nextByNow(HERE, begin(), "2", "3");
    nextByNow(HERE, begin(), "3", "5");

    expect(nextByNow(HERE, late, "1", "2")).toBe("5");
  });

  it("is nothing when they lead round to one that was passed", () => {
    const late = begin();
    nextByNow(HERE, begin(), "3", "1");

    expect(nextByNow(HERE, late, "1", "3")).toBeNull();
  });

  it("knows nothing of what was answered before it was sent, or in another stage", () => {
    nextByNow(HERE, begin(), "2", "3");
    const late = begin();
    nextByNow(
      "tab\u0000task\u0000official_run",
      begin("tab\u0000task\u0000official_run"),
      "2",
      "4",
    );

    expect(nextByNow(HERE, late, "1", "2")).toBe("2");
  });
});
