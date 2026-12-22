/** One profile section's card: named by its title, in the shared card heading (#1176). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ProfileSectionCard } from "./profile-section-card";

describe("ProfileSectionCard", () => {
  it("is a region named by its level-two title, with the description under it", () => {
    render(
      <ProfileSectionCard id="profile-section" title="個人資料" description="更新顯示名稱">
        <p>內容</p>
      </ProfileSectionCard>,
    );

    const region = screen.getByRole("region", { name: "個人資料" });
    expect(region).toHaveTextContent("個人資料更新顯示名稱內容");
  });

  it("sets the title in the shared card heading at 600, not at the h3 size", () => {
    render(<ProfileSectionCard id="profile-section" title="個人資料" description="更新顯示名稱" />);

    const title = screen.getByRole("heading", { level: 2, name: "個人資料" });
    expect(title).toHaveClass("heading-card", "font-semibold", "text-foreground");
    expect(title).not.toHaveClass("text-(length:--text-h3)");
    expect(screen.getByText("更新顯示名稱")).not.toHaveClass("heading-card");
  });
});
