/**
 * The read-only value row (spec account-profile 「編輯個人資料與密碼被關掉時個人設定頁鎖住
 * 四個區段」; profile-permission-narrowing ui-design §元件樹 ReadOnlyField): a label and its value as
 * plain text in a description list, never an input, never focusable.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ReadOnlyField, ReadOnlyList } from "./read-only-field";

describe("ReadOnlyField", () => {
  it("pairs the label with its value", () => {
    render(
      <ReadOnlyList>
        <ReadOnlyField label="姓名" value="陳小明" />
      </ReadOnlyList>,
    );

    expect(screen.getByRole("term")).toHaveTextContent("姓名");
    expect(screen.getByRole("definition", { name: "姓名" })).toHaveTextContent("陳小明");
  });

  it("shows a dash for a value that was never filled in", () => {
    render(
      <ReadOnlyList>
        <ReadOnlyField label="聯絡方式" value="" />
      </ReadOnlyList>,
    );

    expect(screen.getByRole("definition", { name: "聯絡方式" })).toHaveTextContent("—");
  });

  it("is not an input and cannot take focus", () => {
    const { container } = render(
      <ReadOnlyList>
        <ReadOnlyField label="姓名" value="陳小明" />
      </ReadOnlyList>,
    );

    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(container.querySelector("input, button, a, [tabindex]")).toBeNull();
  });
});
