/** The reason of a ruling and of what a project leader decides (spec 04-02 Q118; final-exceptions ui-design §元件樹). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RulingReason } from "./ruling-reason";

const field = (props: { label?: string; testId?: string } = {}) => (
  <>
    <h4 id="name">實體辨識 · 心房</h4>
    <RulingReason nameId="name" value="" onChange={() => undefined} {...props} />
  </>
);

describe("RulingReason", () => {
  it("asks for the reason of a ruling when nothing else is said", () => {
    render(field());

    expect(
      screen.getByRole("textbox", { name: "實體辨識 · 心房 裁定理由（選填）" }),
    ).toHaveAttribute("placeholder", "裁定理由（選填）");
    expect(screen.getByTestId("ws-arbitration-reason")).toBeVisible();
  });

  it("asks with the words its caller gives", () => {
    render(field({ label: "處置理由（選填）", testId: "ws-exception-pool-reason" }));

    expect(
      screen.getByRole("textbox", { name: "實體辨識 · 心房 處置理由（選填）" }),
    ).toHaveAttribute("placeholder", "處置理由（選填）");
    expect(screen.getByTestId("ws-exception-pool-reason")).toBeVisible();
    expect(screen.queryByText("裁定理由（選填）")).toBeNull();
  });
});
