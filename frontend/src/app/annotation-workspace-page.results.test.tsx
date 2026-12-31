/**
 * What each result of a write does to the page (annotation-submission 8.4; spec
 * 04-02 §儲存草稿與提交, §版本衝突, §跨回合、凍結與併發; ui-design §寫入的結果):
 * nothing is ever said to be stored that is not, what he filled in stays
 * whenever it may, and a result belongs to its own item.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import {
  MULTI,
  SINGLE,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  idOf,
  refusal,
  type Stored,
  type WorkspaceBackend,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { formatLocalMonthDayTime } from "@/lib/date";

import {
  DASHBOARD_PATH,
  currentQuery,
  currentRouter,
  currentUrl,
} from "./annotation-list-page.test-helper";
import {
  answeringBackend,
  card,
  choice,
  chosen,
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
  writesOf,
} from "./annotation-workspace-page.answers.test-helper";

const NOW = "2026-12-23T06:05:00.000Z";
const CHANGED = "尚未儲存的變更";
const CONFLICT =
  "這一筆在其他分頁已有較新的儲存，這次沒有存入。請重新載入，比對後再手動合併你的修改。";
const N1 = "這一筆已經送出。要修改的話，改好之後再按一次「送出標記」。";
const N3 = "這一回合已經結束，不能再修改或送出。";
const NOT_STORED = { "zh-TW": "剛才的內容沒有存入。", en: "Your latest input was not saved." };
const UNSURE = {
  "zh-TW": "沒有收到回應，不確定有沒有存入。你填的內容還在，請再按一次。",
  en: "No response, so it may not have been saved. Your input is still here. Please try again.",
};
const LANGUAGES = ["zh-TW", "en"] as const;
const ACTIONS = ["draft", "submission"] as const;

let backend: WorkspaceBackend;

beforeEach(() => {
  backend = answeringBackend();
});

const button = (action: (typeof ACTIONS)[number]) =>
  action === "draft" ? saveButton() : submitButton();
const note = () => screen.queryByTestId("ws-action-note")?.textContent ?? null;
const answer = (label: string): Stored["outputs"] => [
  { outputType: SINGLE.key, value: { paths: [[label]] }, bypassed: false, bypassReason: "" },
];

/** Opens the n-th item in a language and changes its answer. */
async function openChanged(language: (typeof LANGUAGES)[number] = "zh-TW", n = 1): Promise<void> {
  await open(n);
  if (language === "en") {
    await act(() => changeInterfaceLanguage(language));
    await settled();
  }
  await userEvent.click(choice("negative"));
}

/** Goes to another tab, lets something happen there, and comes back. */
async function away(meanwhile: () => void): Promise<void> {
  await act(() => currentRouter().navigate(DASHBOARD_PATH));
  await waitFor(() => {
    expect(screen.queryByTestId("ws-root")).toBeNull();
  });
  meanwhile();
  await userEvent.click(await screen.findByRole("tab", { name: /CANARY-任務甲/ }));
  await settled();
}

/** Somebody else, or another window of his, stores an answer to the n-th item. */
function storedElsewhere(n: number, stored: Partial<Stored> = {}): void {
  const version = (backend.stored.get(n)?.version ?? 0) + 1;
  const outputs = [{ ...answer("positive")[0], bypassed: true, value: null, bypassReason: "x" }];
  backend.stored.set(n, {
    status: "saved",
    savedAt: "2026-12-23T07:30:00.000Z",
    version,
    outputs: outputs as Stored["outputs"],
    ...stored,
  });
}

function takeAway(...taken: number[]): void {
  backend.share = backend.share.filter((n) => !taken.includes(n));
}

function startRound(share: number[] = backend.share): void {
  backend.round = "round-2";
  backend.share = share;
  backend.stored.clear();
}

describe("版本衝突擋覆寫", () => {
  it.each(ACTIONS)(
    "%s: says so until it is closed, and keeps what he filled in",
    async (action) => {
      await openChanged();
      storedElsewhere(1);
      await userEvent.click(button(action));

      await noticed(CONFLICT, "error");
      expect(status()).toBe(CHANGED);
      expect(chosen()).toEqual(["negative"]);
      expect(currentQuery().get("sample_id")).toBe(idOf(1));
      expect(button(action)).toHaveFocus();
      await userEvent.click(button(action));
      await settled();
      expect(backend.stored.get(1)?.outputs[0]?.bypassed).toBe(true);
    },
  );
});

describe("[04-02-S401] 不是自己的了就說沒有存入", () => {
  describe.each(LANGUAGES)("%s", (language) => {
    const told = () => noticed(NOT_STORED[language], "warning");
    const at = (n: number) => {
      expect(currentQuery().get("sample_id")).toBe(idOf(n));
      expect(document.body).not.toHaveTextContent(N3);
    };

    it.each([
      ["(1) 剛改派走，送出", "submission"],
      ["(2) 剛改派走，存草稿", "draft"],
      ["(3) 剛被排除，送出", "submission"],
    ] as const)("%s: his own first one, without what he filled in", async (_name, action) => {
      await openChanged(language, 3);
      takeAway(3);
      await userEvent.click(button(action));

      await told();
      await screen.findByText("CANARY-題目 1");
      at(1);
      await settled();
      expect(chosen()).toEqual(["positive"]);
      expect(screen.getAllByRole("link", { name: /^\d/ })).toHaveLength(4);
      expect(writesOf(backend)).toHaveLength(1);
    });

    it("(4) 他沒有別筆: the list", async () => {
      await openChanged(language);
      takeAway(1, 2, 3, 4, 5);
      await userEvent.click(submitButton());

      await told();
      await waitFor(() => {
        expect(currentUrl()).toContain("/annotation/annotation-list");
      });
    });

    it.each([
      ["(5) 設定改了再發布", true],
      ["(6) 設定沒有改", false],
    ])("%s: starts over with the new round's own", async (_name, isChanged) => {
      await openChanged(language);
      await away(() => {
        startRound();
        if (isChanged) backend.outputTypes = [MULTI];
      });

      await told();
      at(1);
      expect(status()).toMatch(/尚未儲存$|Not saved yet/);
      expect(chosen()).toEqual(isChanged ? [] : ["positive"]);
    });

    it("(7) 新的回合已經開始: its first item, and not that the round has ended", async () => {
      await openChanged(language);
      startRound([6, 7]);
      await userEvent.click(submitButton());

      await told();
      await screen.findByText("CANARY-題目 6");
      at(6);
    });

    it("(8) 離開時改派走: told as he comes back", async () => {
      await openChanged(language, 3);
      await away(() => {
        takeAway(3);
      });

      await told();
      await screen.findByText("CANARY-題目 1");
      at(1);
    });
  });

  it("keeps what is not saved of the others", async () => {
    await openChanged();
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    await userEvent.click(choice("negative"));
    takeAway(2);
    await userEvent.click(submitButton());
    await noticed(NOT_STORED["zh-TW"], "warning");
    await screen.findByText("CANARY-題目 1");

    expect(chosen()).toEqual(["negative"]);
    expect(status()).toBe(CHANGED);
  });

  it("目前那一筆改派給別人: says nothing when nothing was changed", async () => {
    await open(3);
    await away(() => {
      takeAway(3);
    });
    await screen.findByText("CANARY-題目 1");

    expect(notice()).toBeNull();
  });
});

describe("沒有重新打開就按下去", () => {
  it.each(ACTIONS)(
    "%s: stays on the item and starts over with the new settings",
    async (action) => {
      await openChanged("zh-TW", 3);
      startRound();
      backend.outputTypes = [
        { ...SINGLE, settings: { label_options: [{ name: "positive", color: "#10B981" }] } },
      ];
      await userEvent.click(button(action));

      await noticed(NOT_STORED["zh-TW"], "warning");
      await waitFor(() => {
        expect(chosen()).toEqual(["positive"]);
      });
      await settled();
      expect(currentQuery().get("sample_id")).toBe(idOf(3));
      expect(screen.queryByRole("button", { name: "negative" })).toBeNull();
      expect(document.body).not.toHaveTextContent(N3);
      expect(status()).toBe("尚未儲存");
      expect(backend.stored.size).toBe(0);
      // It is a new opening, and can be saved.
      await userEvent.click(saveButton());
      await noticed("已儲存", "success");
    },
  );
});

describe("[04-02-S407] 沒有收到回應時說不確定", () => {
  describe.each(LANGUAGES)("%s", (language) => {
    it("(1) 連線中斷: stays, with what he filled in and no row of the trace", async () => {
      await openChanged(language);
      backend.trouble.set("submission", "offline");
      await userEvent.click(submitButton());

      await noticed(UNSURE[language], "error");
      expect(chosen()).toEqual(["negative"]);
      expect(status()).toMatch(/尚未儲存的變更|Unsaved changes/);
      expect(currentQuery().get("sample_id")).toBe(idOf(1));
      expect(notice()).not.toHaveTextContent(/追蹤碼|Trace ID|Copy|複製/);
      expect(submitButton()).not.toHaveAttribute("aria-busy");
    });

    it.each([
      ["(2) 其實沒有存入", false, false],
      ["(3) 其實已經存入", true, false],
      ["(3) 其實已經存入，又改了內容", true, true],
    ])("%s: the next press goes through and leads on", async (_name, isStored, changesAgain) => {
      await openChanged(language);
      if (isStored) backend.losesAnswers = true;
      else backend.trouble.set("submission", "offline");
      await userEvent.click(submitButton());
      await noticed(UNSURE[language], "error");
      backend.losesAnswers = false;
      backend.trouble.clear();
      if (changesAgain) await userEvent.click(choice("positive"));
      await userEvent.click(submitButton());

      await noticed(language === "en" ? "Submitted" : "標記已送出", "success");
      await screen.findByText("CANARY-題目 2");
      const stored = backend.stored.get(1);
      expect(stored?.version).toBe(changesAgain ? 2 : 1);
      expect(stored?.outputs).toEqual(answer(changesAgain ? "positive" : "negative"));
    });
  });

  it("asks what became of it before it sends again, and says so again when nobody answers", async () => {
    await openChanged();
    backend.losesAnswers = true;
    await userEvent.click(saveButton());
    await noticed(UNSURE["zh-TW"], "error");
    backend.trouble.set("item", "offline");
    await userEvent.click(saveButton());
    await settled();

    expect(writesOf(backend)).toHaveLength(1);
    expect(notice()).toHaveTextContent(UNSURE["zh-TW"]);
    expect(chosen()).toEqual(["negative"]);
  });
});

describe("不確定有沒有存入時附上追蹤碼", () => {
  it.each(LANGUAGES.flatMap((language) => ACTIONS.map((action) => [language, action] as const)))(
    "%s, %s: the platform's own failure has its row, and the sentence does not name it",
    async (language, action) => {
      await openChanged(language);
      backend.answerWrite = () => refusal("INTERNAL_ERROR", 500);
      await userEvent.click(button(action));

      await waitFor(() => {
        expect(notice()).toHaveTextContent(UNSURE[language]);
      });
      expect(notice()).toHaveAttribute("data-variant", "error");
      const trace = notice()?.querySelector("[data-slot=toast-trace]");
      expect(trace).toHaveTextContent(
        language === "en" ? "Trace ID: 9c1d7e2a" : "追蹤碼：9c1d7e2a",
      );
      expect(
        within(trace as HTMLElement).getByRole("button", { name: /Copy|複製/ }),
      ).toBeInTheDocument();
      expect(chosen()).toEqual(["negative"]);
    },
  );
});

describe("斷線之後去看別筆再回來", () => {
  /** Saves without an answer, looks at the next item and comes back, and changes the answer. */
  async function saveLostAndReturn(meanwhile: () => void): Promise<void> {
    await openChanged();
    backend.losesAnswers = true;
    await userEvent.click(saveButton());
    await noticed(UNSURE["zh-TW"], "error");
    backend.losesAnswers = false;
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    meanwhile();
    await press("上一筆");
    await screen.findByText("CANARY-題目 1");
    await settled();
    expect(chosen()).toEqual(["negative"]);
    await userEvent.click(choice("positive"));
    await userEvent.click(saveButton());
  }

  it("is not refused for his own", async () => {
    await saveLostAndReturn(() => undefined);
    await noticed("已儲存", "success");

    expect(backend.stored.get(1)?.outputs).toEqual(answer("positive"));
    expect(status()).toBe(savedAt(NOW));
  });

  it("is refused when another window has saved something else since", async () => {
    await saveLostAndReturn(() => {
      storedElsewhere(1);
    });

    await noticed(CONFLICT, "error");
    expect(chosen()).toEqual(["positive"]);
    expect(backend.stored.get(1)?.outputs[0]?.bypassed).toBe(true);
  });
});

describe("逾時的那一次晚到", () => {
  it("is not taken for another window's when it is stored only after he was told that nothing was", async () => {
    await openChanged();
    backend.trouble.set("draft", "offline");
    await userEvent.click(saveButton());
    await noticed(UNSURE["zh-TW"], "error");
    backend.trouble.clear();
    await userEvent.click(choice("positive"));
    // The first request reaches the platform just before the second one.
    backend.answerWrite = () => {
      backend.answerWrite = null;
      storedElsewhere(1, { outputs: answer("negative") });
      return undefined;
    };
    await userEvent.click(saveButton());

    await noticed("已儲存", "success");
    expect(backend.stored.get(1)?.outputs).toEqual(answer("positive"));
  });
});

describe("[04-02-S408] 別的分頁已經送出就不能存草稿", () => {
  it("keeps what he filled in, and shows the item as submitted", async () => {
    storedElsewhere(1, { outputs: answer("positive") });
    await openChanged();
    storedElsewhere(1, { status: "submitted" });
    backend.submitted.add(1);
    await userEvent.click(saveButton());

    await noticed(N1, "warning");
    await waitFor(() => {
      expect(note()).toBe(N1);
    });
    expect(chosen()).toEqual(["negative"]);
    expect(status()).toBe(CHANGED);
    expect(saveButton()).toHaveAttribute("aria-disabled", "true");
    expect(saveButton()).toHaveFocus();
    expect(submitButton()).not.toHaveAttribute("aria-disabled", "true");
    // What he has is older than what is stored: it does not go over it unseen.
    await userEvent.click(submitButton());
    await noticed(CONFLICT, "error");
  });
});

describe("[04-02-S415] 不合設定或太大的內容不寫入", () => {
  const CASES = {
    ANNOTATION_REQUEST_TOO_LARGE: {
      variant: "error",
      "zh-TW": "這一筆的內容太大，沒有存入。請減少一些再試一次。",
      en: "This item's answer is too large and was not saved. Shorten it and try again.",
    },
    ANNOTATION_INVALID: {
      variant: "warning",
      "zh-TW": "這一項的內容不符合任務設定，沒有存入。",
      en: "This answer does not match the task settings and was not saved.",
    },
  } as const;

  it.each(
    LANGUAGES.flatMap((language) =>
      ACTIONS.flatMap((action) =>
        (["ANNOTATION_REQUEST_TOO_LARGE", "ANNOTATION_INVALID"] as const).map(
          (code) => [code, action, language] as const,
        ),
      ),
    ),
  )("%s, %s, %s: stays with what he filled in", async (code, action, language) => {
    await openChanged(language);
    backend.answerWrite = () =>
      code === "ANNOTATION_INVALID"
        ? refusal(code, 400, [{ field: "outputs.0.value.paths.0", code: "unknown_option" }])
        : refusal(code, 413);
    await userEvent.click(button(action));

    const { variant, ...words } = CASES[code];
    await noticed(words[language], variant);
    await settled();
    expect(chosen()).toEqual(["negative"]);
    expect(currentQuery().get("sample_id")).toBe(idOf(1));
    expect(status()).toMatch(/尚未儲存的變更|Unsaved changes/);
    const said = screen.queryAllByTestId("ws-output-error").map((each) => each.textContent);
    expect(said).toEqual(code === "ANNOTATION_INVALID" ? [words[language]] : []);
  });

  it("the public entry's own limit says the same without the platform's envelope", async () => {
    await openChanged();
    backend.answerWrite = () => new Response("<html>413</html>", { status: 413 });
    await userEvent.click(saveButton());

    await noticed(CASES.ANNOTATION_REQUEST_TOO_LARGE["zh-TW"], "error");
  });
});

describe("回合已經結束", () => {
  it("只有一行: also for who reviews as well; both buttons are off and his answer can be read", async () => {
    backend.changeable = false;
    await openChanged();
    expect(note()).toMatch(/^你在這個任務也負責審核或管理/);
    // It is there before it has something to say, and says nothing of what stood there already.
    const live = within(screen.getByTestId("ws-action-row")).getByRole("status");
    expect(live).toBeEmptyDOMElement();
    backend.answerWrite = () => refusal("ANNOTATION_ROUND_CLOSED", 409);
    await userEvent.click(submitButton());

    await waitFor(() => {
      expect(note()).toBe(N3);
    });
    expect(notice()).toBeNull();
    expect(live).toHaveTextContent(N3);
    expect(screen.getAllByTestId("ws-action-note")).toHaveLength(1);
    for (const each of [saveButton(), submitButton()]) {
      expect(each).toHaveAttribute("aria-disabled", "true");
      expect(each).toHaveAccessibleDescription(expect.stringContaining(N3) as string);
    }
    expect(submitButton()).toHaveFocus();
    expect(status()).toBe(CHANGED);
    await userEvent.keyboard("{Control>}s{/Control}{Control>}{Enter}{/Control}");
    await settled();
    expect(writesOf(backend)).toHaveLength(1);
    // Another item finds out for itself.
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    expect(note()).not.toBe(N3);
    expect(within(screen.getByTestId("ws-action-row")).getByRole("status")).toBeEmptyDOMElement();
  });
});

describe("結果回來時已經在別筆", () => {
  it.each([
    ["成功", undefined, "樣本 1：已儲存", "success"],
    ["失敗", 409, `樣本 1：${CONFLICT}`, "error"],
    ["回合結束", 0, `樣本 1：${N3}`, "warning"],
  ] as const)("%s: changes that item only, and names it", async (_name, code, words, variant) => {
    await openChanged();
    if (code !== undefined)
      backend.answerWrite = () =>
        refusal(code === 409 ? "ANNOTATION_VERSION_CONFLICT" : "ANNOTATION_ROUND_CLOSED", 409);
    const release = backend.hold(({ part }) => part === "draft");
    await userEvent.click(saveButton());
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    const url = currentUrl();
    act(release);

    await noticed(words, variant);
    await settled();
    expect(currentUrl()).toBe(url);
    expect(status()).toBe("尚未儲存");
    expect(chosen()).toEqual(["positive"]);
    expect(note()).toBeNull();
    expect(row(1)).toHaveTextContent(code === undefined ? "已儲存" : "待標記");
  });

  it("a submission does not take him away from where he has gone", async () => {
    await openChanged();
    const release = backend.hold(({ part }) => part === "submission");
    await userEvent.click(submitButton());
    await userEvent.click(row(4));
    await screen.findByText("CANARY-題目 4");
    await userEvent.click(choice("negative"));
    act(release);

    await noticed("樣本 1：標記已送出", "success");
    await settled();
    expect(currentQuery().get("sample_id")).toBe(idOf(4));
    expect(chosen()).toEqual(["negative"]);
    expect(status()).toBe(CHANGED);
    expect(row(1)).toHaveTextContent("已送出");
  });

  it("another item taken away meanwhile: names it, keeps the one he is at", async () => {
    await openChanged();
    const release = backend.hold(({ part }) => part === "draft");
    takeAway(1);
    await userEvent.click(saveButton());
    await userEvent.click(row(3));
    await screen.findByText("CANARY-題目 3");
    await userEvent.click(choice("negative"));
    act(release);

    await noticed(`樣本 1：${NOT_STORED["zh-TW"]}`, "warning");
    await settled();
    expect(currentQuery().get("sample_id")).toBe(idOf(3));
    expect(chosen()).toEqual(["negative"]);
    expect(row(1)).toHaveTextContent("CANARY-摘要 2");
  });

  it("two items written at the same time get their own results, whichever comes first", async () => {
    await openChanged();
    const first = backend.hold(({ part, id }) => part === "draft" && id === idOf(1));
    const second = backend.hold(({ part, id }) => part === "draft" && id === idOf(2));
    await userEvent.click(saveButton());
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    await userEvent.click(saveButton());
    act(second);
    await noticed("已儲存", "success");
    expect(status()).toBe(savedAt(NOW));
    expect(row(1)).toHaveTextContent("待標記");
    act(first);
    await noticed("樣本 1：已儲存", "success");
    await press("上一筆");
    await screen.findByText("CANARY-題目 1");

    expect(status()).toBe(savedAt(NOW));
    expect([1, 2].map((n) => backend.stored.get(n)?.outputs)).toEqual([
      answer("negative"),
      answer("positive"),
    ]);
  });

  it("the page is gone: the item is stored, and what he changed is there no more as unsaved", async () => {
    await openChanged();
    const release = backend.hold(({ part }) => part === "draft");
    await userEvent.click(saveButton());
    await away(() => {
      act(release);
    });

    await waitFor(() => {
      expect(status()).toBe(savedAt(NOW));
    });
    expect(chosen()).toEqual(["negative"]);
    expect(writesOf(backend)).toHaveLength(1);
  });
});

describe("送出的結果回來時已經離開工作區", () => {
  it.each([
    ["還有下一筆", [] as number[]],
    ["全部送完", [2, 3, 4, 5]],
  ])("%s: he is taken nowhere, and is told which item it was", async (_name, submitted) => {
    for (const n of submitted) backend.submitted.add(n);
    await openChanged();
    const release = backend.hold(({ part }) => part === "submission");
    await userEvent.click(submitButton());
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    act(release);

    await noticed("樣本 1：標記已送出", "success");
    await settled();
    expect(currentUrl()).toBe(DASHBOARD_PATH);
    const tab = screen.getByRole("tab", { name: /CANARY-任務甲/ });
    await userEvent.click(tab);
    await settled();
    expect(currentQuery().get("sample_id")).toBe(idOf(1));
    expect(note()).toBe(N1);
  });
});

const taken = () => refusal("NOT_FOUND", 404);
/** Submits the first item, which the platform answers with `answered`, and comes back before the answer. */
async function submitAndReturn(
  answered: (() => Response) | null,
  meanwhile: () => void = () => undefined,
) {
  await openChanged();
  if (answered !== null) backend.answerWrite = answered;
  const release = backend.hold(({ part }) => part === "submission");
  await userEvent.click(submitButton());
  await away(meanwhile);
  return release;
}
/** He can answer the item, and it is stored. */
async function expectUsable(): Promise<void> {
  await userEvent.click(choice("negative"));
  expect(chosen()).toEqual(["negative"]);
  backend.answerWrite = null;
  await userEvent.click(saveButton());
  await noticed("已儲存", "success");
  expect(backend.stored.get(1)?.outputs).toEqual(answer("negative"));
}

describe("回應之前到別的頁籤又回來", () => {
  it("the item was given out anew, to him: he is told, and can answer it", async () => {
    const release = await submitAndReturn(taken, startRound);
    act(release);

    await noticed(NOT_STORED["zh-TW"], "warning");
    await settled();
    expect(currentQuery().get("sample_id")).toBe(idOf(1));
    expect(chosen()).toEqual(["positive"]);
    expect(status()).toBe("尚未儲存");
    await expectUsable();
  });

  it("the same, given out anew only after he came back", async () => {
    const release = await submitAndReturn(taken);
    startRound();
    act(release);

    await noticed(NOT_STORED["zh-TW"], "warning");
    await settled();
    expect(currentQuery().get("sample_id")).toBe(idOf(1));
    await expectUsable();
  });

  it.each([
    ["while he was away", true],
    ["after he came back", false],
  ])("the item went to somebody else %s: he is at one of his own", async (_name, isAway) => {
    const release = await submitAndReturn(taken, () => {
      if (isAway) takeAway(1);
    });
    if (!isAway) takeAway(1);
    act(release);

    await waitFor(() => {
      expect(notice()).toHaveTextContent(NOT_STORED["zh-TW"]);
    });
    await screen.findByText("CANARY-題目 2");
    await settled();
    expect(currentQuery().get("sample_id")).toBe(idOf(2));
    expect(screen.getAllByRole("link", { name: /^\d/ })).toHaveLength(4);
  });

  it("the round has ended: it stands on the page that is there now", async () => {
    const release = await submitAndReturn(() => refusal("ANNOTATION_ROUND_CLOSED", 409));
    act(release);

    await waitFor(() => {
      expect(note()).toBe(N3);
    });
    expect(currentQuery().get("sample_id")).toBe(idOf(1));
    for (const each of [saveButton(), submitButton()])
      expect(each).toHaveAttribute("aria-disabled", "true");
    // What he filled in is there to be read.
    expect(status()).toBe(CHANGED);
  });

  it.each([
    ["there is a next one", [] as number[]],
    ["it was the last", [2, 3, 4, 5]],
  ])("it is submitted, and %s: he is led on as if he had stayed", async (_name, submitted) => {
    for (const n of submitted) backend.submitted.add(n);
    const release = await submitAndReturn(null);
    act(release);

    await noticed("標記已送出", "success");
    if (submitted.length === 0) await screen.findByText("CANARY-題目 2");
    else
      await waitFor(() => {
        expect(currentUrl()).toContain("/annotation/annotation-list");
      });
  });

  it("the round has ended, and he is at the dashboard: he is taken nowhere", async () => {
    await openChanged();
    backend.answerWrite = () => refusal("ANNOTATION_ROUND_CLOSED", 409);
    const release = backend.hold(({ part }) => part === "submission");
    await userEvent.click(submitButton());
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    act(release);

    await noticed(`樣本 1：${N3}`, "warning");
    await settled();
    expect(currentUrl()).toBe(DASHBOARD_PATH);
  });
});

describe("上一回合的「已經結束」晚到", () => {
  const ended = () => refusal("ANNOTATION_ROUND_CLOSED", 409);

  it("he is at the same item of a new round: he is told, and can answer and send it", async () => {
    const release = await submitAndReturn(ended, startRound);
    act(release);

    await noticed(NOT_STORED["zh-TW"], "warning");
    await settled();
    expect(note()).toBeNull();
    expect(submitButton()).not.toHaveAttribute("aria-disabled", "true");
    await expectUsable();
  });

  it("the item of the new round is still being read: the same once it is there", async () => {
    const releaseItem = backend.hold(({ part }) => part === "item" && backend.round === "round-2");
    const release = await submitAndReturn(ended, startRound);
    act(release);
    await settled();
    act(releaseItem);

    await waitFor(() => {
      expect(note()).toBeNull();
    });
    await settled();
    await expectUsable();
  });

  it.each([
    ["the round has ended", ended],
    ["it is not his any more", () => refusal("NOT_FOUND", 404)],
  ])("%s: what he has filled in since in the new round stays", async (_name, answered) => {
    const release = await submitAndReturn(answered, () => {
      startRound();
      backend.outputTypes = [MULTI];
      backend.prefills = () => [];
    });
    await userEvent.click(within(card()).getAllByRole("button", { pressed: false })[0] ?? card());
    const filled = chosen();
    expect(filled).toHaveLength(1);
    act(release);
    await settled();

    expect(chosen()).toEqual(filled);
    expect(note()).toBeNull();
    expect(status()).toBe(CHANGED);
  });
});

describe("晚到的結果帶他去的那一筆已經送出", () => {
  const holdOf = (n: number) =>
    backend.hold(({ part, id }) => part === "submission" && id === idOf(n));
  const goTo = async (n: number) => {
    await userEvent.click(row(n));
    await screen.findByText(`CANARY-題目 ${String(n)}`);
    await settled();
  };
  const atList = () =>
    waitFor(() => {
      expect(currentUrl()).toContain("/annotation/annotation-list");
    });

  it.each([
    ["he stayed in the workspace", false],
    ["he went to the dashboard and came back", true],
  ])("he goes on to the next that is left: %s", async (_name, leaves) => {
    await openChanged();
    const release = holdOf(1);
    await userEvent.click(submitButton());
    for (const n of [2, 3]) {
      await goTo(n);
      await userEvent.click(submitButton());
      await screen.findByText(`CANARY-題目 ${String(n + 1)}`);
    }
    if (leaves) await away(() => undefined);
    await goTo(1);
    act(release);

    await noticed("標記已送出", "success");
    await screen.findByText("CANARY-題目 4");
    await settled();
    expect(currentQuery().get("sample_id")).toBe(idOf(4));
  });

  it("he is in the other stage of the task by then: he stays there", async () => {
    await openChanged();
    const release = holdOf(1);
    await userEvent.click(submitButton());
    await act(() =>
      currentRouter().navigate(currentUrl().replace("run_type=dry_run", "run_type=official_run")),
    );
    await settled();
    const url = currentUrl();
    expect(url).toContain("run_type=official_run");
    act(release);

    await noticed("樣本 1：標記已送出", "success");
    await settled();
    expect(currentUrl()).toBe(url);
  });

  it("nothing is left by then: the list", async () => {
    for (const n of [3, 4, 5]) backend.submitted.add(n);
    await openChanged();
    const release = holdOf(1);
    await userEvent.click(submitButton());
    await goTo(2);
    await userEvent.click(submitButton());
    await settled();
    await goTo(1);
    act(release);

    await atList();
  });

  it("the two lead to each other: the list", async () => {
    for (const n of [3, 4, 5]) backend.submitted.add(n);
    await openChanged("zh-TW", 2);
    const release = holdOf(2);
    // The first item is still to be done when the platform stores the second.
    await userEvent.click(submitButton());
    await goTo(1);
    await userEvent.click(submitButton());
    await settled();
    await goTo(2);
    act(release);

    await atList();
  });

  it("the other one is still on its way: he is led to it, and on from there once it is answered", async () => {
    await openChanged();
    const [first, second] = [holdOf(1), holdOf(2)];
    await userEvent.click(submitButton());
    await goTo(2);
    await userEvent.click(submitButton());
    await goTo(1);
    act(first);
    await screen.findByText("CANARY-題目 2");
    await settled();
    act(second);

    await screen.findByText("CANARY-題目 3");
    await settled();
    expect(currentQuery().get("sample_id")).toBe(idOf(3));
  });
});

describe("退回草稿再發布之後，上一回合的結果才到", () => {
  it("the new round has a draft from another browser: it is not closed", async () => {
    const release = await submitAndReturn(
      () => refusal("ANNOTATION_ROUND_CLOSED", 409),
      () => {
        startRound();
        storedElsewhere(1, { outputs: answer("positive") });
      },
    );
    act(release);
    await settled();

    expect(note()).toBeNull();
    expect(submitButton()).not.toHaveAttribute("aria-disabled", "true");
    expect(saveButton()).not.toHaveAttribute("aria-disabled", "true");
  });

  const progress = () => screen.getByTestId("ws-progress-text").textContent;
  const SAVED_BY_ANOTHER = "2026-12-23T07:30:00.000Z";
  /** The new round, in which another browser has saved the first item. */
  const published = () => {
    startRound();
    backend.submitted.clear();
    storedElsewhere(1, { savedAt: SAVED_BY_ANOTHER, outputs: answer("neutral") });
  };

  it.each([
    ["submission", "標記已送出", "read"],
    ["submission", "標記已送出", "still being read"],
    ["draft", "已儲存", "read"],
    ["draft", "已儲存", "still being read"],
  ] as const)(
    "a %s that was stored: 「%s」 is told, and nothing of the new round, which is %s, changes",
    async (action, words, state) => {
      await openChanged();
      const release = backend.hold(({ part }) => part === action);
      await userEvent.click(button(action));
      await waitFor(() => {
        expect(writesOf(backend)).toHaveLength(1);
      });
      const releaseItem = backend.hold(
        ({ part }) => part === "item" && state !== "read" && backend.round === "round-2",
      );
      await away(published);
      act(release);
      await noticed(`樣本 1：${words}`, "success");
      act(releaseItem);
      await settled();

      expect(currentQuery().get("sample_id")).toBe(idOf(1));
      expect(progress()).toBe("0 / 5 已送出");
      expect(row(1)).toHaveTextContent("已儲存");
      expect(status()).toBe(savedAt(SAVED_BY_ANOTHER));
      expect(note()).toBeNull();
      expect(chosen()).not.toContain("negative");
      await userEvent.click(choice("negative"));
      await userEvent.click(saveButton());
      await noticed("已儲存", "success");
      expect(backend.stored.get(1)?.outputs).toEqual(answer("negative"));
    },
  );

  it("no answer came to the old one: he is not told that what he filled in is still there", async () => {
    const release = await submitAndReturn(() => refusal("INTERNAL_ERROR", 500), published);
    act(release);

    await noticed("樣本 1：沒有收到回應，不確定有沒有存入。", "warning");
    expect(notice()).not.toHaveTextContent("你填的內容還在");
    await settled();
    expect(status()).toBe(savedAt(SAVED_BY_ANOTHER));
  });

  it.each(["read", "still being read"])(
    "he looked at another item and came back, and only the item is of the new round: %s",
    async (state) => {
      await openChanged();
      const release = backend.hold(({ part, id }) => part === "submission" && id === idOf(1));
      await userEvent.click(submitButton());
      await press("下一筆");
      await screen.findByText("CANARY-題目 2");
      await settled();
      published();
      const releaseItem = backend.hold(
        ({ part, id }) => part === "item" && id === idOf(1) && state !== "read",
      );
      await press("上一筆");
      await settled();
      act(release);
      await noticed("樣本 1：標記已送出", "success");
      act(releaseItem);
      await settled();

      expect(currentQuery().get("sample_id")).toBe(idOf(1));
      expect(status()).toBe(savedAt(SAVED_BY_ANOTHER));
      expect(progress()).toBe("0 / 5 已送出");
    },
  );

  it("he never left, and another write showed him the new round: the same", async () => {
    await openChanged();
    const release = backend.hold(({ part, id }) => part === "submission" && id === idOf(1));
    await userEvent.click(submitButton());
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    startRound();
    backend.submitted.clear();
    await userEvent.click(saveButton());
    await noticed(NOT_STORED["zh-TW"], "warning");
    await settled();
    await userEvent.click(row(1));
    await screen.findByText("CANARY-題目 1");
    await settled();
    act(release);

    await noticed("樣本 1：標記已送出", "success");
    await settled();
    expect(currentQuery().get("sample_id")).toBe(idOf(1));
    expect(progress()).toBe("0 / 5 已送出");
    expect(row(1)).toHaveTextContent("待標記");
    await expectUsable();
  });

  it.each(["submission", "draft"] as const)(
    "only the item he went on to is of the new round, and its %s gets no answer: what he filled in stays",
    async (action) => {
      await openChanged();
      published();
      await press("下一筆");
      await screen.findByText("CANARY-題目 2");
      await settled();
      await userEvent.click(choice("negative"));
      backend.answerWrite = () => refusal("INTERNAL_ERROR", 500);
      await userEvent.click(button(action));

      await noticed(UNSURE["zh-TW"], "error");
      await settled();
      expect(chosen()).toEqual(["negative"]);
      expect(status()).toBe(CHANGED);
      backend.answerWrite = null;
      await userEvent.click(saveButton());
      await noticed("已儲存", "success");
      expect(backend.stored.get(2)?.outputs).toEqual(answer("negative"));
    },
  );

  it.each(["submission", "draft"] as const)(
    "the frame cannot be read when he is back: a %s of the old round changes nothing",
    async (action) => {
      await openChanged();
      const release = backend.hold(({ part }) => part === action);
      await userEvent.click(button(action));
      await waitFor(() => {
        expect(writesOf(backend)).toHaveLength(1);
      });
      await away(() => {
        published();
        backend.trouble.set("frame", "broken");
      });
      act(release);
      await waitFor(() => {
        expect(notice()).toHaveTextContent("樣本 1：");
      });
      await settled();

      expect(currentQuery().get("sample_id")).toBe(idOf(1));
      expect(status()).toBe(savedAt(SAVED_BY_ANOTHER));
      expect(chosen()).not.toContain("negative");
    },
  );

  it("his first save had no answer, and the round is over when he presses again: nobody knows", async () => {
    await openChanged();
    backend.losesAnswers = true;
    await userEvent.click(saveButton());
    await noticed(UNSURE["zh-TW"], "error");
    backend.losesAnswers = false;
    startRound();
    await userEvent.click(saveButton());

    await noticed("沒有收到回應，不確定有沒有存入。", "warning");
    expect(notice()).not.toHaveTextContent("你填的內容還在");
    expect(writesOf(backend)).toHaveLength(1);
    await settled();
    await expectUsable();
  });

  it("the old answer is still on its way: the item of the new round can be saved", async () => {
    await openChanged();
    const release = backend.hold(
      ({ part, sent }) => part === "submission" && sent?.revision.startsWith("round-1:") === true,
    );
    await userEvent.click(submitButton());
    await waitFor(() => {
      expect(writesOf(backend)).toHaveLength(1);
    });
    await away(published);
    expect(saveButton()).not.toHaveAttribute("aria-busy");
    await userEvent.click(choice("negative"));
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");
    act(release);
    await noticed("樣本 1：標記已送出", "success");
    await settled();

    expect(backend.stored.get(1)).toMatchObject({ status: "saved", outputs: answer("negative") });
    expect(status()).toBe(savedAt(NOW));
    expect(chosen()).toEqual(["negative"]);
  });

  it("the item it led to was submitted in the old round and is open in the new one", async () => {
    for (const n of [3, 4, 5]) backend.submitted.add(n);
    await openChanged();
    const release = backend.hold(({ part, id }) => part === "submission" && id === idOf(1));
    await userEvent.click(submitButton());
    await userEvent.click(row(2));
    await screen.findByText("CANARY-題目 2");
    await userEvent.click(submitButton());
    await settled();
    await away(() => {
      startRound();
      backend.submitted.clear();
    });
    await userEvent.click(row(1));
    await screen.findByText("CANARY-題目 1");
    act(release);
    await noticed("標記已送出", "success");
    await settled();

    expect(currentUrl()).toContain("/annotation/annotation-workspace");
    expect(currentQuery().get("sample_id")).toBe(idOf(1));
  });
});

describe("按下送出之後又改，而那一回合已經結束", () => {
  /** Everything the notice says. */
  const said = () => notice()?.querySelector("[data-slot=toast-text]")?.textContent;
  const also = () => notice()?.querySelector("[data-slot=toast-description]")?.textContent;
  const NOT_KNOWN = "沒有收到回應，不確定有沒有存入。";

  it.each([
    ["submission", "標記已送出"],
    ["draft", "已儲存"],
  ] as const)(
    "%s: what he sent is stored, what he changed since is not, and he is told both",
    async (action, words) => {
      await openChanged();
      const release = backend.hold(({ part }) => part === action);
      await userEvent.click(button(action));
      await waitFor(() => {
        expect(writesOf(backend)).toHaveLength(1);
      });
      await userEvent.click(choice("positive"));
      await away(() => {
        startRound();
        backend.submitted.clear();
      });
      act(release);

      await waitFor(() => {
        expect(said()).toBe(`樣本 1：${words}${NOT_STORED["zh-TW"]}`);
      });
      expect(notice()).toHaveAttribute("data-variant", "warning");
      await settled();
      expect(also()).toBe(NOT_STORED["zh-TW"]);
      await expectUsable();
    },
  );

  it("no answer came: nobody knows of what he sent, and what he changed since is not stored", async () => {
    await openChanged();
    backend.losesAnswers = true;
    const release = backend.hold(({ part }) => part === "submission");
    await userEvent.click(submitButton());
    await waitFor(() => {
      expect(writesOf(backend)).toHaveLength(1);
    });
    await userEvent.click(choice("positive"));
    await away(startRound);
    act(release);

    await waitFor(() => {
      expect(said()).toBe(`樣本 1：${NOT_KNOWN}${NOT_STORED["zh-TW"]}`);
    });
    expect(also()).toBe(NOT_STORED["zh-TW"]);
  });

  it("the same, found out only as he comes back", async () => {
    await openChanged();
    backend.losesAnswers = true;
    await userEvent.click(submitButton());
    await noticed(UNSURE["zh-TW"], "error");
    backend.losesAnswers = false;
    await userEvent.click(choice("positive"));
    await away(startRound);

    await waitFor(() => {
      expect(said()).toBe(`${NOT_KNOWN}${NOT_STORED["zh-TW"]}`);
    });
    expect(also()).toBe(NOT_STORED["zh-TW"]);
  });

  it("nothing was changed since: only what became of what he sent", async () => {
    const release = await submitAndReturn(null, () => {
      startRound();
      backend.submitted.clear();
    });
    act(release);

    await noticed("樣本 1：標記已送出", "success");
    expect(also()).toBeUndefined();
  });
});

describe("審核在回應之前送出，而回應沒有來", () => {
  it.each([
    ["what he sent is what is stored", false],
    ["he has changed it since", true],
  ])("he is at the locked item, and nothing there is unsaved: %s", async (_name, changesAgain) => {
    await openChanged();
    backend.losesAnswers = true;
    const release = backend.hold(({ part }) => part === "submission");
    await userEvent.click(submitButton());
    await waitFor(() => {
      expect(backend.submitted.has(1)).toBe(true);
    });
    if (changesAgain) await userEvent.click(choice("positive"));
    backend.locks.set(1, "in_review");
    await away(() => undefined);
    act(release);
    await settled();

    expect(chosen()).toEqual([]);
    expect(card()).toHaveTextContent("negative");
    expect(status()).not.toBe(CHANGED);
    expect(getWorkspaceTabsSnapshot().state.tabs.map(({ unsaved }) => unsaved)).toEqual(
      getWorkspaceTabsSnapshot().state.tabs.map(() => false),
    );
  });
});

describe("框架較早的回應在寫入之後才到", () => {
  const progress = () => screen.getByTestId("ws-progress-text").textContent;
  /** Holds the next answer to a read of the frame that was asked before anything was submitted. */
  function holdOldFrame(): () => void {
    let isFirst = true;
    return backend.hold(({ part }) => {
      if (part !== "frame" || !isFirst) return false;
      isFirst = false;
      return true;
    });
  }

  it("the page is still there: the progress does not go back", async () => {
    await openChanged();
    const releaseFrame = holdOldFrame();
    // Coming back reads the frame again, and what was read before is drawn meanwhile.
    await away(() => undefined);
    await userEvent.click(submitButton());
    await noticed("標記已送出", "success");
    await settled();
    expect(progress()).toBe("1 / 5 已送出");
    act(releaseFrame);
    await settled();

    expect(progress()).toBe("1 / 5 已送出");
  });

  it("it came after he pressed but was asked for before, and no later one can be read: he is counted", async () => {
    await openChanged();
    const releaseFrame = holdOldFrame();
    await away(() => undefined);
    const releaseWrite = backend.hold(({ part }) => part === "submission");
    await userEvent.click(submitButton());
    act(releaseFrame);
    await settled();
    expect(progress()).toBe("0 / 5 已送出");
    backend.trouble.set("frame", "broken");
    act(releaseWrite);
    await noticed("標記已送出", "success");
    await settled();

    expect(progress()).toBe("1 / 5 已送出");
  });

  it("he left and came back before the answer: the same", async () => {
    await openChanged();
    const releaseWrite = backend.hold(({ part }) => part === "submission");
    await userEvent.click(submitButton());
    await waitFor(() => {
      expect(backend.submitted.has(1)).toBe(true);
    });
    const releaseFrame = holdOldFrame();
    // The frame is asked for before the write reaches the platform.
    await away(() => backend.submitted.delete(1));
    backend.submitted.add(1);
    act(releaseWrite);
    await waitFor(() => {
      expect(progress()).toBe("1 / 5 已送出");
    });
    act(releaseFrame);
    await settled();

    expect(progress()).toBe("1 / 5 已送出");
  });
});

describe("平台關掉標記員的寫入", () => {
  it.each([
    ["denied", "無法開啟標記工作區"],
    ["notFound", "找不到這個任務"],
  ] as const)("%s: shows it in the place of all, and keeps nothing", async (access, title) => {
    await openChanged();
    backend.access = access;
    await userEvent.click(saveButton());

    expect(await screen.findByRole("heading", { name: title })).toBeVisible();
    await settled();
    expect(notice()).toBeNull();
    expect(screen.getByTestId("ws-root")).not.toHaveTextContent(/CANARY-題目|negative/);
  });
});

describe("沒改就不多寫，已送出的改了再送", () => {
  it.each(LANGUAGES)(
    "沒改就不多寫 (%s): says that it is saved, with the time of the last real one",
    async (language) => {
      const early = "2026-12-23T05:05:00.000Z";
      storedElsewhere(1, { savedAt: early, outputs: answer("negative") });
      await open();
      await act(() => changeInterfaceLanguage(language));
      await settled();
      await userEvent.click(saveButton());

      await noticed(language === "en" ? "Saved" : "已儲存", "success");
      expect(status()).toContain(formatLocalMonthDayTime(early));
      expect(row(1)).toHaveTextContent(language === "en" ? "Saved" : "已儲存");
    },
  );

  it.each([
    ["改了再送", "positive", NOW],
    ["沒改再送", "negative", "2026-12-22T02:00:00.000Z"],
  ])(
    "%s: leads on, and shows the time of the last real one when he comes back",
    async (_name, label, time) => {
      storedElsewhere(1, {
        status: "submitted",
        savedAt: "2026-12-22T02:00:00.000Z",
        outputs: answer("negative"),
      });
      backend.submitted.add(1);
      await open();
      await userEvent.click(choice(label));
      if (chosen().length === 0) await userEvent.click(choice(label));
      await userEvent.click(submitButton());
      await noticed("標記已送出", "success");
      await screen.findByText("CANARY-題目 2");
      await press("上一筆");
      await screen.findByText("CANARY-題目 1");

      expect(status()).toBe(savedAt(time));
      expect(chosen()).toEqual([label]);
    },
  );
});
