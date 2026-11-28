/**
 * The account card (design/system Auth Card). The subtitle may be left out:
 * the "verification email sent" view and the closed notice show none
 * (self-register ui-design §元件樹, prototype register.html:610–611).
 */
import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it } from "vitest";

import { AuthCard } from "./auth-card";

describe("AuthCard", () => {
  it("shows the title and the subtitle inside a named region", () => {
    render(
      <AuthCard label="建立帳號" title="建立帳號" subtitle="填寫以下資訊以建立你的帳號">
        <p>content</p>
      </AuthCard>,
    );

    const region = screen.getByRole("region", { name: "建立帳號" });
    expect(region).toHaveTextContent("填寫以下資訊以建立你的帳號");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("建立帳號");
    expect(screen.getByText("content")).toBeInTheDocument();
  });

  it("draws no subtitle line when none is given", () => {
    render(
      <AuthCard label="建立帳號" title="目前不開放自行註冊">
        <p>content</p>
      </AuthCard>,
    );

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.nextElementSibling).toBeNull();
  });

  it("lets the caller move focus to the title without putting it in the tab order", () => {
    const titleRef = createRef<HTMLHeadingElement>();
    render(
      <AuthCard label="建立帳號" title="目前不開放自行註冊" titleRef={titleRef}>
        <p>content</p>
      </AuthCard>,
    );

    titleRef.current?.focus();

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveFocus();
    expect(heading).toHaveAttribute("tabindex", "-1");
  });
});
