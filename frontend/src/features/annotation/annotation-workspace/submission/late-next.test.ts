/** Where a submission leads when others were answered while it was on its way (#1483). */
import { afterEach, describe, expect, it } from "vitest";

import { takeOff, type Flight } from "./late-next";

const HERE = "tab\u0000task\u0000dry_run\u0000\u00001/1";
const NEXT_ROUND = "tab\u0000task\u0000dry_run\u0000\u00002/1";
const open: Flight[] = [];
const begin = (round = HERE) => {
  const flight = takeOff(round);
  open.push(flight);
  return flight;
};

afterEach(() => {
  for (const flight of open.splice(0)) flight.end();
});

describe("where a submission leads by now", () => {
  it("is what the platform said when nothing else was answered", () => {
    expect(begin().nextNow("1", "2")).toBe("2");
    expect(begin().nextNow("1", null)).toBeNull();
  });

  it("goes past those that were submitted meanwhile, one after the other", () => {
    const late = begin();
    begin().landed("2", "3");
    begin().landed("3", "5");

    expect(late.nextNow("1", "2")).toBe("5");
  });

  it("is nothing when they lead round to one that was passed", () => {
    const late = begin();
    begin().landed("3", "1");

    expect(late.nextNow("1", "3")).toBeNull();
  });

  it("knows nothing of what was answered before it was sent, or in another round", () => {
    begin().landed("2", "3");
    const late = begin();
    begin(NEXT_ROUND).landed("2", "4");

    expect(late.nextNow("1", "2")).toBe("2");
  });
});
