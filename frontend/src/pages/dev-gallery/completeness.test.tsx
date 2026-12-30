/**
 * The gallery's completeness test (design D10), in two layers:
 *
 * 1. at run time, the catalog's keys equal every declared value array;
 * 2. the rendered page shows one `[data-gallery-item]` per declared value, and
 *    every primitive file in src/components/ui/ has a section on the page.
 *
 * The page is imported from the dev-gallery entry, so the devGallery namespace
 * is registered the same way as at runtime (design D7).
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { alertVariantValues } from "@/components/ui/alert";
import { badgeVariantValues } from "@/components/ui/badge";
import { buttonSizeValues, buttonVariantValues } from "@/components/ui/button";
import { chipSelectionValues } from "@/components/ui/chip";
import { dialogSizeValues } from "@/components/ui/dialog";
import { separatorOrientationValues } from "@/components/ui/separator";
import { sheetSideValues } from "@/components/ui/sheet";
import { skeletonAnimationValues } from "@/components/ui/skeleton";
import { statusPillToneValues } from "@/components/ui/status-pill";
import { toastVariantValues } from "@/components/ui/toast";
import { server } from "@/test/msw-server";

import { renderGallery } from "./render-gallery.test-helper";
import {
  accordionSampleValues,
  blockedSampleValues,
  breadcrumbSampleValues,
  buttonStateValues,
  cardPartValues,
  colorDotSampleValues,
  contentTabsSampleValues,
  dataTableSampleValues,
  dialogSampleValues,
  emptySampleValues,
  inputStateValues,
  labelSampleValues,
  listFilterSampleValues,
  listToolbarSampleValues,
  metricSampleValues,
  paginationSampleValues,
  popoverSampleValues,
  progressSampleValues,
  rulingSampleValues,
  sortHeadSampleValues,
  switchStateValues,
  textareaSampleValues,
  tooltipSampleValues,
  traceIdSampleValues,
  variantCatalog,
} from "./variant-catalog";

/**
 * Primitive file -> the id of the section that shows it (design D10). This is
 * the one place to update when a primitive is added to src/components/ui/.
 */
const PRIMITIVE_SECTIONS: Record<string, string> = {
  "button.tsx": "button",
  "input.tsx": "input",
  "label.tsx": "label",
  "switch.tsx": "switch",
  "badge.tsx": "badge",
  "status-pill.tsx": "status-pill",
  "chip.tsx": "chip",
  "color-dot.tsx": "color-dot",
  "alert.tsx": "alert",
  "card.tsx": "card",
  "content-tabs.tsx": "content-tabs",
  "data-table.tsx": "data-table",
  "list-toolbar.tsx": "list-toolbar",
  "pagination.tsx": "pagination",
  "sheet.tsx": "sheet",
  "breadcrumb.tsx": "breadcrumb",
  "metric.tsx": "metric",
  "separator.tsx": "separator",
  "accordion.tsx": "accordion",
  "dialog.tsx": "dialog",
  "popover.tsx": "popover",
  "toast.tsx": "toast",
  "tooltip.tsx": "tooltip",
  "textarea.tsx": "input",
  "skeleton.tsx": "states",
  "empty.tsx": "states",
  "progress.tsx": "progress",
};

/** Every primitive source file; the primitives' own tests are excluded. */
const primitiveModules = import.meta.glob([
  "/src/components/ui/*.tsx",
  "!/src/components/ui/*.test.tsx",
]);

/** The primitives' own test files, to show they exist and are not counted. */
const primitiveTestModules = import.meta.glob("/src/components/ui/*.test.tsx");

function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

const primitiveFiles = Object.keys(primitiveModules).map(fileName);

/** One declared value set: which component, which axis, which values. */
interface Declared {
  /** The component part of the item id, e.g. `button`. */
  component: string;
  /** The axis part of the item id, e.g. `variant`. */
  axis: string;
  /** The declared values, read at run time. */
  values: readonly string[];
}

const DECLARED: Declared[] = [
  { component: "button", axis: "variant", values: buttonVariantValues },
  { component: "button", axis: "size", values: buttonSizeValues },
  { component: "button", axis: "state", values: buttonStateValues },
  { component: "input", axis: "state", values: inputStateValues },
  { component: "textarea", axis: "sample", values: textareaSampleValues },
  { component: "label", axis: "sample", values: labelSampleValues },
  { component: "switch", axis: "state", values: switchStateValues },
  { component: "badge", axis: "variant", values: badgeVariantValues },
  { component: "status-pill", axis: "tone", values: statusPillToneValues },
  { component: "chip", axis: "selection", values: chipSelectionValues },
  { component: "color-dot", axis: "sample", values: colorDotSampleValues },
  { component: "alert", axis: "variant", values: alertVariantValues },
  { component: "card", axis: "part", values: cardPartValues },
  { component: "metric", axis: "sample", values: metricSampleValues },
  { component: "separator", axis: "orientation", values: separatorOrientationValues },
  { component: "accordion", axis: "sample", values: accordionSampleValues },
  { component: "dialog", axis: "size", values: dialogSizeValues },
  { component: "dialog", axis: "sample", values: dialogSampleValues },
  { component: "popover", axis: "sample", values: popoverSampleValues },
  { component: "toast", axis: "variant", values: toastVariantValues },
  { component: "tooltip", axis: "sample", values: tooltipSampleValues },
  { component: "sheet", axis: "side", values: sheetSideValues },
  { component: "breadcrumb", axis: "sample", values: breadcrumbSampleValues },
  { component: "content-tabs", axis: "sample", values: contentTabsSampleValues },
  { component: "list-toolbar", axis: "sample", values: listToolbarSampleValues },
  { component: "list-filter", axis: "sample", values: listFilterSampleValues },
  { component: "data-table", axis: "sample", values: dataTableSampleValues },
  { component: "sort-head", axis: "sample", values: sortHeadSampleValues },
  { component: "pagination", axis: "sample", values: paginationSampleValues },
  { component: "skeleton", axis: "animation", values: skeletonAnimationValues },
  { component: "empty", axis: "sample", values: emptySampleValues },
  { component: "progress", axis: "sample", values: progressSampleValues },
  { component: "blocked-screen", axis: "kind", values: blockedSampleValues },
  { component: "ruling", axis: "sample", values: rulingSampleValues },
  { component: "trace-id-line", axis: "context", values: traceIdSampleValues },
];

function itemSelector(component: string, axis: string, value: string): string {
  return `[data-gallery-item="${component}:${axis}:${value}"]`;
}

/** Throws, naming every value of `declared` that has no item on the page. */
function assertEveryValueShown(page: HTMLElement, declared: Declared): void {
  const missing = declared.values.filter(
    (value) => page.querySelector(itemSelector(declared.component, declared.axis, value)) === null,
  );
  if (missing.length > 0) {
    throw new Error(
      `${declared.component} declares ${declared.axis} values the gallery does not show: ${missing.join(", ")}`,
    );
  }
}

/** Throws, naming every primitive file without a mapped section on the page. */
function assertEveryPrimitiveShown(page: HTMLElement, files: readonly string[]): void {
  const problems = files.flatMap((file) => {
    const sectionId = PRIMITIVE_SECTIONS[file];
    if (sectionId === undefined) {
      return [`${file} has no entry in the primitive -> section table`];
    }
    return page.querySelector(`section#${sectionId}`) === null
      ? [`${file} has no section #${sectionId} on the gallery`]
      : [];
  });
  if (problems.length > 0) {
    throw new Error(problems.join("\n"));
  }
}

describe("variant catalog (layer 1)", () => {
  it.each([
    ["button variant", variantCatalog.button.variant, buttonVariantValues],
    ["button size", variantCatalog.button.size, buttonSizeValues],
    ["button state", variantCatalog.button.state, buttonStateValues],
    ["input state", variantCatalog.input.state, inputStateValues],
    ["textarea sample", variantCatalog.textarea.sample, textareaSampleValues],
    ["label sample", variantCatalog.label.sample, labelSampleValues],
    ["switch state", variantCatalog.switch.state, switchStateValues],
    ["badge variant", variantCatalog.badge.variant, badgeVariantValues],
    ["status-pill tone", variantCatalog.statusPill.tone, statusPillToneValues],
    ["chip selection", variantCatalog.chip.selection, chipSelectionValues],
    ["color-dot sample", variantCatalog.colorDot.sample, colorDotSampleValues],
    ["alert variant", variantCatalog.alert.variant, alertVariantValues],
    ["card part", variantCatalog.card.part, cardPartValues],
    ["metric sample", variantCatalog.metric.sample, metricSampleValues],
    ["separator orientation", variantCatalog.separator.orientation, separatorOrientationValues],
    ["accordion sample", variantCatalog.accordion.sample, accordionSampleValues],
    ["dialog size", variantCatalog.dialog.size, dialogSizeValues],
    ["dialog sample", variantCatalog.dialog.sample, dialogSampleValues],
    ["popover sample", variantCatalog.popover.sample, popoverSampleValues],
    ["toast variant", variantCatalog.toast.variant, toastVariantValues],
    ["tooltip sample", variantCatalog.tooltip.sample, tooltipSampleValues],
    ["sheet side", variantCatalog.sheet.side, sheetSideValues],
    ["breadcrumb sample", variantCatalog.breadcrumb.sample, breadcrumbSampleValues],
    ["content-tabs sample", variantCatalog.contentTabs.sample, contentTabsSampleValues],
    ["list-toolbar sample", variantCatalog.listToolbar.sample, listToolbarSampleValues],
    ["list-filter sample", variantCatalog.listFilter.sample, listFilterSampleValues],
    ["sort-head sample", variantCatalog.sortHead.sample, sortHeadSampleValues],
    ["data-table sample", variantCatalog.dataTable.sample, dataTableSampleValues],
    ["pagination sample", variantCatalog.pagination.sample, paginationSampleValues],
    ["skeleton animation", variantCatalog.skeleton.animation, skeletonAnimationValues],
    ["empty sample", variantCatalog.empty.sample, emptySampleValues],
    ["progress sample", variantCatalog.progress.sample, progressSampleValues],
  ] as const)("has exactly the declared %s values", (_label, demos, values) => {
    expect(new Set(Object.keys(demos))).toEqual(new Set(values));
  });
});

describe("DevGalleryPage Empty samples (component-gallery, Empty 區塊有整頁樣本)", () => {
  it("declares the panel, compact, cell and page samples in this order", () => {
    expect([...emptySampleValues]).toEqual(["panel", "compact", "cell", "page"]);
  });
});

describe("DevGalleryPage completeness (layer 2)", () => {
  it("shows one item per declared value, named by the value", () => {
    const page = renderGallery().container;

    for (const declared of DECLARED) {
      expect(() => {
        assertEveryValueShown(page, declared);
      }).not.toThrow();
    }
    // The Dialog samples are buttons named by their value too, so look in the Button section.
    const buttons = screen.getByRole("region", { name: "Button" });
    for (const declared of DECLARED.filter(({ component }) => component === "button")) {
      for (const value of declared.values) {
        const item = page.querySelector(itemSelector("button", declared.axis, value));
        expect(item).toHaveTextContent(new RegExp(`^${value}$`));
        expect(within(buttons).getByRole("button", { name: value })).toBe(item);
      }
    }
    for (const value of badgeVariantValues) {
      expect(page.querySelector(itemSelector("badge", "variant", value))).toHaveTextContent(
        new RegExp(`^${value}$`),
      );
    }
    for (const value of alertVariantValues) {
      expect(page.querySelector(itemSelector("alert", "variant", value))).toHaveTextContent(
        new RegExp(`^${value}：`),
      );
    }
    const labelSample = page.querySelector<HTMLElement>(itemSelector("label", "sample", "field"));
    expect(labelSample).not.toBeNull();
    if (labelSample !== null) {
      expect(within(labelSample).getByRole("textbox", { name: "電子郵件" })).toBeInTheDocument();
    }
    for (const value of separatorOrientationValues) {
      const sample = page.querySelector(itemSelector("separator", "orientation", value));
      expect(sample).toHaveTextContent(value);
      expect(sample?.querySelector(`[data-slot="separator"]`)).toHaveAttribute(
        "data-orientation",
        value,
      );
    }
    const inputNames = { default: "預設", invalid: "驗證錯誤", disabled: "停用" };
    for (const value of inputStateValues) {
      const item = page.querySelector<HTMLElement>(itemSelector("input", "state", value));
      expect(item).not.toBeNull();
      if (item === null) continue;
      expect(within(item).getByLabelText(inputNames[value])).toBeInTheDocument();
    }
    for (const value of skeletonAnimationValues) {
      const item = page.querySelector(itemSelector("skeleton", "animation", value));
      expect(item).toHaveTextContent(new RegExp(`^${value}$`));
      const bars = item?.querySelectorAll(`[data-slot="skeleton"]`) ?? [];
      expect(bars.length).toBeGreaterThan(0);
      for (const bar of bars) {
        expect(bar).toHaveAttribute("data-animation", value);
      }
    }
  });

  it("shows exactly one Metric sample in its section, label above value", () => {
    renderGallery();

    const section = screen.getByRole("region", { name: "Metric" });
    const items = section.querySelectorAll("[data-gallery-item]");
    expect(items).toHaveLength(1);
    const tiles = section.querySelectorAll(`[data-slot="metric"]`);
    expect(tiles).toHaveLength(1);
    const label = within(section).getByText("總用戶");
    const value = within(section).getByText("128 人");
    expect(label.compareDocumentPosition(value) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("Content Tabs 區塊展示連結型與按鈕型: a link row with a selected tab, and a button group that presses in place", async () => {
    const user = userEvent.setup();
    renderGallery();
    const section = screen.getByRole("region", { name: "Content Tabs" });
    expect(contentTabsSampleValues).toEqual(["links", "buttons", "arrowKeys"]);
    expect(section.querySelectorAll("[data-gallery-item]")).toHaveLength(3);

    const links = within(section).getByRole("tablist", { name: "範例分頁" });
    expect(
      within(links)
        .getAllByRole("tab")
        .every((tab) => tab.tagName === "A"),
    ).toBe(true);
    expect(within(links).getByRole("tab", { name: "第一個分頁" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const group = within(section).getByRole("group");
    const [first, second] = within(group).getAllByRole("button");
    if (first === undefined || second === undefined) throw new Error("two buttons expected");
    expect(first).toHaveAttribute("aria-pressed", "true");
    expect(second).toHaveAttribute("aria-pressed", "false");
    const address = window.location.href;

    await user.click(second);

    expect(second).toHaveAttribute("aria-pressed", "true");
    expect(first).toHaveAttribute("aria-pressed", "false");
    expect(window.location.href).toBe(address);
  });

  it("Content Tabs 區塊展示方向鍵巡覽: a tablist with a roving tabindex whose right arrow moves focus and selection, wrapping", async () => {
    const user = userEvent.setup();
    renderGallery();
    const section = screen.getByRole("region", { name: "Content Tabs" });
    const item = section.querySelector<HTMLElement>(
      itemSelector("content-tabs", "sample", "arrowKeys"),
    );
    if (item === null) throw new Error("the arrow-key sample is on the page");

    const list = within(item).getByRole("tablist", { name: "範例方向鍵分頁" });
    const tabs = within(list).getAllByRole("tab");
    expect(tabs).toHaveLength(3);
    expect(tabs.map((each) => each.getAttribute("tabIndex"))).toEqual(["0", "-1", "-1"]);
    const [first, second, third] = tabs;
    if (first === undefined || second === undefined || third === undefined) {
      throw new Error("three tabs expected");
    }

    first.focus();
    await user.keyboard("{ArrowRight}");
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute("aria-selected", "true");
    expect(first).toHaveAttribute("aria-selected", "false");
    expect(tabs.map((each) => each.getAttribute("tabIndex"))).toEqual(["-1", "0", "-1"]);

    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute("aria-selected", "true");
  });

  it("derives each section's count from the declared values", () => {
    renderGallery();

    const counts = {
      Button: "variant × 16 · size × 6 · 狀態 × 2",
      Input: "狀態 × 3",
      Badge: "variant × 7",
      "Status Pill": `tone × ${String(statusPillToneValues.length)}`,
      Chip: "selection × 2",
      Alert: "variant × 4",
      Card: "header · content · footer",
      Separator: "horizontal · vertical",
      Toast: "variant × 4",
      無權限與找不到: "樣本 × 3",
      "Content Tabs": `樣本 × ${String(contentTabsSampleValues.length)}`,
      "List Filter": "樣本 × 6",
    };
    for (const [section, count] of Object.entries(counts)) {
      expect(within(screen.getByRole("region", { name: section })).getByText(count)).toBeVisible();
    }
  });

  it("新原語各有一個區塊: names each of the thirty sections with an h2, in order", () => {
    renderGallery();

    const titles = [
      "Button",
      "Input",
      "Label",
      "Switch",
      "Badge",
      "Status Pill",
      "Chip",
      "Color Dot",
      "Alert",
      "Card",
      "Metric",
      "Separator",
      "Accordion",
      "Dialog",
      "Popover",
      "Toast",
      "Tooltip",
      "Skeleton · Empty",
      "Progress",
      "Sheet",
      "Breadcrumb",
      "Content Tabs",
      "List Toolbar",
      "List Filter",
      "Data Table",
      "Sortable Table Head",
      "Pagination",
      "裁定",
      "無權限與找不到",
      "追蹤碼",
      "Token 對照",
    ];
    // The blocked-screen samples are regions with level-two titles too, nested
    // inside their section; the gallery's sections are the outermost regions.
    const regions = screen.getAllByRole("region");
    const sections = regions.filter(
      (region) => !regions.some((other) => other !== region && other.contains(region)),
    );
    expect(
      sections.map(
        (section) => within(section).getAllByRole("heading", { level: 2 })[0]?.textContent,
      ),
    ).toEqual(titles);
    expect(titles).toHaveLength(31);
    for (const title of titles) {
      const region = screen.getByRole("region", { name: title });
      expect(region.tagName).toBe("SECTION");
    }
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("元件展示");
  });

  it("fails and names the value when Button declares a variant the gallery lacks", () => {
    const page = renderGallery().container;

    expect(() => {
      assertEveryValueShown(page, {
        component: "button",
        axis: "variant",
        values: [...buttonVariantValues, "link"],
      });
    }).toThrow(/button declares variant values the gallery does not show: link/);
  });

  it("has a section for every primitive file", () => {
    const page = renderGallery().container;

    expect(primitiveFiles.length).toBeGreaterThan(0);
    expect(() => {
      assertEveryPrimitiveShown(page, primitiveFiles);
    }).not.toThrow();
  });

  it("fails and names the file when a primitive has no section", () => {
    const page = renderGallery().container;

    expect(() => {
      assertEveryPrimitiveShown(page, [...primitiveFiles, "foo.tsx"]);
    }).toThrow(/foo\.tsx/);
  });

  it("does not count the primitives' test files as primitives", () => {
    const testFiles = Object.keys(primitiveTestModules).map(fileName);

    expect(testFiles).toEqual(expect.arrayContaining(["button.test.tsx", "input.test.tsx"]));
    expect(primitiveFiles.filter((file) => file.endsWith(".test.tsx"))).toEqual([]);
    const page = renderGallery().container;
    expect(() => {
      assertEveryPrimitiveShown(page, primitiveFiles);
    }).not.toThrow();
  });

  it("does not show the test illustration from the artifact", () => {
    renderGallery();

    expect(screen.queryByText(/完整性測試擋下漏寫的 variant/)).not.toBeInTheDocument();
    expect(screen.queryByText(/示意/)).not.toBeInTheDocument();
  });

  it("opens a sample dialog for each size and the divided actions row, and Esc gives focus back", async () => {
    const user = userEvent.setup();
    renderGallery();
    const section = screen.getByRole("region", { name: "Dialog" });
    expect(section).toHaveTextContent("size × 4");
    const samples = [
      ...dialogSizeValues.map((value) => ({ axis: "size", value, size: value })),
      ...dialogSampleValues.map((value) => ({ axis: "sample", value, size: "default" })),
    ];
    expect(samples.map(({ value }) => value)).toEqual(["sm", "default", "lg", "xl", "divided"]);
    expect(
      Array.from(section.querySelectorAll("[data-gallery-item]")).map((item) =>
        item.getAttribute("data-gallery-item"),
      ),
    ).toEqual(samples.map(({ axis, value }) => `dialog:${axis}:${value}`));

    for (const { value, size } of samples) {
      const open = within(section).getByRole("button", { name: value });
      await user.click(open);
      const dialog = screen.getByRole("dialog", { name: "對話框標題" });
      expect(dialog).toHaveAttribute("data-size", size);
      const footer = dialog.querySelector('[data-slot="dialog-footer"]');
      expect(footer?.classList.contains("border-t")).toBe(value === "divided");
      await user.keyboard("{Escape}");

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(open).toHaveFocus();
    }
  });

  it("shows the Switch off, on, disabled and with its focus outline, each named", () => {
    renderGallery();

    const section = screen.getByRole("region", { name: "Switch" });
    expect(within(section).getByRole("switch", { name: "關" })).not.toBeChecked();
    expect(within(section).getByRole("switch", { name: "開" })).toBeChecked();
    expect(within(section).getByRole("switch", { name: "停用中" })).toBeDisabled();
    expect(within(section).getByRole("switch", { name: "焦點外框" }).className).toMatch(
      /(?:^|\s)outline-ring(?:\s|$)/,
    );
  });

  it("ties the invalid sample to its error message and disables the disabled one", () => {
    renderGallery();

    const invalid = screen.getByLabelText("驗證錯誤");
    expect(invalid).toHaveAttribute("aria-invalid", "true");
    expect(invalid).toHaveAccessibleDescription("這一欄的格式不正確");
    expect(invalid).toHaveValue("abc");
    expect(screen.getByLabelText("停用")).toBeDisabled();
    expect(screen.getByLabelText("停用")).toHaveValue("不能編輯");
    expect(screen.getByLabelText("預設")).toHaveAttribute("placeholder", "輸入文字");
  });

  it("opens a sample sheet from each side, and Esc gives focus back", async () => {
    const user = userEvent.setup();
    renderGallery();
    const section = screen.getByRole("region", { name: "Sheet" });

    for (const side of sheetSideValues) {
      const item = section.querySelector<HTMLElement>(itemSelector("sheet", "side", side));
      expect(item).not.toBeNull();
      if (item === null) continue;
      const open = within(item).getByRole("button", { name: side });
      await user.click(open);
      expect(screen.getByRole("dialog", { name: "面板標題" })).toHaveAttribute("data-side", side);
      await user.keyboard("{Escape}");
      expect(open).toHaveFocus();
    }
  });

  it("shows the list primitives as one working sample each", () => {
    renderGallery();

    expect(screen.getByRole("tablist", { name: "範例分頁" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "搜尋範例" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "範例表格" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "範例分頁器" })).toBeInTheDocument();
  });
});

describe("展示頁展示 Accordion、Color Dot、Tooltip 與 Textarea", () => {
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

  it("Accordion 區塊可多個同時展開: both panels open, each trigger controls its region, and the first closes alone", async () => {
    const user = userEvent.setup();
    renderGallery();
    const section = screen.getByRole("region", { name: "Accordion" });
    expect(section.querySelectorAll("[data-gallery-item]")).toHaveLength(1);
    const [first, second] = within(section).getAllByRole("button");
    if (first === undefined || second === undefined) throw new Error("two triggers expected");
    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(second).toHaveAttribute("aria-expanded", "false");

    await user.click(first);
    await user.click(second);

    for (const trigger of [first, second]) {
      expect(trigger).toHaveAttribute("aria-expanded", "true");
      const region = document.getElementById(trigger.getAttribute("aria-controls") ?? "");
      expect(region).toHaveAttribute("role", "region");
      expect(region).toBeVisible();
    }

    await user.click(first);

    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(second).toHaveAttribute("aria-expanded", "true");
  });

  it("Tooltip 區塊以鍵盤開關: Tab shows the bubble that describes the trigger, Esc hides it and keeps focus", async () => {
    const user = userEvent.setup();
    renderGallery();
    const section = screen.getByRole("region", { name: "Tooltip" });
    // The "?" help sample, then the nav-hint sample (sidebar-task-role-disable task 2.1).
    expect(section.querySelectorAll("[data-gallery-item]")).toHaveLength(2);
    const trigger = within(section).getByRole("button", { name: "說明" });
    expect(screen.queryByRole("tooltip")).toBeNull();

    // Tab through the page from the top until the trigger has focus.
    for (let presses = 0; presses < 300 && document.activeElement !== trigger; presses += 1) {
      await user.tab();
    }
    expect(trigger).toHaveFocus();

    const bubble = await screen.findByRole("tooltip");
    expect(bubble).toHaveTextContent("說明泡泡在觸發鈕上方，按 Esc 收起。");
    expect(trigger).toHaveAttribute("aria-describedby", bubble.id);

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("Color Dot 與 Textarea 的樣本: one dot in a sample colour, a labelled Textarea in Input, no request", () => {
    renderGallery();

    const colorDot = screen.getByRole("region", { name: "Color Dot" });
    expect(colorDot.querySelectorAll("[data-gallery-item]")).toHaveLength(1);
    const dots = colorDot.querySelectorAll<HTMLElement>(`[data-slot="color-dot"]`);
    expect(dots).toHaveLength(1);
    expect(dots[0]?.style.backgroundColor).not.toBe("");

    const input = screen.getByRole("region", { name: "Input" });
    const textarea = within(input).getByRole("textbox", { name: "多行文字" });
    expect(textarea.tagName).toBe("TEXTAREA");
    expect(within(input).getByText("狀態 × 3")).toBeVisible();
    expect(requests).toEqual([]);
  });
});
