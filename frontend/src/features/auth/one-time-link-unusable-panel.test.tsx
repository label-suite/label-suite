/**
 * The "link cannot be used" panel shared by the one-time link pages
 * (self-register ui-design §元件樹 › 驗證連結落地頁, clarification D10, task
 * 7.1; spec 01-03 §連結無法使用): the sentence is fixed, the button's words
 * and destination come from the caller.
 */
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { OneTimeLinkUnusablePanel } from "./one-time-link-unusable-panel";

/** Renders the panel at /link with `label` leading to `to`. */
function renderPanel(label: string, to: string): ReturnType<typeof createMemoryRouter> {
  const router = createMemoryRouter(
    [
      {
        path: "/link",
        element: <OneTimeLinkUnusablePanel actionLabel={label} actionTo={to} />,
      },
      { path: to, element: <p>destination</p> },
    ],
    { initialEntries: ["/link"] },
  );
  render(<RouterProvider useTransitions={false} router={router} />);
  return router;
}

describe("OneTimeLinkUnusablePanel", () => {
  it("says the one sentence of spec 01-03 as an alert", () => {
    renderPanel("重新註冊", "/account/register");

    expect(screen.getByRole("alert")).toHaveTextContent("連結無法使用，請重新申請");
  });

  it("uses the caller's button words and destination", async () => {
    const user = userEvent.setup();
    const router = renderPanel("重新申請重設密碼", "/account/forgot-password");

    await user.click(screen.getByRole("link", { name: "重新申請重設密碼" }));

    expect(router.state.location.pathname).toBe("/account/forgot-password");
    expect(screen.getByText("destination")).toBeInTheDocument();
  });

  it("follows the interface language", async () => {
    renderPanel("Sign up again", "/account/register");

    await act(async () => {
      await i18n.changeLanguage("en");
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "This link can no longer be used. Please request a new one.",
    );
  });
});
