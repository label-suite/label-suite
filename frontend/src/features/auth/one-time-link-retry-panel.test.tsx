/**
 * The one-time link pages' "no response" banner with 「重試」 (reset-password
 * design D13; ui-design §元件樹 › 重設頁 `OneTimeLinkRetryPanel`). The page
 * that uses it passes the sentence; pressing 「重試」 moves focus to the banner
 * first.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { OneTimeLinkRetryPanel } from "./one-time-link-retry-panel";

describe("OneTimeLinkRetryPanel", () => {
  it("shows the sentence the caller passes, with 重試", () => {
    // A sentence no page uses here, so the text can only come from the prop.
    render(
      <OneTimeLinkRetryPanel
        sentence="login.error.invalidCredentials"
        retrying={false}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("帳號或密碼錯誤，請再試一次");
    expect(screen.getByRole("button", { name: "重試" })).toBeEnabled();
  });

  it("takes the reset page's sentence", () => {
    render(
      <OneTimeLinkRetryPanel
        sentence="resetPassword.error.unavailable"
        retrying={false}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
  });

  it("moves focus to the banner, then retries", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn(() => {
      expect(screen.getByRole("alert")).toHaveFocus();
    });
    render(
      <OneTimeLinkRetryPanel
        sentence="verifyEmail.unavailable"
        retrying={false}
        onRetry={onRetry}
      />,
    );

    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toHaveFocus();
  });

  it("disables 重試 while a retry is in flight and names it 載入中", () => {
    render(<OneTimeLinkRetryPanel sentence="verifyEmail.unavailable" retrying onRetry={vi.fn()} />);

    expect(screen.getByRole("button", { name: "載入中" })).toBeDisabled();
  });

  it("[07-01-S78] passes the trace id to the banner: sentence, trace id line, then 重試", () => {
    render(
      <OneTimeLinkRetryPanel
        sentence="verifyEmail.unavailable"
        traceId="9c1d7e2a"
        retrying={false}
        onRetry={vi.fn()}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/^平台暫時沒有回應，請稍後再試。追蹤碼：9c1d7e2a複製重試$/);
    expect(alert).toContainElement(screen.getByRole("button", { name: "複製追蹤碼" }));
  });

  it("[07-01-S75] draws the same DOM as before when the trace id is null", () => {
    const { container: without } = render(
      <OneTimeLinkRetryPanel
        sentence="verifyEmail.unavailable"
        retrying={false}
        onRetry={vi.fn()}
      />,
    );
    const { container: withNull } = render(
      <OneTimeLinkRetryPanel
        sentence="verifyEmail.unavailable"
        traceId={null}
        retrying={false}
        onRetry={vi.fn()}
      />,
    );

    expect(withNull.innerHTML).toBe(without.innerHTML);
    expect(screen.queryByText(/追蹤碼/)).toBeNull();
  });
});
