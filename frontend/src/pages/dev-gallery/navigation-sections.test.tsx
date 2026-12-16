/**
 * The gallery's navigation primitives (task-detail-overview design D9; spec
 * component-gallery 「Breadcrumb 區塊」): one Breadcrumb sample of a link, a
 * separator the sample supplies and a fixed 36-character current page, with
 * no request.
 */
import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { server } from "@/test/msw-server";

import { renderGallery } from "./render-gallery.test-helper";
import { breadcrumbSampleIdentifier } from "./variant-catalog";

let requests: string[] = [];

beforeEach(() => {
  requests = [];
  server.events.on("request:start", ({ request }) => {
    requests.push(`${request.method} ${request.url}`);
  });
});

afterEach(() => {
  server.events.removeAllListeners();
});

describe("Breadcrumb 區塊", () => {
  it("shows one named trail: a link, the separator, then the current page", () => {
    renderGallery();

    const section = screen.getByRole("region", { name: "Breadcrumb" });
    expect(section.querySelectorAll("[data-gallery-item]")).toHaveLength(1);
    const nav = within(section).getByRole("navigation", { name: "範例路徑" });
    const link = within(nav).getByRole("link", { name: "上一層" });
    const separator = within(nav).getByText("/");
    const current = within(nav).getByText(breadcrumbSampleIdentifier);

    expect(separator).toHaveAttribute("aria-hidden", "true");
    expect(current).toHaveAttribute("aria-current", "page");
    expect(link.compareDocumentPosition(separator) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      separator.compareDocumentPosition(current) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(breadcrumbSampleIdentifier).toHaveLength(36);
    expect(current.textContent).toBe(breadcrumbSampleIdentifier);
    expect(current).toHaveAttribute("title", breadcrumbSampleIdentifier);
    expect(requests).toEqual([]);
  });
});
