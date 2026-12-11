/**
 * The State Panel (design/system/components/state-panel.md; self-register
 * ui-design §元件樹 › 驗證連結落地頁, task 7.1): the success and error
 * variants, each with an optional action given by the caller.
 */
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArrowLeft } from "lucide-react";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { describe, expect, it } from "vitest";

import { StatePanel, type StatePanelProps } from "./state-panel";

type Router = ReturnType<typeof createMemoryRouter>;

/** Renders one panel at /here, after /before, with /next as the action's destination. */
function renderPanel(props: StatePanelProps): Router {
  const router = createMemoryRouter(
    [
      { path: "/before", element: <p>previous page</p> },
      { path: "/here", element: <StatePanel {...props} /> },
      { path: "/next", element: <p>next page</p> },
    ],
    { initialEntries: ["/before", "/here"], initialIndex: 1 },
  );
  render(<RouterProvider useTransitions={false} router={router} />);
  return router;
}

describe("StatePanel", () => {
  it("draws the success variant as a polite status with its title, description and link", () => {
    renderPanel({
      variant: "success",
      title: "帳號已建立",
      description: "正在帶你前往儀表板…",
      action: { label: "前往儀表板", to: "/next" },
    });

    const panel = screen.getByRole("status");
    expect(panel).toHaveAttribute("data-variant", "success");
    expect(panel).toHaveTextContent("帳號已建立");
    expect(panel).toHaveTextContent("正在帶你前往儀表板…");
    expect(screen.getByRole("link", { name: "前往儀表板" })).toHaveAttribute("href", "/next");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("draws the error variant as an alert, without a description when none is given", () => {
    renderPanel({
      variant: "error",
      title: "連結無法使用，請重新申請",
      action: { label: "重新註冊", to: "/next", testId: "reregister-link" },
    });

    const panel = screen.getByRole("alert");
    expect(panel).toHaveAttribute("data-variant", "error");
    expect(panel).toHaveTextContent("連結無法使用，請重新申請");
    expect(screen.getByTestId("reregister-link")).toHaveAccessibleName("重新註冊");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("hides the icon from assistive technology", () => {
    renderPanel({ variant: "error", title: "連結無法使用，請重新申請" });

    const icon = screen.getByRole("alert").querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon).toHaveAttribute("aria-hidden", "true");
  });

  it("draws no link without an action", () => {
    renderPanel({ variant: "success", title: "帳號已建立" });

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("draws the action's optional leading icon, hidden from assistive technology", () => {
    renderPanel({
      variant: "success",
      title: "若此電子郵件已註冊，重設連結已寄出，請查收信箱。",
      action: { label: "返回登入", to: "/next", icon: ArrowLeft },
    });

    const link = screen.getByRole("link", { name: "返回登入" });
    const icon = link.querySelector("svg.lucide-arrow-left");
    expect(icon).not.toBeNull();
    expect(icon).toHaveAttribute("aria-hidden", "true");
  });

  it("draws no icon in the action when none is given", () => {
    renderPanel({
      variant: "success",
      title: "帳號已建立",
      action: { label: "前往儀表板", to: "/next" },
    });

    expect(screen.getByRole("link", { name: "前往儀表板" }).querySelector("svg")).toBeNull();
  });

  it("follows the action, replacing the entry when the caller asks for it", async () => {
    const user = userEvent.setup();
    const router = renderPanel({
      variant: "success",
      title: "帳號已建立",
      action: { label: "前往儀表板", to: "/next", replace: true },
    });

    await user.click(screen.getByRole("link", { name: "前往儀表板" }));

    expect(await screen.findByText("next page")).toBeInTheDocument();
    // Replaced: going back skips /here and lands on /before.
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe("/before");
  });
});
