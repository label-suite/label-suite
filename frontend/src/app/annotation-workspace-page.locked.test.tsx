/**
 * An answer that a review has locked, as it is opened and as the keys are
 * pressed (annotation-answer-lock 4.2, 4.3; spec 04-02 §作答被鎖住的兩種情況):
 * why it is locked, what he submitted, and nothing of the review itself. What is
 * said comes from the platform's one reason; MSW only drives the screen.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import type {
  AnnotationAnswerLock,
  AnnotationOutputData,
} from "@/api/generated/label-suite.schemas";
import {
  EIGHT,
  FREE_TEXT,
  SINGLE,
  input,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  idOf,
  workspaceUrl,
  type WorkspaceBackend,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { currentQuery, openAt } from "./annotation-list-page.test-helper";
import {
  answeringBackend,
  card,
  choice,
  notice,
  noticed,
  open,
  press,
  row,
  saveButton,
  savedAt,
  settled,
  status,
  submitButton,
  textBox,
  withText,
  writesOf,
} from "./annotation-workspace-page.answers.test-helper";

const LANGUAGES = ["zh-TW", "en"] as const;
type Language = (typeof LANGUAGES)[number];
type ReviewLock = Exclude<AnnotationAnswerLock, "round_closed">;

const WORDS: Record<ReviewLock, Record<Language, { title: string; why: string; state: string }>> = {
  finalized: {
    "zh-TW": {
      title: "此標記結果已定稿",
      why: "作答內容已鎖定，無法再修改或送出。如有問題請聯絡專案負責人。",
      state: "已定稿，不再自動儲存",
    },
    en: {
      title: "This annotation is finalized",
      why: "Answers are locked and can no longer be edited or submitted. Contact the project leader if you have a question.",
      state: "Finalized — autosave stopped.",
    },
  },
  in_review: {
    "zh-TW": {
      title: "此標記已進入審核",
      why: "審核員已開始處理這筆作答，內容已鎖定，無法再修改或送出。",
      state: "審核中，不再自動儲存",
    },
    en: {
      title: "This annotation is under review",
      why: "A reviewer has started working on this answer. The content is locked and can no longer be edited or submitted.",
      state: "Under review — autosave stopped.",
    },
  },
};
/** What is told when a key is pressed that would save or submit. */
const TOLD = {
  finalized: {
    "zh-TW": "此標記結果已定稿，無法再修改或送出",
    en: "This annotation is finalized and can no longer be edited or submitted.",
  },
  in_review: {
    "zh-TW": "此標記已進入審核，無法再修改或送出",
    en: "This annotation is under review and can no longer be edited or submitted.",
  },
} as const;
const ROUND_OVER = {
  "zh-TW": "這一回合已經結束，不能再修改或送出。",
  en: "This round has ended. You can no longer change or submit this item.",
} as const;
const SUBMITTED_AT = "2026-12-22T02:00:00.000Z";

let backend: WorkspaceBackend;

beforeEach(() => {
  backend = answeringBackend();
  withText(backend);
});

const output = (outputType: string, value: AnnotationOutputData["value"]) => ({
  outputType,
  value,
  bypassed: false,
  bypassReason: "",
});

/** He submitted 「negative」, the second of the two labels, and a text to the n-th item. */
function submitted(n = 1, lock?: AnnotationAnswerLock): void {
  backend.submitted.add(n);
  backend.stored.set(n, {
    status: "submitted",
    savedAt: SUBMITTED_AT,
    version: 1,
    outputs: [
      output(SINGLE.key, { paths: [["negative"]] }),
      output(FREE_TEXT.key, { text: "CANARY-先前送出的" }),
    ],
  });
  if (lock !== undefined) backend.locks.set(n, lock);
}

const lockNotice = () => screen.queryByTestId("ws-lock-notice");
const note = () => screen.queryByTestId("ws-action-note")?.textContent ?? null;
const speak = async (language: Language) => {
  await act(() => changeInterfaceLanguage(language));
  await settled();
};

/** The notice, the padlock's line and the two buttons say this lock and no other thing. */
function expectLocked(lock: ReviewLock, language: Language = "zh-TW"): void {
  const { title, why, state } = WORDS[lock][language];
  const shown = screen.getByRole("note", { name: title });
  expect(shown).toHaveTextContent(new RegExp(`^${title}${why}$`));
  expect(shown).toHaveAttribute("data-variant", lock === "finalized" ? "info" : "warning");
  // Above the question, and in the content that scrolls.
  const question = screen.getByText(/^CANARY-題目 \d$/);
  expect(shown.compareDocumentPosition(question)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(status()).toBe(state);
  expect(screen.getByTestId("ws-autosave-lock")).toHaveAttribute("aria-hidden", "true");
  expect(screen.queryByTestId("ws-autosave-dot")).toBeNull();
  expect(note()).toBeNull();
  for (const button of [saveButton(), submitButton()]) {
    expect(button).toBeVisible();
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription(
      expect.stringContaining(`${title} ${why}`) as string,
    );
    // The title and the text each by their own id: a notice with a name of its own may give only that.
    const ids = button.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(ids.slice(-2).map((id) => document.getElementById(id)?.textContent)).toEqual([
      title,
      why,
    ]);
  }
  expect(within(card()).queryAllByRole("button")).toEqual([]);
}

describe("打開就鎖住", () => {
  it.each(LANGUAGES)("[04-02-S148] 已定稿會鎖住 (%s)", async (language) => {
    submitted(1, "finalized");
    await open();
    await speak(language);

    expectLocked("finalized", language);
    expect(lockNotice()).not.toHaveTextContent(/審核員|reviewer/i);
  });

  // A dry run that is finalized already reaches the page with the very same reason.
  it.each(LANGUAGES)("[04-02-S150] 審核中會鎖住 (%s)", async (language) => {
    submitted(1, "in_review");
    await open();
    await speak(language);

    expectLocked("in_review", language);
  });

  it("[04-02-S155] 兩鎖同時成立以定稿為準: nothing of a review under way is said", async () => {
    submitted(1, "finalized");
    await open();

    expectLocked("finalized");
    expect(screen.getByTestId("ws-root")).not.toHaveTextContent(/審核中|進入審核/);
  });

  it.each(LANGUAGES)("[04-02-S156] 鎖定提示不外洩審核狀態 (%s)", async (language) => {
    submitted(1, "in_review");
    await open();
    await speak(language);
    expectLocked("in_review", language);

    const said = [
      screen.getByTestId("ws-root").innerHTML,
      saveButton().getAttribute("title"),
      document.querySelector("[data-slot=toast]")?.textContent,
    ].join();
    expect(said).not.toMatch(/爭議|仲裁|例外池|決策|理由：|disput|arbitrat|exception|decision/i);
  });

  it("[04-02-S157] 定稿後看得出當初選了什麼: the second label looks as chosen as before the lock", async () => {
    submitted(1);
    submitted(2, "finalized");
    await open(1);
    const look = (name: string) => {
      const mark = within(card()).getByText(name).closest<HTMLElement>("[style]");
      const isFilled = mark?.classList.contains("bg-(--chip-color)") === true;
      return { style: mark?.getAttribute("style"), isFilled };
    };
    const before = { chosen: look("negative"), other: look("positive") };
    expect([before.chosen.isFilled, before.other.isFilled]).toEqual([true, false]);
    await userEvent.click(row(2));
    await screen.findByText("CANARY-題目 2");
    await settled();

    expectLocked("finalized");
    expect({ chosen: look("negative"), other: look("positive") }).toEqual(before);
    const chosen = within(card()).getByText("negative");
    expect(chosen).toHaveTextContent("已選取");
    expect(within(card()).getByText("positive")).not.toHaveTextContent("已選取");
    expect(textBox()).toHaveValue("CANARY-先前送出的");
    await userEvent.click(within(card()).getByText("positive"));
    await userEvent.type(textBox(), "x");
    for (const button of [saveButton(), submitButton()]) await userEvent.click(button);
    expect(chosen).toHaveTextContent("已選取");
    expect(textBox()).toHaveValue("CANARY-先前送出的");
    expect(writesOf(backend)).toEqual([]);
    // A press with the mouse of a button that is off says nothing.
    expect(notice()).toBeNull();
  });

  it("[04-02-S158] 沒有解鎖入口: nothing on the page offers to open it again", async () => {
    submitted(1, "finalized");
    await open();

    expectLocked("finalized");
    const names = [...screen.getAllByRole("button"), ...screen.getAllByRole("link")].map(
      (each) => `${each.textContent}${each.getAttribute("aria-label") ?? ""}`,
    );
    expect(names.filter((name) => /解鎖|重新開放|申請|unlock|reopen/i.test(name))).toEqual([]);
    expect(within(screen.getByTestId("ws-lock-notice")).queryAllByRole("button")).toEqual([]);
  });

  it.each([
    ["finalized", "已定稿，不再自動儲存"],
    ["in_review", "審核中，不再自動儲存"],
  ] as const)("[04-02-S289] 鎖住時不顯示三態: %s", async (lock, words) => {
    submitted(1, lock);
    await open();

    expect(status()).toBe(words);
    const line = screen.getByTestId("ws-action-row");
    expect(line).not.toHaveTextContent(/尚未儲存|上次儲存於/);
    expect(line).not.toHaveTextContent(savedAt(SUBMITTED_AT));
  });
});

const SAVE = "{Control>}s{/Control}";
const SUBMIT = "{Meta>}{Enter}{/Meta}";
const toldText = () => notice()?.querySelector("[data-slot=toast-text]")?.textContent ?? null;

describe("鎖住時的快捷鍵", () => {
  it.each(
    LANGUAGES.flatMap((language) =>
      (["finalized", "in_review"] as const).map((lock) => [lock, language] as const),
    ),
  )("[04-02-S149] 快捷鍵不能繞過定稿鎖 (%s, %s)", async (lock, language) => {
    submitted(1, lock);
    await open();
    await speak(language);
    const words = TOLD[lock][language];
    for (const keys of [SAVE, SUBMIT]) {
      await userEvent.keyboard(keys);
      await noticed(words, lock === "finalized" ? "info" : "warning");
      expect(toldText()).toBe(words);
    }

    // Pressed again and again there is still one notice.
    await userEvent.keyboard(`${SAVE}${SAVE}${SUBMIT}`);
    await settled();
    expect(document.querySelectorAll("[data-slot=toast]")).toHaveLength(1);
    expectLocked(lock, language);
    expect(textBox()).toHaveValue("CANARY-先前送出的");
    expect(writesOf(backend)).toEqual([]);
  });

  it("[04-02-S154] 定稿用資訊色不用提醒色: the notice above the question and the one a key brings", async () => {
    submitted(1, "finalized");
    submitted(2, "in_review");
    await open(1);
    const tones: (string | null)[][] = [];
    for (const lock of ["finalized", "in_review"] as const) {
      expectLocked(lock);
      await userEvent.keyboard(SUBMIT);
      await waitFor(() => {
        expect(toldText()).toBe(TOLD[lock]["zh-TW"]);
      });
      tones.push(
        [lockNotice(), notice()].map((each) => each?.getAttribute("data-variant") ?? null),
      );
      if (lock === "in_review") break;
      await press("下一筆");
      await screen.findByText("CANARY-題目 2");
      await settled();
    }

    expect(tones).toEqual([
      ["info", "info"],
      ["warning", "warning"],
    ]);
  });

  it.each([
    [
      "the round has ended",
      () => {
        submitted(1, "round_closed");
      },
    ],
    [
      "he also reviews",
      () => {
        submitted(1);
        backend.changeable = false;
      },
    ],
  ])("says nothing when %s: the line above the buttons does", async (_why, prepare) => {
    prepare();
    await open();
    await userEvent.keyboard(`${SAVE}${SUBMIT}`);
    await settled();

    expect(notice()).toBeNull();
    expect(note()).not.toBeNull();
    expect(writesOf(backend)).toEqual([]);
  });
});

describe("鎖住時只有鎖定提示", () => {
  it.each([
    ["who also reviews", false, "in_review"],
    ["who only annotates", true, "finalized"],
  ] as const)("for one %s", async (_who, changeable, lock) => {
    backend.changeable = changeable;
    submitted(1, lock);
    await open();

    expectLocked(lock);
  });
});

describe("回合結束就不能再改", () => {
  it.each(LANGUAGES)("(1) it is said as soon as the item is there (%s)", async (language) => {
    submitted(1, "round_closed");
    await open();
    await speak(language);

    expect(note()).toBe(ROUND_OVER[language]);
    expect(lockNotice()).toBeNull();
    expect(screen.queryByTestId("ws-autosave-lock")).toBeNull();
    for (const button of [saveButton(), submitButton()]) {
      expect(button).toBeVisible();
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).toHaveAccessibleDescription(
        expect.stringContaining(ROUND_OVER[language]) as string,
      );
    }
    expect(within(card()).queryAllByRole("button")).toEqual([]);
    expect(textBox()).toHaveValue("CANARY-先前送出的");
    if (language === "zh-TW") expect(status()).toBe(savedAt(SUBMITTED_AT));
  });

  it("an item he never did is empty and can only be looked at", async () => {
    backend.prefills = () => [];
    backend.locks.set(1, "round_closed");
    await open();

    expect(note()).toBe(ROUND_OVER["zh-TW"]);
    expect(within(card()).queryAllByRole("button")).toEqual([]);
    expect(textBox()).toHaveValue("");
    expect(textBox()).toHaveAttribute("readonly");
  });
});

describe("只鎖那一筆", () => {
  it("the next item can be changed, and the left column has no sign of the lock", async () => {
    submitted(1, "in_review");
    submitted(2);
    await open(1);
    expectLocked("in_review");
    expect(row(1).textContent.replaceAll("1", "2")).toBe(row(2).textContent);
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    await settled();

    expect(currentQuery().get("sample_id")).toBe(idOf(2));
    expect(lockNotice()).toBeNull();
    expect(choice("negative")).toBeEnabled();
    expect(submitButton()).toHaveAttribute("aria-disabled", "false");
  });

  it("讀取完成之前不先畫成可以改的: until the item is read there is neither an answer nor a button", async () => {
    submitted(1, "in_review");
    const release = backend.hold(({ part }) => part === "item");
    openAt(workspaceUrl(1));
    await screen.findByTestId("ws-sample-list");
    await settled();

    expect(screen.queryByTestId("ws-annotation-card")).toBeNull();
    expect(screen.queryByTestId("ws-action-row")).toBeNull();
    expect(lockNotice()).toBeNull();
    release();
    await screen.findByTestId("ws-annotation-card");
    expectLocked("in_review");
  });

  it("a read that fails says so, and nothing of a lock", async () => {
    submitted(1, "in_review");
    backend.trouble.set(idOf(1), "broken");
    openAt(workspaceUrl(1));
    await screen.findByText("這一筆載入失敗");

    expect(lockNotice()).toBeNull();
  });
});

describe("八種控制項都只能看", () => {
  it.each(["finalized", "in_review"] as const)(
    "%s: nothing in the card can be pressed",
    async (lock) => {
      const org = { label: "ORG", text: "台積電", start: 0, end: 3 };
      const values: Record<string, AnnotationOutputData["value"]> = {
        single_label: { paths: [["negative"]] },
        sequence_tagging: { spans: [org] },
        entity_recognition: { spans: [org] },
        relation_identification: {
          triples: [{ subject: org, relation: { text: "董事長" }, object: { text: "魏哲家" } }],
        },
        multi_label: { paths: [["emotion", "joy"]] },
        single_dimension: { scores: [{ dimension: "score", value: 4 }] },
        multi_dimension: {
          scores: [
            { dimension: "流暢度", value: 2 },
            { dimension: "忠實度", value: 5 },
          ],
        },
        free_text: { text: "很好" },
      };
      backend.outputTypes = [...EIGHT];
      backend.fields = () => [input("text", "台積電董事長魏哲家")];
      submitted(1, lock);
      backend.stored.set(1, {
        status: "submitted",
        savedAt: SUBMITTED_AT,
        version: 1,
        outputs: EIGHT.map(({ key }) => output(key, values[key] ?? null)),
      });
      await open();

      expect(lockNotice()).not.toBeNull();
      expect(within(card()).queryAllByRole("button")).toEqual([]);
      expect(card().querySelector("[inert]")).toBeNull();
      expect(within(card()).queryByText(/無法判定 \(Bypass\)/)).toBeNull();
      expect(screen.getAllByTestId("relation-triple-row")).toHaveLength(1);
      for (const box of within(card()).getAllByRole("spinbutton"))
        expect(box).toHaveAttribute("readonly");
      await waitFor(() => {
        expect(textBox()).toHaveAttribute("readonly");
      });
    },
  );
});
