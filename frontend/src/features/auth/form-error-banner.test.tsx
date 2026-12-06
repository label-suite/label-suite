/**
 * The account pages' error banner (design/system Alert Banner, error). It
 * shows one sentence from the `auth` namespace, never the backend's message,
 * and may carry one secondary action such as the landing page's "retry"
 * (self-register design D12, task 6.1).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RefreshCw } from "lucide-react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { FormErrorBanner } from "./form-error-banner";

describe("FormErrorBanner", () => {
  it("renders nothing without a sentence", () => {
    const { container } = render(<FormErrorBanner sentence={null} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("shows a sign-in sentence as an alert", () => {
    render(<FormErrorBanner sentence="login.error.invalidCredentials" />);

    expect(screen.getByRole("alert")).toHaveTextContent("帳號或密碼錯誤，請再試一次");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows the register page's sentence and the prototype's test id", () => {
    render(<FormErrorBanner sentence="register.error.unavailable" testId="error-banner" />);

    expect(screen.getByTestId("error-banner")).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
  });

  it.each(["forgotPassword.error.unavailable", "resetPassword.error.unavailable"] as const)(
    "shows the shared no-response sentence for %s (reset-password design D13)",
    (sentence) => {
      render(<FormErrorBanner sentence={sentence} />);

      expect(screen.getByRole("alert")).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    },
  );

  it("carries one secondary action inside the banner", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { container } = render(
      <FormErrorBanner
        sentence="register.error.unavailable"
        action={{ label: "重試", icon: RefreshCw, busy: false, onClick }}
      />,
    );

    const button = screen.getByRole("button", { name: "重試" });
    expect(screen.getByRole("alert")).toContainElement(button);
    expect(button).toBeEnabled();
    expect(container.querySelector("svg.lucide-refresh-cw")).not.toBeNull();

    await user.click(button);

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("disables the action while it runs, keeps its text and names it 載入中", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { container } = render(
      <FormErrorBanner
        sentence="register.error.unavailable"
        action={{ label: "重試", icon: RefreshCw, busy: true, onClick }}
      />,
    );

    const button = screen.getByRole("button", { name: "載入中" });
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent("重試");
    expect(container.querySelector("svg.lucide-refresh-cw")).toBeNull();
    expect(container.querySelector("svg.lucide-loader-circle")).not.toBeNull();

    await user.click(button);

    expect(onClick).not.toHaveBeenCalled();
  });

  it("can take focus from the caller without entering the tab order", () => {
    const ref = createRef<HTMLDivElement>();
    render(<FormErrorBanner ref={ref} sentence="register.error.unavailable" />);

    ref.current?.focus();

    expect(screen.getByRole("alert")).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveAttribute("tabindex", "-1");
  });

  it("[07-01-S78] puts the trace id line under the sentence and above 重試, inside the one alert", () => {
    render(
      <FormErrorBanner
        sentence="register.error.unavailable"
        traceId="9c1d7e2a"
        action={{ label: "重試", icon: RefreshCw, busy: false, onClick: vi.fn() }}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(alert).toHaveTextContent(/^平台暫時沒有回應，請稍後再試。追蹤碼：9c1d7e2a複製重試$/);
    const copy = screen.getByRole("button", { name: "複製追蹤碼" });
    const retry = screen.getByRole("button", { name: "重試" });
    expect(alert).toContainElement(copy);
    expect(copy.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("[07-01-S75] draws the same DOM as before when the trace id is null", () => {
    const { container: without } = render(
      <FormErrorBanner
        sentence="register.error.unavailable"
        action={{ label: "重試", icon: RefreshCw, busy: false, onClick: vi.fn() }}
      />,
    );
    const { container: withNull } = render(
      <FormErrorBanner
        sentence="register.error.unavailable"
        traceId={null}
        action={{ label: "重試", icon: RefreshCw, busy: false, onClick: vi.fn() }}
      />,
    );

    expect(withNull.innerHTML).toBe(without.innerHTML);
    expect(screen.queryByText(/追蹤碼/)).toBeNull();
  });
});
