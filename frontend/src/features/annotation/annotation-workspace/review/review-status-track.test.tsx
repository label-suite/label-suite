/**
 * Where a unit is on its way (spec 04-02 §審核狀態軌; review-workspace
 * 「狀態軌恰三個節點」).
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ReviewRoute } from "./review-route";
import { ReviewStatusTrack, type UnitState } from "./review-status-track";

const track = () => screen.getByRole("list", { name: "審核單位狀態" });
const nodes = () => within(track()).getAllByTestId("review-track-node");
const looks = () => nodes().map((node) => node.dataset.state);
/** The branches a unit walked, by their words. */
const walked = () =>
  screen
    .getAllByTestId("review-track-branch")
    .filter(({ dataset }) => dataset.state === "done")
    .map(({ textContent }) => textContent);

describe("ReviewStatusTrack", () => {
  it("[04-02-S227] 狀態軌恰三節點", () => {
    render(<ReviewStatusTrack state="pending" route={null} />);

    expect(within(track()).getAllByRole("listitem")).toHaveLength(3);
    expect(nodes().map(({ textContent }) => textContent)).toEqual([
      "目前：待審",
      "爭議中",
      "已定稿",
    ]);
  });

  it("[04-02-S228] 分支標籤讀得到: each one after the node its road begins at", () => {
    render(<ReviewStatusTrack state="disputed" route={null} />);

    expect(
      within(track())
        .getAllByRole("listitem")
        .map(({ textContent }) => textContent),
    ).toEqual(["待審審核通過修正或無法裁決", "目前：爭議中仲裁後", "已定稿"]);
    for (const label of screen.getAllByTestId("review-track-branch")) {
      expect(label.closest("[aria-hidden=true]")).toBeNull();
    }
  });

  it.each([
    ["pending", "目前：待審"],
    ["disputed", "目前：爭議中"],
    ["finalized", "目前：已定稿"],
  ] satisfies [UnitState, string][])("[04-02-S229] 目前節點有文字標示: %s", (state, words) => {
    render(<ReviewStatusTrack state={state} route={null} />);

    const current = nodes().filter((node) => node.getAttribute("aria-current") === "step");
    expect(current.map(({ textContent }) => textContent)).toEqual([words]);
  });

  it("還沒讀到走過哪一條路: only the node is marked, no road is", () => {
    render(<ReviewStatusTrack state="finalized" route={null} />);

    expect(looks()).toEqual(["todo", "todo", "current"]);
    expect(walked()).toEqual([]);
  });

  it.each([
    ["direct", "finalized", ["done", "todo", "current"], ["審核通過"]],
    ["arbitration", "finalized", ["done", "done", "current"], ["修正或無法裁決", "仲裁後"]],
    ["exception", "finalized", ["done", "done", "current"], ["修正或無法裁決", "仲裁後"]],
    // Of a unit in dispute the platform does not say it: that it is, says how it came there.
    [null, "disputed", ["done", "current", "todo"], ["修正或無法裁決"]],
  ] satisfies [ReviewRoute | null, UnitState, string[], string[]][])(
    "the road %s of a unit that is %s",
    (route, state, expected, roads) => {
      render(<ReviewStatusTrack state={state} route={route} />);

      expect(looks()).toEqual(expected);
      expect(walked()).toEqual(roads);
    },
  );

  it("兩條走過的路: approved at once, or approved after a dispute, which no arbitration ended", () => {
    const { unmount } = render(<ReviewStatusTrack state="finalized" route="direct" />);
    expect(looks()).toEqual(["done", "todo", "current"]);
    expect(walked()).toEqual(["審核通過"]);
    unmount();
    render(<ReviewStatusTrack state="finalized" route="revised" />);

    expect(looks()).toEqual(["done", "done", "current"]);
    expect(walked()).toEqual(["修正或無法裁決"]);
  });

  it("a road it does not know is none", () => {
    render(<ReviewStatusTrack state="finalized" route={"CANARY-別的路" as ReviewRoute} />);

    expect(looks()).toEqual(["todo", "todo", "current"]);
    expect(walked()).toEqual([]);
  });
});
