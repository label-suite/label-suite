/**
 * The gallery's table of contents and browser title (ui-design.md §元件樹,
 * §文案, clarification Q19 UI-6), and the page's promise to make no request.
 * The narrow-window layout (nav above the content) is checked by hand at
 * acceptance; jsdom has no layout.
 */
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { server } from "@/test/msw-server";

import { renderGallery } from "./render-gallery.test-helper";

const LINKS = [
  ["Button", "#button"],
  ["Input", "#input"],
  ["Label", "#label"],
  ["Switch", "#switch"],
  ["Badge", "#badge"],
  ["Status Pill", "#status-pill"],
  ["Chip", "#chip"],
  ["Color Dot", "#color-dot"],
  ["Alert", "#alert"],
  ["Card", "#card"],
  ["Metric", "#metric"],
  ["Separator", "#separator"],
  ["Accordion", "#accordion"],
  ["Dialog", "#dialog"],
  ["Popover", "#popover"],
  ["Toast", "#toast"],
  ["Tooltip", "#tooltip"],
  ["Skeleton · Empty", "#states"],
  ["Progress", "#progress"],
  ["Sheet", "#sheet"],
  ["Breadcrumb", "#breadcrumb"],
  ["Content Tabs", "#content-tabs"],
  ["List Toolbar", "#list-toolbar"],
  ["List Filter", "#list-filter"],
  ["Data Table", "#data-table"],
  ["Sortable Table Head", "#sort-head"],
  ["Pagination", "#pagination"],
  ["裁定", "#ruling"],
  ["無權限與找不到", "#blocked"],
  ["追蹤碼", "#trace-id"],
  ["Token 對照", "#tokens"],
] as const;

let requests: string[] = [];

/** Opens the gallery at `url`, as if the developer typed it. */
function openAt(url: string) {
  window.history.replaceState(null, "", url);
  return renderGallery();
}

function navLinks(): HTMLElement[] {
  return within(screen.getByRole("navigation", { name: "元件目錄" })).getAllByRole("link");
}

function currentLinks(): (string | null)[] {
  return navLinks()
    .filter((link) => link.hasAttribute("aria-current"))
    .map((link) => link.textContent);
}

beforeEach(() => {
  requests = [];
  server.events.on("request:start", ({ request }) => {
    requests.push(`${request.method} ${request.url}`);
  });
});

afterEach(() => {
  server.events.removeAllListeners();
  window.history.replaceState(null, "", "/");
  document.title = "";
  delete document.documentElement.dataset.theme;
});

describe("gallery nav", () => {
  it("is a nav named 元件目錄 with the eyebrow and thirty section links", () => {
    openAt("/dev/gallery");

    const nav = screen.getByRole("navigation", { name: "元件目錄" });
    expect(within(nav).getByText("DEV ONLY · /dev/gallery")).toBeInTheDocument();
    expect(navLinks().map((link) => [link.textContent, link.getAttribute("href")])).toEqual(
      LINKS.map(([name, href]) => [name, href]),
    );
    for (const [, href] of LINKS) {
      expect(document.getElementById(href.slice(1))?.tagName).toBe("SECTION");
    }
  });

  it("開啟帶錨點的網址時目錄標示該區塊: marks only the link of the URL's anchor as current", () => {
    openAt("/dev/gallery#badge");

    expect(screen.getByRole("link", { name: "Badge" })).toHaveAttribute("aria-current");
    expect(currentLinks()).toEqual(["Badge"]);
    expect(navLinks()).toHaveLength(31);
    expect(navLinks().filter((link) => !link.hasAttribute("aria-current"))).toHaveLength(30);
  });

  it("marks the 無權限與找不到 link at #blocked, and it points at the section of that name", () => {
    openAt("/dev/gallery#blocked");

    expect(navLinks()).toHaveLength(31);
    expect(currentLinks()).toEqual(["無權限與找不到"]);
    const target = document.getElementById("blocked");
    expect(target?.tagName).toBe("SECTION");
    expect(screen.getByRole("region", { name: "無權限與找不到" })).toBe(target);
  });

  it("目錄有指向追蹤碼的錨點: marks 追蹤碼 at #trace-id, between 無權限與找不到 and Token 對照", () => {
    openAt("/dev/gallery#trace-id");

    expect(navLinks()).toHaveLength(31);
    expect(currentLinks()).toEqual(["追蹤碼"]);
    const names = navLinks().map((link) => link.textContent);
    expect(names.indexOf("追蹤碼")).toBe(names.indexOf("無權限與找不到") + 1);
    expect(names.indexOf("Token 對照")).toBe(names.indexOf("追蹤碼") + 1);
    const target = document.getElementById("trace-id");
    expect(target?.tagName).toBe("SECTION");
    expect(screen.getByRole("region", { name: "追蹤碼" })).toBe(target);
  });

  it("marks the Metric link at #metric, between Card and Separator, pointing at that section", () => {
    openAt("/dev/gallery#metric");

    expect(navLinks()).toHaveLength(31);
    expect(currentLinks()).toEqual(["Metric"]);
    const names = navLinks().map((link) => link.textContent);
    expect(names.indexOf("Metric")).toBe(names.indexOf("Card") + 1);
    expect(names.indexOf("Separator")).toBe(names.indexOf("Metric") + 1);
    const target = document.getElementById("metric");
    expect(target?.tagName).toBe("SECTION");
    expect(screen.getByRole("region", { name: "Metric" })).toBe(target);
  });

  it.each(["Popover", "Toast"])(
    "marks the %s link at its anchor, between Dialog and Skeleton · Empty, pointing at that section",
    (name) => {
      const id = name.toLowerCase();
      openAt(`/dev/gallery#${id}`);

      expect(navLinks()).toHaveLength(31);
      expect(currentLinks()).toEqual([name]);
      const names = navLinks().map((link) => link.textContent);
      // Between Dialog and Skeleton · Empty, Popover then Toast, next to each other.
      const between = names.slice(names.indexOf("Dialog") + 1, names.indexOf("Skeleton · Empty"));
      expect(between).toContain("Popover");
      expect(names.indexOf("Toast")).toBe(names.indexOf("Popover") + 1);
      expect(between).toContain("Toast");
      const target = document.getElementById(id);
      expect(target?.tagName).toBe("SECTION");
      expect(screen.getByRole("region", { name })).toBe(target);
    },
  );

  it.each([
    ["Chip", "chip", "Status Pill"],
    ["Progress", "progress", "Skeleton · Empty"],
  ])(
    "目錄有指向 Chip 與 Progress 的錨點: marks %s at #%s, right after %s, pointing at that section",
    (name, id, before) => {
      openAt(`/dev/gallery#${id}`);

      expect(navLinks()).toHaveLength(31);
      expect(currentLinks()).toEqual([name]);
      const names = navLinks().map((link) => link.textContent);
      expect(names.indexOf(name)).toBe(names.indexOf(before) + 1);
      const target = document.getElementById(id);
      expect(target?.tagName).toBe("SECTION");
      expect(screen.getByRole("region", { name })).toBe(target);
    },
  );

  it.each([
    ["List Filter", "list-filter", "List Toolbar"],
    ["Sortable Table Head", "sort-head", "Data Table"],
  ])(
    "目錄有指向兩種列表控制項的錨點: marks %s at #%s, right after %s, pointing at that section",
    (name, id, before) => {
      openAt(`/dev/gallery#${id}`);

      expect(currentLinks()).toEqual([name]);
      const names = navLinks().map((link) => link.textContent);
      expect(names.indexOf(name)).toBe(names.indexOf(before) + 1);
      expect(screen.getByRole("region", { name })).toBe(document.getElementById(id));
    },
  );

  it.each([
    ["Color Dot", "color-dot", "Chip"],
    ["Accordion", "accordion", "Separator"],
    ["Tooltip", "tooltip", "Toast"],
  ])(
    "目錄有指向 Color Dot、Accordion 與 Tooltip 的錨點: marks %s at #%s, right after %s, pointing at that section",
    (name, id, before) => {
      openAt(`/dev/gallery#${id}`);

      expect(navLinks()).toHaveLength(31);
      expect(currentLinks()).toEqual([name]);
      expect(navLinks().filter((link) => !link.hasAttribute("aria-current"))).toHaveLength(30);
      const names = navLinks().map((link) => link.textContent);
      expect(names.indexOf(name)).toBe(names.indexOf(before) + 1);
      const target = document.getElementById(id);
      expect(target?.tagName).toBe("SECTION");
      expect(screen.getByRole("region", { name })).toBe(target);
    },
  );

  it("marks no link without an anchor", () => {
    openAt("/dev/gallery");

    expect(currentLinks()).toEqual([]);
  });

  it("follows the anchor when it changes", () => {
    openAt("/dev/gallery#badge");

    act(() => {
      window.history.replaceState(null, "", "/dev/gallery#card");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });

    expect(currentLinks()).toEqual(["Card"]);
  });

  it("sets the browser title to Label Suite — 元件展示", () => {
    openAt("/dev/gallery");

    expect(document.title).toBe("Label Suite — 元件展示");
  });

  it("sends no request while moving between sections and switching themes", async () => {
    const user = userEvent.setup();
    openAt("/dev/gallery");

    for (const [name] of LINKS) {
      await user.click(screen.getByRole("link", { name }));
    }
    await user.click(screen.getByRole("button", { name: "切換為深色模式" }));
    await user.click(screen.getByRole("button", { name: "切換為淺色模式" }));

    expect(window.location.hash).toBe("#tokens");
    expect(requests).toEqual([]);
  });
});
