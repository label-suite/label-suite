/**
 * Data Table (design/system data-table.md; user-management ui-design §無障礙要點
 * 表格): a named table that never wraps its cells, inside a container that
 * scrolls sideways and can be focused, so the keyboard can scroll it (G-27).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "./data-table";

/** Props of {@link Sample}. */
interface SampleProps {
  /** New rows are on the way. */
  busy?: boolean;
  /** The table has sortable heads. */
  sortable?: boolean;
}

function Sample({ busy = false, sortable }: SampleProps) {
  return (
    <DataTable label="使用者列表" busy={busy} sortable={sortable}>
      <DataTableHeader>
        <DataTableRow>
          <DataTableHead>姓名</DataTableHead>
          <DataTableHead>電子郵件</DataTableHead>
        </DataTableRow>
      </DataTableHeader>
      <DataTableBody>
        <DataTableRow>
          <DataTableCell>Mei Lin</DataTableCell>
          <DataTableCell muted>mei.lin@example.com</DataTableCell>
        </DataTableRow>
      </DataTableBody>
    </DataTable>
  );
}

describe("DataTable", () => {
  it("is a table named by its label, with column headers", () => {
    render(<Sample />);

    const table = screen.getByRole("table", { name: "使用者列表" });
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((header) => header.textContent)).toEqual(["姓名", "電子郵件"]);
    for (const header of headers) {
      expect(header).toHaveAttribute("scope", "col");
    }
    expect(within(table).getByRole("cell", { name: "Mei Lin" })).toBeInTheDocument();
  });

  it("puts the table in a named region that Tab reaches, so the keyboard can scroll it", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    const region = screen.getByRole("region", { name: "使用者列表" });
    expect(region).toHaveClass("overflow-x-auto");
    await user.tab();
    expect(region).toHaveFocus();
  });

  it("keeps cells on one line and marks a muted cell with the secondary text colour", () => {
    render(<Sample />);

    expect(screen.getByRole("table")).toHaveClass("whitespace-nowrap");
    expect(screen.getByRole("cell", { name: "mei.lin@example.com" })).toHaveClass(
      "text-muted-foreground",
    );
  });

  it("reports busy only while new rows are on the way", () => {
    const { rerender } = render(<Sample />);
    expect(screen.getByRole("table")).not.toHaveAttribute("aria-busy");

    rerender(<Sample busy />);
    expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");
  });

  it("keeps the head's look unless the table is sortable, and then changes the whole row", () => {
    const HEAD =
      "border-b border-border px-5 py-3 text-[11px] font-semibold tracking-[0.05em] whitespace-nowrap text-muted-foreground uppercase";
    const TABLE =
      "w-full min-w-160 border-collapse text-left text-(length:--text-caption) whitespace-nowrap";
    const { rerender } = render(<Sample />);
    expect(screen.getByRole("table").className).toBe(TABLE);
    expect(screen.getAllByRole("columnheader")[0]?.className).toBe(HEAD);

    rerender(<Sample sortable />);
    expect(screen.getByRole("table")).toHaveClass(
      ...TABLE.split(" "),
      "[&_th]:h-10.5",
      "[&_th]:py-1",
      "[&_th]:text-(length:--text-meta)",
      "[&_th]:tracking-normal",
      "[&_th]:normal-case",
      "[&_th]:bg-surface-subtle",
    );
    expect(screen.getAllByRole("columnheader")[0]?.className).toBe(HEAD);
  });
});
