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

  it("on a phone it comes from below, and the current node is scrolled to", async () => {
    const reveal = vi.spyOn(Element.prototype, "scrollIntoView");
    render(<ReviewFlowSheet state="disputed" route={null} side="bottom" />);
    await userEvent.click(opener());

    expect(await sheet()).toHaveAttribute("data-side", "bottom");
    expect(reveal.mock.instances[0]).toHaveTextContent("目前：爭議中");
    expect(screen.getByRole("region", { name: "審核單位狀態" })).toHaveAttribute("tabindex", "0");
  });

  it.each([
    ["pending", null, "此單位目前待審，尚未決定後續路線。"],
    ["disputed", null, null],
    ["finalized", null, null],
    ["finalized", "direct", "此單位經由「審核通過」直接定稿。"],
    ["finalized", "arbitration", "此單位經由「修正或無法裁決」進入爭議，仲裁後定稿。"],
    ["finalized", "exception", "此單位經由「修正或無法裁決」進入爭議，例外池收尾後定稿。"],
    ["disputed", "arbitration", "此單位經由「修正或無法裁決」進入爭議，等待仲裁或例外池處置。"],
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
