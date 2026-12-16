/**
 * Breadcrumb (design/system breadcrumb.md; task-detail-overview design D9,
 * ui-design §響應式與 a11y): a named `nav` of links, separators the page
 * supplies and hides from assistive technology, and a current page that
 * truncates on one line while keeping its full text and hover title.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "./breadcrumb";

const LONG_ID = "3f2e1d0c-bbbb-4ccc-8ddd-0123456789ab";

function Trail() {
  return (
    <MemoryRouter initialEntries={["/task-detail"]} useTransitions={false}>
      <Routes>
        <Route
          path="/task-detail"
          element={
            <Breadcrumb aria-label="頁面路徑">
              <BreadcrumbList>
                <BreadcrumbItem>
                  <BreadcrumbLink asChild>
                    <Link to="/task-list">任務管理</Link>
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator>/</BreadcrumbSeparator>
                <BreadcrumbItem>
                  <BreadcrumbPage>{LONG_ID}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          }
        />
        <Route path="/task-list" element={<h1>任務列表</h1>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("Breadcrumb", () => {
  it("is a navigation landmark named by the page", () => {
    render(<Trail />);

    expect(screen.getByRole("navigation", { name: "頁面路徑" })).toBeInTheDocument();
  });

  it("marks the last part as the current page, with its full text and hover title", () => {
    render(<Trail />);

    const current = screen.getByText(LONG_ID);
    expect(current).toHaveAttribute("aria-current", "page");
    expect(current.textContent).toBe(LONG_ID);
    expect(current).toHaveAttribute("title", LONG_ID);
    expect(current).toHaveClass("truncate");
  });

  it("hides the separator the page supplies from assistive technology", () => {
    render(<Trail />);

    const nav = screen.getByRole("navigation", { name: "頁面路徑" });
    const separator = within(nav).getByText("/");
    expect(separator).toHaveAttribute("aria-hidden", "true");
    expect(within(nav).getAllByRole("listitem")).toHaveLength(2);
  });

  it("renders a router Link through asChild and follows it", async () => {
    const user = userEvent.setup();
    render(<Trail />);

    const link = screen.getByRole("link", { name: "任務管理" });
    expect(link).toHaveAttribute("href", "/task-list");
    expect(link).toHaveAttribute("data-slot", "breadcrumb-link");

    await user.click(link);

    expect(screen.getByRole("heading", { name: "任務列表" })).toBeInTheDocument();
  });

  it("renders a plain anchor without asChild", () => {
    render(
      <Breadcrumb aria-label="範例路徑">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="#top">上一層</BreadcrumbLink>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>,
    );

    const link = screen.getByRole("link", { name: "上一層" });
    expect(link.tagName).toBe("A");
    expect(link).toHaveAttribute("href", "#top");
  });

  it("keeps the trail on one line and the links from shrinking", () => {
    render(<Trail />);

    expect(screen.getByRole("list")).toHaveClass("flex-nowrap", "min-w-0");
    expect(screen.getByRole("link", { name: "任務管理" })).toHaveClass("whitespace-nowrap");
  });
});
