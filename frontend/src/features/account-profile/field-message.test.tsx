/**
 * A profile section's error sentence (ui-design.md §表單驗證錯誤) and, for a
 * section-level generic error, the trace id line under it (error-trace-id
 * design D4; ui-design §四種呈現怎麼放這一行 C). The field's
 * `aria-describedby` points at the sentence only, never at the trace id or
 * the copy button.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import {
  accessibleText,
  liveRegionAround,
  restoreClipboard,
  stubClipboardWrite,
} from "@/test/trace-id-line-helpers";

import { FieldMessage } from "./field-message";

const SENTENCE = "平台暫時沒有回應，請稍後再試。";

/** Props of {@link DescribedField}. */
interface DescribedFieldProps {
  /** The trace id handed to the message, if any. */
  traceId?: string | null;
}

/** A field described by the message, the way the profile sections wire it. */
function DescribedField({ traceId }: DescribedFieldProps) {
  return (
    <>
      <input aria-label="姓名" aria-describedby="name-error" />
      <FieldMessage id="name-error" message={SENTENCE} traceId={traceId} />
    </>
  );
}

describe("FieldMessage", () => {
  it("draws nothing without a sentence, even with a trace id", () => {
    const { container } = render(<FieldMessage id="x" message={undefined} traceId="9c1d7e2a" />);

    expect(container).toBeEmptyDOMElement();
  });

  it("[07-01-S75] stays one alert paragraph carrying the id when there is no trace id", () => {
    const { container } = render(<DescribedField />);

    const alert = screen.getByRole("alert");
    expect(alert.tagName).toBe("P");
    expect(alert).toHaveAttribute("id", "name-error");
    expect(alert).toHaveTextContent(new RegExp(`^${SENTENCE}$`));
    expect(screen.queryByText(/追蹤碼/)).toBeNull();

    const { container: withNull } = render(
      <FieldMessage id="name-error" message={SENTENCE} traceId={null} />,
    );
    expect(withNull.innerHTML).toBe(container.querySelector("p")?.outerHTML);
  });

  it("[07-01-S80] wraps the sentence and the trace id line in one alert", () => {
    render(<DescribedField traceId="9c1d7e2a" />);

    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(1);
    const alert = alerts[0];
    expect(alert).toHaveTextContent(new RegExp(`^${SENTENCE}追蹤碼：9c1d7e2a複製$`));
    expect(alert).toContainElement(screen.getByRole("button", { name: "複製追蹤碼" }));
    const sentence = document.getElementById("name-error");
    expect(sentence).toHaveTextContent(new RegExp(`^${SENTENCE}$`));
    expect(alert).toContainElement(sentence);
  });

  it("[07-01-S80] keeps aria-describedby on the sentence alone, without the trace id or button name", () => {
    render(<DescribedField traceId="9c1d7e2a" />);

    const field = screen.getByRole("textbox", { name: "姓名" });
    expect(field).toHaveAccessibleDescription(SENTENCE);
  });
});

describe("FieldMessage with a trace id: the copy announcement (07-01-S82)", () => {
  afterEach(() => {
    restoreClipboard();
  });

  it("announces 已複製 outside the alert and leaves the alert's accessible text unchanged", async () => {
    const user = userEvent.setup();
    render(<DescribedField traceId="9c1d7e2a" />);
    stubClipboardWrite();
    const alert = screen.getByRole("alert");
    const before = accessibleText(alert);

    await user.click(screen.getByRole("button", { name: "複製追蹤碼" }));

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(/^已複製$/);
    expect(alert).not.toContainElement(status);
    expect(liveRegionAround(status)).toBeNull();
    expect(accessibleText(alert)).toBe(before);
    expect(screen.getByRole("textbox", { name: "姓名" })).toHaveAccessibleDescription(SENTENCE);
  });
});
