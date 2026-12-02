/**
 * The password field with its show/hide toggle (design/system Password Eye
 * Toggle). The toggle's two names and the leading icon come from the caller;
 * without them the sign-in page's values stay (self-register ui-design
 * §元件樹, task 6.1).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LockKeyhole } from "lucide-react";
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { PasswordInput } from "./password-input";

describe("PasswordInput", () => {
  it("uses the caller's names and the lock icon by default", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <PasswordInput
        aria-label="密碼"
        defaultValue="Secret123"
        showLabel="顯示密碼"
        hideLabel="隱藏密碼"
      />,
    );

    expect(screen.getByLabelText("密碼")).toHaveAttribute("type", "password");
    expect(container.querySelector("svg.lucide-lock")).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "顯示密碼" }));

    expect(screen.getByLabelText("密碼")).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "隱藏密碼" })).toBeInTheDocument();
  });

  it("takes the toggle's names and the leading icon from the caller", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <PasswordInput
        aria-label="確認密碼"
        showLabel="顯示確認密碼"
        hideLabel="隱藏確認密碼"
        icon={LockKeyhole}
      />,
    );

    expect(container.querySelector("svg.lucide-lock-keyhole")).not.toBeNull();
    expect(container.querySelector("svg.lucide-lock")).toBeNull();

    await user.click(screen.getByRole("button", { name: "顯示確認密碼" }));

    expect(screen.getByLabelText("確認密碼")).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "隱藏確認密碼" })).toBeInTheDocument();
  });

  it("keeps the shown state when the caller's names change language", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <PasswordInput aria-label="密碼" showLabel="顯示密碼" hideLabel="隱藏密碼" />,
    );
    await user.click(screen.getByRole("button", { name: "顯示密碼" }));

    await i18n.changeLanguage("en");
    rerender(
      <PasswordInput aria-label="密碼" showLabel="Show password" hideLabel="Hide password" />,
    );

    expect(screen.getByLabelText("密碼")).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toBeInTheDocument();
  });
});
