/** One section's card (ui-design §元件樹 SettingsSectionCard; spec 03-03 §設定分頁 第 10 條). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { sectionNavId } from "./settings-focus";
import { SettingsSectionCard } from "./settings-section-card";

describe("SettingsSectionCard", () => {
  it("is the tabpanel of its navigation item, with an h2 title, the actions and the foot", () => {
    render(
      <>
        <span id={sectionNavId("labeling")}>標記設定</span>
        <SettingsSectionCard
          section="labeling"
          actions={<button type="button">動作</button>}
          foot={<p>底部</p>}
        >
          <p>內容</p>
        </SettingsSectionCard>
      </>,
    );

    const panel = screen.getByRole("tabpanel", { name: "標記設定" });
    const title = screen.getByRole("heading", { level: 2, name: "標記設定" });
    expect(panel).toContainElement(title);
    expect(title).toHaveClass("heading-card", "font-semibold", "text-foreground");
    expect(title).not.toHaveClass("font-bold");
    expect(panel).toContainElement(screen.getByRole("button", { name: "動作" }));
    expect(panel.textContent).toBe("標記設定動作內容底部");
  });
});
