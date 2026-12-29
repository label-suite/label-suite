/** The stored columns' roles (ui-design W3, U3; spec task-settings 「欄位角色表只列存著的欄位」). */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { FieldRoleList } from "./field-role-list";

describe("FieldRoleList", () => {
  it("lists one row per column with its name and role, and reports a change", async () => {
    const onChange = vi.fn();
    render(
      <FieldRoleList
        order={["text", "source"]}
        roles={
          new Map([
            ["text", "input" as const],
            ["source", "evidence" as const],
          ])
        }
        firstSelectId="first"
        error={null}
        onChange={onChange}
      />,
    );

    const table = screen.getByRole("table", { name: "欄位預覽・指定欄位角色" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["欄位", "角色"]);
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(document.getElementById("first")).toBe(
      screen.getByRole("combobox", { name: "角色：text" }),
    );

    await userEvent
      .setup()
      .selectOptions(screen.getByRole("combobox", { name: "角色：source" }), "output");
    expect(onChange).toHaveBeenCalledWith("source", "output");
  });

  it("欄位的順序照來源檔: follows the stored order, not the object's own keys", () => {
    render(
      <FieldRoleList
        order={["2", "1"]}
        roles={
          new Map([
            ["2", "input" as const],
            ["1", "evidence" as const],
          ])
        }
        firstSelectId="first"
        error={null}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getAllByRole("combobox").map((select) => select.ariaLabel)).toEqual([
      "角色：2",
      "角色：1",
    ]);
    expect(document.getElementById("first")).toBe(
      screen.getByRole("combobox", { name: "角色：2" }),
    );
  });

  it("shows its message under the table and describes the table with it", () => {
    render(
      <FieldRoleList
        order={["text"]}
        roles={new Map([["text", "input" as const]])}
        firstSelectId="first"
        error="錯誤說明"
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByText("錯誤說明")).toBeInTheDocument();
    expect(screen.getByRole("table")).toHaveAccessibleDescription("錯誤說明");
  });
});
