/** The panel with a unit's way (ui-design §橫幅「流程抽屜」). */
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { ReviewFlowSheet } from "./review-flow-sheet";
import type { ReviewRoute } from "./review-route";

afterEach(async () => {
  vi.restoreAllMocks();
  await changeInterfaceLanguage("zh-TW");
});

const opener = () => screen.getByRole("button", { name: "流程與目前狀態" });
const sheet = () => screen.findByRole("dialog", { name: "流程與目前狀態" });

describe("ReviewFlowSheet", () => {
  it.each(["{Escape}", "close", "mask"])(
    "the focus goes in, and back to the button after %s",
    async (way) => {
      render(<ReviewFlowSheet state="pending" route={null} side="right" />);
      await userEvent.click(opener());
      const panel = await sheet();
      expect(panel).toHaveAccessibleDescription("顯示此審核單位目前所在階段與可能路線");
      expect(panel).toHaveAttribute("data-side", "right");
      expect(panel).toContainElement(document.activeElement as HTMLElement);

      if (way === "close") {
        await userEvent.click(screen.getByRole("button", { name: "關閉流程與目前狀態" }));
      } else if (way === "mask") {
        const mask = document.querySelector("[data-slot=sheet-overlay]");
        if (mask !== null) await userEvent.click(mask);
      } else await userEvent.keyboard(way);

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(opener()).toHaveFocus();
    },
  );

  it.each([
    ["right", true],
    ["bottom", false],
  ] as const)("from the %s, wider than the other panels: %s", async (side, isWider) => {
    render(<ReviewFlowSheet state="finalized" route="arbitration" side={side} />);
    await userEvent.click(opener());

    expect((await sheet()).classList.contains("max-w-130")).toBe(isWider);
  });

  it("on a phone it comes from below, and the current node is scrolled to", async () => {
    const reveal = vi.spyOn(Element.prototype, "scrollIntoView");
    render(<ReviewFlowSheet state="disputed" route={null} side="bottom" />);
    await userEvent.click(opener());

    expect(await sheet()).toHaveAttribute("data-side", "bottom");
    expect(reveal.mock.instances[0]).toHaveTextContent("目前：爭議中");
    expect(screen.getByRole("region", { name: "審核單位狀態" })).toHaveAttribute("tabindex", "0");
  });

  // The platform says which way a unit went only once it is settled; until the unit was
  // read, nothing is known of a settled one either.
  it.each([
    ["pending", null, "此單位目前待審，尚未決定後續路線。"],
    ["disputed", null, "此單位經由「修正或無法裁決」進入爭議，等待仲裁或例外池處置。"],
    ["finalized", null, null],
    ["finalized", "direct", "此單位經由「審核通過」直接定稿。"],
    ["finalized", "arbitration", "此單位經由「修正或無法裁決」進入爭議，仲裁後定稿。"],
    ["finalized", "exception", "此單位經由「修正或無法裁決」進入爭議，例外池收尾後定稿。"],
  ] as const)("%s by the road %s says %s", async (state, route, words) => {
    render(<ReviewFlowSheet state={state} route={route} side="right" />);
    await userEvent.click(opener());
    await sheet();

    const said = screen.queryByTestId("ws-flow-route");
    if (words === null) expect(said).toBeNull();
    else expect(said).toHaveTextContent(words);
  });

  it.each([
    ["zh-TW", "此單位經由「修正或無法裁決」進入爭議，審核員改判為全部通過後定稿。"],
    [
      "en",
      "This unit entered a dispute through “Modified or cannot adjudicate” and was finalized after the reviewer changed it to approve everything.",
    ],
  ] as const)("[04-02-S470] 改判後定稿有自己的路線說明 (%s)", async (language, words) => {
    await changeInterfaceLanguage(language);
    render(<ReviewFlowSheet state="finalized" route="revised" side="right" />);
    await userEvent.click(screen.getByTestId("ws-flow-trigger"));
    await screen.findByRole("dialog");

    expect(screen.getByTestId("ws-flow-route").textContent).toBe(words);
  });

  it.each([
    ["zh-TW", "此單位經由「修正或無法裁決」進入爭議，例外池收尾後定稿。"],
    [
      "en",
      "This unit entered a dispute through “Modified or cannot adjudicate” and was finalized through exception-pool disposition.",
    ],
  ] as const)("例外收尾定稿有自己的路線說明 (%s)", async (language, words) => {
    await changeInterfaceLanguage(language);
    render(<ReviewFlowSheet state="finalized" route="exception" side="right" />);
    await userEvent.click(screen.getByTestId("ws-flow-trigger"));
    await screen.findByRole("dialog");

    expect(screen.getByTestId("ws-flow-route").textContent).toBe(words);
  });

  describe.each(["zh-TW", "en"] as const)("%s", (language) => {
    const isZh = language === "zh-TW";
    const road = isZh
      ? "此單位經由「修正或無法裁決」進入爭議，"
      : "This unit entered a dispute through “Modified or cannot adjudicate” and ";
    const ends = isZh
      ? ["專案負責人裁定後定稿。", "等待仲裁或例外池處置。", "例外池收尾後定稿。"]
      : [
          "was finalized after the project leader ruled on it.",
          "is awaiting arbitration or exception-pool disposition.",
          "was finalized through exception-pool disposition.",
        ];

    it.each([
      ["(1) it settled the unit", "finalized", "arbitration", 0],
      ["(2) something is left to the pool", "disputed", null, 1],
      ["(3) the pool settled the rest", "finalized", "exception", 2],
    ] as const)(
      "[04-02-S496] 負責人裁定而定稿的單位不寫成仲裁: %s",
      async (_name, state, route, end) => {
        await changeInterfaceLanguage(language);
        render(<ReviewFlowSheet {...{ state, route }} ruledAs="project_leader" side="right" />);
        await userEvent.click(screen.getByTestId("ws-flow-trigger"));
        const panel = await screen.findByRole("dialog");

        const isOver = state === "finalized";
        const branches = screen.getAllByTestId("review-track-branch");
        expect(branches.map(({ textContent, dataset }) => [textContent, dataset.state])).toEqual([
          [isZh ? "審核通過" : "Review approved", "todo"],
          [isZh ? "修正或無法裁決" : "Modified or cannot adjudicate", "done"],
          [isZh ? "負責人裁定後" : "After leader ruling", isOver ? "done" : "todo"],
        ]);
        const [, disputed, finalized] = screen.getAllByTestId("review-track-node");
        expect(disputed).toHaveAttribute("data-state", isOver ? "done" : "current");
        expect(finalized).toHaveAttribute("data-state", isOver ? "current" : "todo");
        expect(screen.getByTestId("ws-flow-route").textContent).toBe(`${road}${ends[end] ?? ""}`);
        expect(panel).not.toHaveTextContent(isZh ? "仲裁後" : "After arbitration");
      },
    );
  });

  it.each([
    ["zh-TW", "修正或無法裁決", "仲裁後", "等待仲裁或例外池處置。"],
    ["en", "Modified or cannot adjudicate", "After arbitration", "awaiting arbitration"],
  ] as const)(
    "仲裁者的爭議也說走到哪裡 (%s): the road into it is walked, and none out of it",
    async (language, road, out, words) => {
      await changeInterfaceLanguage(language);
      render(<ReviewFlowSheet state="disputed" route={null} side="right" />);
      await userEvent.click(screen.getByTestId("ws-flow-trigger"));
      await screen.findByRole("dialog");

      const branches = screen.getAllByTestId("review-track-branch");
      const looks = new Map(
        branches.map(({ textContent, dataset }) => [textContent, dataset.state]),
      );
      expect([looks.get(road), looks.get(out)]).toEqual(["done", "todo"]);
      expect(screen.getByTestId("ws-flow-route")).toHaveTextContent(words);
    },
  );

  it("a road it does not know has no sentence", async () => {
    render(
      <ReviewFlowSheet state="finalized" route={"CANARY-別的路" as ReviewRoute} side="right" />,
    );
    await userEvent.click(opener());
    await sheet();

    expect(screen.queryByTestId("ws-flow-route")).toBeNull();
  });

  it("speaks English, too", async () => {
    render(<ReviewFlowSheet state="pending" route={null} side="right" />);
    await act(() => changeInterfaceLanguage("en"));
    await userEvent.click(screen.getByRole("button", { name: "Flow & current status" }));

    const panel = await screen.findByRole("dialog", { name: "Flow & current status" });
    expect(panel).toHaveTextContent("Now: Pending review");
  });
});
