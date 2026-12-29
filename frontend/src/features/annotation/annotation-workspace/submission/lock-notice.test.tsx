/**
 * What an annotator is told of an answer that a review has locked
 * (annotation-answer-lock 4.1; spec 04-02 §作答被鎖住的兩種情況 第 1–4 條;
 * ui-design §鎖定提示): the words of each kind, in each language, and nothing else.
 */
import { act, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { LockNotice } from "./lock-notice";

const WORDS = {
  finalized: {
    "zh-TW": ["此標記結果已定稿", "作答內容已鎖定，無法再修改或送出。如有問題請聯絡專案負責人。"],
    en: [
      "This annotation is finalized",
      "Answers are locked and can no longer be edited or submitted. Contact the project leader if you have a question.",
    ],
  },
  in_review: {
    "zh-TW": ["此標記已進入審核", "審核員已開始處理這筆作答，內容已鎖定，無法再修改或送出。"],
    en: [
      "This annotation is under review",
      "A reviewer has started working on this answer. The content is locked and can no longer be edited or submitted.",
    ],
  },
} as const;

afterEach(() => changeInterfaceLanguage("zh-TW"));

describe.each([
  ["finalized", "info"],
  ["in_review", "warning"],
] as const)("%s", (lock, tone) => {
  it.each(["zh-TW", "en"] as const)(
    "says what and why, in its own colour (%s)",
    async (language) => {
      await act(() => changeInterfaceLanguage(language));
      render(<LockNotice id="notice" lock={lock} />);
      const [title, description] = WORDS[lock][language];

      const notice = screen.getByRole("note", { name: title });
      expect(notice).toHaveTextContent(new RegExp(`^${title}${description}$`));
      expect(notice).toHaveAttribute("data-variant", tone);
      expect(notice).toHaveAttribute("id", "notice");
      expect(notice.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
      expect(within(notice).queryAllByRole("button")).toEqual([]);
      expect(within(notice).queryAllByRole("link")).toEqual([]);
    },
  );
});

it.each(["round_closed", null] as const)("is not there for %s", (lock) => {
  const { container } = render(<LockNotice id="notice" lock={lock} />);

  expect(container).toBeEmptyDOMElement();
});
