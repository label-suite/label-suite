/**
 * The info notice at the top of steps three and four (ui-design §元件樹
 * StepNotice; the prototype's `.notice-info`).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StepNotice } from "./step-notice";

describe("StepNotice", () => {
  it("is an info note, not an alert, with its icon hidden", () => {
    render(<StepNotice>完成任務建立後，再邀請標記員與審核員加入任務。</StepNotice>);

    const note = screen.getByRole("note");
    expect(note).toHaveTextContent("完成任務建立後，再邀請標記員與審核員加入任務。");
    expect(note).toHaveAttribute("data-variant", "info");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(note.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});
