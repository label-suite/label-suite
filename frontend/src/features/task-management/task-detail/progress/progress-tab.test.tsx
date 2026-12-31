/**
 * The frame of 「標記進度」 (leader-rulings ui-design §頁面與路由, §到 #1258 為止).
 * The sentence at the top and the one of a draft are taken out by #1258.
 */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage, type AppLanguage } from "@/lib/i18n";

import { renderInRouter } from "../task-detail-render.test-helper";
import { ProgressTab } from "./progress-tab";

const HREF = "/task-management/task-detail?task_id=T";

async function renderTab(language: AppLanguage, isDraft: boolean) {
  await changeInterfaceLanguage(language);
  const onOverview = vi.fn();
  renderInRouter(
    <ProgressTab
      isDraft={isDraft}
      rulings={<p>RULINGS</p>}
      exceptions={<p>EXCEPTIONS</p>}
      overviewHref={HREF}
      onOverview={onOverview}
    />,
  );
  return onOverview;
}

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

describe("標記進度", () => {
  it.each([
    ["zh-TW", "每位成員的進度之後開放，這裡先處理裁定與例外。"],
    ["en", "Progress per member comes later. For now, handle rulings and exceptions here."],
  ] as const)(
    "%s: one line at the top, then the rulings and the exceptions",
    async (language, line) => {
      await renderTab(language, false);

      expect(document.body.textContent).toBe(`${line}RULINGSEXCEPTIONS`);
    },
  );

  it.each([
    ["zh-TW", "發布之後，這裡會列出要裁定與處置的項目。", "回到概覽"],
    ["en", "After publishing, items to rule on and handle are listed here.", "Back to overview"],
  ] as const)(
    "%s: a draft has one sentence and the way back, and neither block",
    async (language, sentence, back) => {
      const onOverview = await renderTab(language, true);

      expect(document.body.textContent).toBe(`${sentence}${back}`);
      const link = screen.getByRole("link", { name: back });
      expect(link).toHaveAttribute("href", HREF);
      await userEvent.click(link);
      expect(onOverview).toHaveBeenCalledOnce();
    },
  );
});
