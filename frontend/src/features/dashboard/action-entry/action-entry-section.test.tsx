/**
 * The three action entry cards of the no-task-role layout (spec dashboard
 * Scenario「行動入口卡文案與步驟」「行動入口卡切換語言」「缺少翻譯時不中斷互動」;
 * dashboard-shell design D4, D5; sidebar-task-role-disable design D6; spec
 * 02-01 Q24, Q25). Only card A has a button; cards B and C are notes: a
 * sentence where the button was, not a link and not focusable.
 */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage, i18n } from "@/lib/i18n";
import enDashboard from "@/lib/i18n/locales/en/dashboard.json";

import { ActionEntrySection } from "./action-entry-section";

/** Shows where the router is, so a test sees that nothing navigated. */
function Where() {
  const location = useLocation();
  return <output aria-label="location">{location.pathname}</output>;
}

/** Renders the section inside a router, since card A's button is a router link. */
function renderSection(focusOnMount = false, showLeaderCard = true) {
  return render(
    <MemoryRouter useTransitions={false} initialEntries={["/dashboard/dashboard"]}>
      <ActionEntrySection focusOnMount={focusOnMount} showLeaderCard={showLeaderCard} />
      <Where />
    </MemoryRouter>,
  );
}

/** Switches the interface to English. */
async function toEnglish(): Promise<void> {
  await act(async () => {
    await changeInterfaceLanguage("en");
  });
}

/** The three cards, each the article labelled by its title. */
function cards(): HTMLElement[] {
  return screen.getAllByRole("article");
}

/** The step names of one card, in list order. */
function stepNames(card: HTMLElement): string[] {
  const list = within(card).getByRole("list");
  return within(list)
    .getAllByRole("listitem")
    .map((item) => item.querySelector("strong")?.textContent ?? "");
}

interface CardText {
  /** The h3. */
  title: string;
  /** The line under the title. */
  description: string;
  /** The three step names, in order. */
  steps: string[];
  /** Card A's button text; cards B and C have none. */
  cta?: string;
  /** Cards B and C's sentence in the button's place. */
  note?: string;
}

const ZH: CardText[] = [
  {
    title: "建立標記專案",
    description: "上傳資料、設定標籤規則、指派團隊成員。",
    steps: ["建立任務", "上傳資料", "指派人員"],
    cta: "開始建立任務",
  },
  {
    title: "進行資料標記",
    description: "查看待辦任務，完成資料標記並送出結果。",
    steps: ["開啟任務", "進行標記", "送出標記"],
    note: "被加入任務擔任標記員之後，就能從側欄開始標記。",
  },
  {
    title: "進行標記審核",
    description: "逐標記員獨立審核，直接修正結果，歧異交付仲裁。",
    steps: ["審核標記", "修正或仲裁", "完成審核"],
    note: "被加入任務擔任審核員之後，就能從側欄開始審核。",
  },
];

const EN: CardText[] = [
  {
    title: "Create Labeling Project",
    description: "Upload data, set labeling rules, and assign team members.",
    steps: ["Create Task", "Upload Data", "Assign Team"],
    cta: "Start Creating Task",
  },
  {
    title: "Conduct Data Labeling",
    description: "View pending tasks, complete data labeling, and submit results.",
    steps: ["Open Task", "Annotate", "Submit Annotation"],
    note: "Once you're added to a task as an annotator, you can start annotating from the sidebar.",
  },
  {
    title: "Conduct Labeling Review",
    description:
      "Review each annotator independently, correct results directly, and arbitrate disputes.",
    steps: ["Review Annotations", "Correct or Arbitrate", "Complete Review"],
    note: "Once you're added to a task as a reviewer, you can start reviewing from the sidebar.",
  },
];

/** The one link on the section: card A's button to the task list. */
const HREFS = ["/task-management/task-list"];

/** Checks every card's title, description, step names and link text. */
function expectCards(expected: CardText[]): void {
  const found = cards();
  expect(found).toHaveLength(3);
  expected.forEach((text, index) => {
    const card = found[index];
    if (card === undefined) {
      throw new Error(`card ${String(index)} is missing`);
    }
    expect(within(card).getByRole("heading", { level: 3 })).toHaveTextContent(text.title);
    expect(card).toHaveAccessibleName(text.title);
    expect(within(card).getByText(text.description)).toBeInTheDocument();
    expect(stepNames(card)).toEqual(text.steps);
    expectBottom(card, text);
  });
}

/** Checks a card's bottom: card A's button, or cards B and C's sentence with no control. */
function expectBottom(card: HTMLElement, text: CardText): void {
  if (text.cta !== undefined) {
    expect(within(card).getByRole("link")).toHaveTextContent(text.cta);
    return;
  }
  expect(within(card).queryByRole("link")).toBeNull();
  expect(within(card).queryByRole("button")).toBeNull();
  const note = within(card).getByText(text.note ?? "");
  expect(note.tagName).toBe("P");
  expect(note).not.toHaveAttribute("tabindex");
  expect(note).not.toHaveAttribute("role");
}

afterEach(() => {
  // Restore the full English bundle after the missing-key test.
  i18n.removeResourceBundle("en", "dashboard");
  i18n.addResourceBundle("en", "dashboard", enDashboard);
});

describe("ActionEntrySection", () => {
  it("[02-01-S18] shows the section title, its subtitle and the three cards in Chinese", () => {
    renderSection();

    const region = screen.getByRole("region", { name: "開始你的第一個工作流程" });
    expect(region).toHaveAttribute("data-testid", "user-view");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("開始你的第一個工作流程");
    expect(screen.getByText("建立一個任務，或等專案負責人把你加入任務。")).toBeInTheDocument();
    expectCards(ZH);
  });

  it("sets the section title in the shared card heading at 600, the cards' titles not (#1176)", () => {
    renderSection();

    expect(screen.getByRole("heading", { level: 2 })).toHaveClass("heading-card", "font-semibold");
    for (const title of screen.getAllByRole("heading", { level: 3 })) {
      expect(title).not.toHaveClass("heading-card");
      expect(title).not.toHaveClass("font-heading");
    }
  });

  it("uses 送出 for card B's description, step 3 name and step 3 description", () => {
    renderSection();

    const cardB = cards()[1];
    if (cardB === undefined) {
      throw new Error("card B is missing");
    }
    expect(within(cardB).getByText("查看待辦任務，完成資料標記並送出結果。")).toBeInTheDocument();
    expect(within(cardB).getByText("送出標記")).toBeInTheDocument();
    expect(within(cardB).getByText("自我檢查標記一致性，送出標記結果")).toBeInTheDocument();
    expect(cardB.textContent).not.toContain("提交");
  });

  it("gives every card an ordered list of three steps, each with a name and a description", () => {
    renderSection();

    for (const card of cards()) {
      const list = within(card).getByRole("list");
      expect(list.tagName).toBe("OL");
      const items = within(list).getAllByRole("listitem");
      expect(items).toHaveLength(3);
      for (const item of items) {
        expect(item.querySelector("strong")?.textContent).not.toBe("");
        expect(item.querySelector("span")?.textContent).not.toBe("");
      }
    }
  });

  it("hides every icon from assistive technology", () => {
    const { container } = renderSection();

    const icons = container.querySelectorAll("svg");
    // Per card: one role icon, three step icons and two arrows.
    expect(icons).toHaveLength(18);
    for (const icon of Array.from(icons)) {
      expect(icon).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("[02-01-S02] gives only card A a button, a CTA link that is never disabled", () => {
    renderSection();

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links.map((link) => link.getAttribute("href"))).toEqual(HREFS);
    const [cardA] = cards();
    expect(cardA && within(cardA).getByRole("link")).toBe(links[0]);
    for (const link of links) {
      expect(link).not.toHaveAttribute("aria-disabled");
      expect(link).not.toHaveAttribute("disabled");
      expect(link).toHaveAttribute("data-variant", "cta");
    }
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("[02-01-S20] sends card A's button to the task list, and nothing links to the annotation list", () => {
    renderSection();

    expect(screen.getByRole("link", { name: "開始建立任務" })).toHaveAttribute(
      "href",
      "/task-management/task-list",
    );
    for (const link of screen.getAllByRole("link")) {
      expect(link.getAttribute("href")).not.toContain("/annotation/annotation-list");
    }
  });

  it("[02-01-S95] gives cards B and C no button: a click on the card goes nowhere, Tab reaches only card A's button, and the sentence is where the button was", async () => {
    const user = userEvent.setup();
    renderSection();
    const [, cardB, cardC] = cards();
    if (cardB === undefined || cardC === undefined) throw new Error("a card is missing");

    expect(within(cardB).getByText(ZH[1]?.note ?? "")).toBeInTheDocument();
    expect(within(cardC).getByText(ZH[2]?.note ?? "")).toBeInTheDocument();

    await user.click(cardB);
    await user.click(within(cardC).getByText(ZH[2]?.note ?? ""));
    expect(screen.getByRole("status", { name: "location" })).toHaveTextContent(
      "/dashboard/dashboard",
    );

    await user.tab();
    expect(screen.getByRole("link", { name: "開始建立任務" })).toHaveFocus();
    await user.tab();
    expect(cardB.contains(document.activeElement)).toBe(false);
    expect(cardC.contains(document.activeElement)).toBe(false);
  });

  it("places the sentence where the button was: the full-width bottom slot", () => {
    renderSection();
    const [, cardB] = cards();
    const note = cardB && within(cardB).getByText(ZH[1]?.note ?? "");

    expect(note).toHaveClass("mt-auto", "w-full", "text-muted-foreground", "text-center");
    expect(cardB?.lastElementChild).toBe(note);
  });

  it("puts no task, task type, output type or view in any link", () => {
    renderSection();

    for (const link of screen.getAllByRole("link")) {
      const url = new URL(link.getAttribute("href") ?? "", "http://localhost");
      for (const name of ["task", "task_id", "task_type", "output_type", "view"]) {
        expect(url.searchParams.has(name)).toBe(false);
      }
    }
  });

  it("[02-01-S19] switches every text to English without remounting", async () => {
    renderSection();

    await toEnglish();

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "Start Your First Workflow",
    );
    expect(
      screen.getByText("Create a task, or wait for a project lead to add you to one."),
    ).toBeInTheDocument();
    expectCards(EN);
    for (const card of cards()) {
      expect(card.textContent).not.toMatch(/[一-鿿]/);
    }
  });

  it("[02-01-S84] shows the Chinese text where one English key is missing, the rest in English", async () => {
    const { leader, ...otherCards } = enDashboard.entry.cards;
    const leaderWithoutTitle = Object.fromEntries(
      Object.entries(leader).filter(([key]) => key !== "title"),
    );
    i18n.removeResourceBundle("en", "dashboard");
    i18n.addResourceBundle("en", "dashboard", {
      ...enDashboard,
      entry: { ...enDashboard.entry, cards: { ...otherCards, leader: leaderWithoutTitle } },
    });
    renderSection();

    await toEnglish();

    const [cardA, cardB, cardC] = cards();
    expect(cardA && within(cardA).getByRole("heading", { level: 3 })).toHaveTextContent(
      "建立標記專案",
    );
    expect(cardA && within(cardA).getByRole("link")).toHaveTextContent("Start Creating Task");
    expect(cardB && within(cardB).getByRole("heading", { level: 3 })).toHaveTextContent(
      "Conduct Data Labeling",
    );
    expect(cardC && within(cardC).getByRole("heading", { level: 3 })).toHaveTextContent(
      "Conduct Labeling Review",
    );
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(HREFS);
  });

  it("makes the section title programmatically focusable, and focuses it only when asked", () => {
    const { unmount } = renderSection();
    const title = screen.getByRole("heading", { level: 2 });
    expect(title).toHaveAttribute("tabindex", "-1");
    expect(title).not.toHaveFocus();
    unmount();

    renderSection(true);
    expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
  });

  it("paints the role circles with the data colours, in shadowless cards", () => {
    renderSection();

    const [cardA, cardB, cardC] = cards();
    expect(cardA?.innerHTML).toContain("bg-[var(--data-role-emerald-bg)]");
    expect(cardB?.innerHTML).toContain("bg-[var(--data-role-violet-bg)]");
    expect(cardC?.innerHTML).toContain("bg-[var(--data-role-indigo-bg)]");
    for (const card of cards()) {
      expect(card).toHaveClass("shadow-none");
    }
  });
});

describe("ActionEntrySection without card A (權限設定關掉建立新任務或檢視任務列表)", () => {
  it("[02-01-S91] [02-01-S92] shows only cards B and C, with no 建立標記專案 and no 開始建立任務", () => {
    renderSection(false, false);

    const found = cards();
    expect(found).toHaveLength(2);
    expect(
      found.map((card) => within(card).getByRole("heading", { level: 3 }).textContent),
    ).toEqual(["進行資料標記", "進行標記審核"]);
    expect(screen.queryByText("建立標記專案")).not.toBeInTheDocument();
    expect(screen.queryByText("開始建立任務")).not.toBeInTheDocument();
  });

  it("[02-01-S93] says two entry points under the same section title", () => {
    renderSection(false, false);

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("開始你的第一個工作流程");
    expect(screen.getByText("等專案負責人把你加入任務，就能開始標記或審核。")).toBeInTheDocument();
    expect(
      screen.queryByText("建立一個任務，或等專案負責人把你加入任務。"),
    ).not.toBeInTheDocument();
  });

  it("[02-01-S94] says the English subtitle for two cards", async () => {
    await toEnglish();
    renderSection(false, false);

    expect(
      screen.getByText(
        "Once a project lead adds you to a task, you can start annotating or reviewing.",
      ),
    ).toBeInTheDocument();
  });

  it("keeps cards B and C's content and sentences as they are with three cards", () => {
    renderSection(false, false);

    const [cardB, cardC] = cards();
    if (cardB === undefined || cardC === undefined) throw new Error("a card is missing");
    for (const [card, text] of [
      [cardB, ZH[1]],
      [cardC, ZH[2]],
    ] as const) {
      if (text === undefined) throw new Error("no expected text");
      expect(within(card).getByText(text.description)).toBeInTheDocument();
      expect(stepNames(card)).toEqual(text.steps);
      expectBottom(card, text);
    }
  });

  it("[02-01-S95] 只剩兩張卡時沒有任何按鈕: no link at all, only the two sentences", () => {
    renderSection(false, false);

    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText(ZH[1]?.note ?? "")).toBeInTheDocument();
    expect(screen.getByText(ZH[2]?.note ?? "")).toBeInTheDocument();
  });

  it("splits two columns evenly from 768px and one column below", () => {
    renderSection(false, false);

    const grid = cards()[0]?.parentElement;
    if (grid === null || grid === undefined) throw new Error("no card grid");
    expect(grid).toHaveClass("grid-cols-1", "md:grid-cols-2");
    expect(grid).not.toHaveClass("md:grid-cols-3");
  });

  it("keeps three columns from 768px when all three cards show", () => {
    renderSection();

    const grid = cards()[0]?.parentElement;
    if (grid === null || grid === undefined) throw new Error("no card grid");
    expect(grid).toHaveClass("grid-cols-1", "md:grid-cols-3");
  });
});
