/**
 * Saving the sampling settings (task-members-settings design D5, D14; spec
 * task-settings 「抽樣設定的編輯」「在抽樣設定關掉資料隔離先在畫面上確認」「基本
 * 資料重設的抽樣筆數標到下一次儲存抽樣設定」; clarification Q13): the screen's
 * checks stop the send, the confirmation rides on the request, refusals are
 * sorted by code alone and never show the backend's message.
 */
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import { taskData } from "../../task-detail-fixtures.test-helper";
import { SECTION_KEY, renderSection } from "../section-harness.test-helper";
import { isSettingsDirty, pruneSettingsEdits } from "../settings-edit-store";
import {
  REVISION,
  settingsBody,
  settingsData,
  settingsError,
  settingsUrl,
  thresholdsData,
} from "../settings-fixtures.test-helper";
import { SamplingSection } from "./sampling-section";

/** A task with 實體辨識, 序列標註 and 關係識別, with `targets` stored. */
function withTypes(targets: Record<string, number> = {}) {
  const outputTypes = ["entity_recognition", "sequence_tagging", "relation_identification"];
  const base = settingsData({ outputTypes });
  return {
    ...base,
    sampling: { ...base.sampling, agreementThresholds: thresholdsData(outputTypes, targets) },
  };
}

/** The target threshold field of the output type named `type`. */
function threshold(type: string): HTMLElement {
  return screen.getByRole("textbox", { name: `目標門檻 - ${type}` });
}

const WRONG_RELATION = "關係識別：目標門檻要介於 0 到 1。";

const RESET = settingsData({ resetSettings: ["samplingValue"] });
const SAVED = settingsData({ resetSettings: [] });

/** Answers the sampling save with `answer` and records each body. */
function samplingHandler(answer: () => Response): unknown[] {
  const sent: unknown[] = [];
  server.use(
    http.put(settingsUrl("task-sampling"), async ({ request }) => {
      sent.push(await request.json());
      return answer();
    }),
  );
  return sent;
}

afterEach(() => {
  pruneSettingsEdits([]);
});

describe("useSamplingSave", () => {
  it("sends the values unchanged and drops the reset tag once saved", async () => {
    const sent = samplingHandler(() => HttpResponse.json(settingsBody(SAVED)));
    const { user, notify } = renderSection(<SamplingSection />, RESET);
    expect(screen.getByTestId("sampling-reset-tag")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));
    expect(screen.getByLabelText("每回合抽樣筆數")).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: "抽樣設定已更新" }));
    });
    expect(sent).toEqual([
      {
        revision: REVISION,
        samplingValue: 12,
        minAnnotators: 2,
        isolationEnabled: true,
        confirmIsolationOff: false,
        agreementThresholds: [],
      },
    ]);
    expect(screen.getByRole("button", { name: "編輯抽樣設定" })).toBeInTheDocument();
  });

  it("keeps the stored target thresholds when only the sample count changes", async () => {
    const sent = samplingHandler(() => HttpResponse.json(settingsBody(SAVED)));
    const { user } = renderSection(
      <SamplingSection />,
      withTypes({ relation_identification: 0.755 }),
    );
    await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));
    const count = screen.getByLabelText("每回合抽樣筆數");
    await user.clear(count);
    await user.type(count, "20");

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]).toMatchObject({
      samplingValue: 20,
      agreementThresholds: [{ outputType: "relation_identification", targetThreshold: 0.755 }],
    });
  });

  it.each([1e-101, Number.MIN_VALUE, 0.1, 0.798, 1, 0])(
    "sends an untouched target of %d back as the same number",
    async (target) => {
      const sent = samplingHandler(() => HttpResponse.json(settingsBody(SAVED)));
      const { user } = renderSection(
        <SamplingSection />,
        withTypes({ entity_recognition: target }),
      );
      await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));
      expect(threshold("實體辨識")).not.toHaveDisplayValue(/e/);

      await user.click(screen.getByRole("button", { name: "儲存" }));

      await waitFor(() => {
        expect(sent).toMatchObject([
          { agreementThresholds: [{ outputType: "entity_recognition", targetThreshold: target }] },
        ]);
      });
    },
  );

  describe("a stored target of an output type the options know no default for", () => {
    /** 序列標註 has a target and no default in the shipped options, nor on the platform. */
    const UNREGISTERED = withTypes({ sequence_tagging: 0.7, relation_identification: 0.6 });
    /** The same with a default on the platform: the settings give it a threshold in force. */
    const STORED = {
      ...UNREGISTERED,
      sampling: {
        ...UNREGISTERED.sampling,
        agreementThresholds: UNREGISTERED.sampling.agreementThresholds.map((item) => ({
          ...item,
          effectiveThreshold: item.targetThreshold ?? item.effectiveThreshold,
        })),
      },
    };

    it("goes back unchanged when only the sample count changes", async () => {
      const sent = samplingHandler(() => HttpResponse.json(settingsBody(SAVED)));
      const { user } = renderSection(<SamplingSection />, STORED);
      await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));
      const count = screen.getByLabelText("每回合抽樣筆數");
      await user.clear(count);
      await user.type(count, "20");

      await user.click(screen.getByRole("button", { name: "儲存" }));

      await waitFor(() => {
        expect(sent).toMatchObject([
          {
            samplingValue: 20,
            agreementThresholds: [
              { outputType: "sequence_tagging", targetThreshold: 0.7 },
              { outputType: "relation_identification", targetThreshold: 0.6 },
            ],
          },
        ]);
      });
    });

    it("is not sent once the platform has no default for it, and the save works", async () => {
      const sent = samplingHandler(() => HttpResponse.json(settingsBody(SAVED)));
      const { user, notify } = renderSection(<SamplingSection />, UNREGISTERED);
      await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));

      await user.click(screen.getByRole("button", { name: "儲存" }));

      await waitFor(() => {
        expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: "抽樣設定已更新" }));
      });
      expect(sent).toHaveLength(1);
      expect(sent[0]).toHaveProperty("agreementThresholds", [
        { outputType: "relation_identification", targetThreshold: 0.6 },
      ]);
    });

    it("shows the failure when its default went away after the settings were read", async () => {
      samplingHandler(() =>
        settingsError(400, "TASK_SETTINGS_INVALID", "CANARY-type", [
          {
            field: "agreementThresholds.0.outputType",
            code: "threshold_not_allowed",
            location: "body",
            message: "CANARY-0",
          },
        ]),
      );
      const { user } = renderSection(<SamplingSection />, STORED);
      await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));

      await user.click(screen.getByRole("button", { name: "儲存" }));

      expect(await screen.findByText(/^儲存失敗，變更都沒有生效。/)).toBeInTheDocument();
      expect(threshold("關係識別")).toHaveValue("0.6");
    });
  });

  it("shows every wrong field at once with focus on the first and sends nothing", async () => {
    const sent = samplingHandler(() => HttpResponse.json(settingsBody(SAVED)));
    const { user } = renderSection(<SamplingSection />, withTypes());
    await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));
    const min = screen.getByLabelText("最少標記者數");
    await user.clear(min);
    await user.type(min, "0");
    await user.type(threshold("關係識別"), "2");

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(min).toHaveFocus();
    expect(screen.getByTestId("min-annotators-error")).toBeInTheDocument();
    expect(threshold("關係識別")).toHaveAccessibleDescription(WRONG_RELATION);
    expect(sent).toEqual([]);

    await user.type(min, "0");
    expect(screen.queryByTestId("min-annotators-error")).not.toBeInTheDocument();
    expect(threshold("關係識別")).toHaveAccessibleDescription(WRONG_RELATION);
  });

  it("keeps a minus as typed and refuses it on save, with focus on that field", async () => {
    const sent = samplingHandler(() => HttpResponse.json(settingsBody(SAVED)));
    const { user } = renderSection(<SamplingSection />, withTypes());
    await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));
    await user.type(threshold("實體辨識"), "-0.5");

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(threshold("實體辨識")).toHaveValue("-0.5");
    expect(threshold("實體辨識")).toHaveFocus();
    expect(threshold("實體辨識")).toHaveAccessibleDescription("實體辨識：目標門檻要介於 0 到 1。");
    expect(sent).toEqual([]);
  });

  it("puts a refused threshold under the type that was sent when the first one is blank", async () => {
    const sent = samplingHandler(() =>
      settingsError(400, "TASK_SETTINGS_INVALID", "CANARY-threshold", [
        {
          field: "agreementThresholds.0.targetThreshold",
          code: "threshold_out_of_range",
          location: "body",
          message: "CANARY-0",
        },
      ]),
    );
    const { user } = renderSection(<SamplingSection />, withTypes());
    await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));
    await user.type(threshold("關係識別"), "0.6");

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(threshold("關係識別")).toHaveFocus();
    });
    expect(threshold("關係識別")).toHaveAccessibleDescription(WRONG_RELATION);
    expect(threshold("實體辨識")).not.toHaveAttribute("aria-invalid");
    expect(sent).toMatchObject([
      { agreementThresholds: [{ outputType: "relation_identification", targetThreshold: 0.6 }] },
    ]);
    expect(screen.queryByText(/儲存失敗/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/CANARY-/);
  });

  it("uses the general line at the foot when the platform refuses the output type itself", async () => {
    samplingHandler(() =>
      settingsError(400, "TASK_SETTINGS_INVALID", "CANARY-type", [
        {
          field: "agreementThresholds.0.outputType",
          code: "threshold_not_allowed",
          location: "body",
          message: "CANARY-0",
        },
      ]),
    );
    const { user } = renderSection(<SamplingSection />, withTypes());
    await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));
    await user.type(threshold("實體辨識"), "0.9");

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(
      await screen.findByText("儲存失敗，變更都沒有生效。內容還在，可以再按一次「儲存」。"),
    ).toBeInTheDocument();
    expect(threshold("實體辨識")).toHaveValue("0.9");
    expect(threshold("實體辨識")).not.toHaveAttribute("aria-invalid");
  });

  it("shows the whole stored value and counts clearing it as a change", async () => {
    const sent = samplingHandler(() => HttpResponse.json(settingsBody(SAVED)));
    const { user } = renderSection(<SamplingSection />, withTypes({ entity_recognition: 0.755 }));
    await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));
    expect(threshold("實體辨識")).toHaveValue("0.755");
    expect(isSettingsDirty(SECTION_KEY)).toBe(false);

    await user.clear(threshold("實體辨識"));

    expect(isSettingsDirty(SECTION_KEY)).toBe(true);
    expect(threshold("實體辨識")).toHaveAttribute("placeholder", "0.80");
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await waitFor(() => {
      expect(sent).toMatchObject([{ agreementThresholds: [] }]);
    });
  });

  it("carries the dialog's confirmation when isolation is turned off", async () => {
    const sent = samplingHandler(() => HttpResponse.json(settingsBody(SAVED)));
    const { user, notify } = renderSection(<SamplingSection />);
    await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));
    await user.click(screen.getByRole("switch", { name: "是否啟用資料隔離（試標 / 正式）" }));
    await user.click(screen.getByRole("button", { name: "關掉隔離" }));

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]).toMatchObject({ isolationEnabled: false, confirmIsolationOff: true });
    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: "抽樣設定已更新" }));
    });
  });

  const MINIMUM = [
    {
      language: "zh-TW",
      edit: "編輯抽樣設定",
      field: "最少標記者數",
      save: "儲存",
      error: "最少標記者數需 >= 1。",
    },
    {
      language: "en",
      edit: "Edit Sampling settings",
      field: "Minimum annotators",
      save: "Save",
      error: "Minimum annotators must be >= 1.",
    },
  ] as const;

  describe.each(MINIMUM)(
    "[03-03-S130] 最少標記者數的下限在畫面上擋下 ($language)",
    ({ language, edit, field, save, error }) => {
      beforeEach(() => i18n.changeLanguage(language));
      afterEach(() => i18n.changeLanguage("zh-TW"));

      /** Types `typed` over the stored 2, presses the save and returns the field and what was sent. */
      async function saveMinimum(typed: string) {
        const sent = samplingHandler(() => HttpResponse.json(settingsBody(SAVED)));
        const { user } = renderSection(<SamplingSection />);
        await user.click(screen.getByRole("button", { name: edit }));
        const input = screen.getByLabelText(field);
        await user.clear(input);
        if (typed !== "") await user.type(input, typed);
        await user.click(screen.getByRole("button", { name: save }));
        return { input, sent };
      }

      it.each(["", "0", "1.5"])(
        "stops %j with focus on the field and sends nothing",
        async (typed) => {
          const { input, sent } = await saveMinimum(typed);

          expect(screen.getByTestId("min-annotators-error")).toHaveTextContent(error);
          expect(input).toHaveAccessibleDescription(error);
          expect(input).toHaveFocus();
          expect(sent).toEqual([]);
        },
      );

      it("saves 1 and goes back to the view", async () => {
        const { sent } = await saveMinimum("1");

        expect(await screen.findByRole("button", { name: edit })).toBeInTheDocument();
        expect(sent).toMatchObject([{ minAnnotators: 1 }]);
      });
    },
  );

  it("puts focus on the sample count first when both fields are wrong", async () => {
    samplingHandler(() => HttpResponse.json(settingsBody(SAVED)));
    const { user } = renderSection(<SamplingSection />);
    await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));
    await user.clear(screen.getByLabelText("每回合抽樣筆數"));
    await user.clear(screen.getByLabelText("最少標記者數"));

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(screen.getByLabelText("每回合抽樣筆數")).toHaveFocus();
    expect(screen.getByTestId("sampling-error")).toHaveTextContent(
      "每回合抽樣筆數要是 1 以上的整數。",
    );
  });

  it("shows the platform's out_of_range under the count from the language file", async () => {
    samplingHandler(() =>
      settingsError(400, "TASK_SETTINGS_INVALID", "CANARY-range 100", [
        { field: "samplingValue", code: "out_of_range", location: "body", message: "CANARY-100" },
      ]),
    );
    const { user } = renderSection(<SamplingSection />);
    await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));
    const count = screen.getByLabelText("每回合抽樣筆數");
    await user.clear(count);
    await user.type(count, "100");

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByTestId("sampling-error")).toHaveTextContent(
      "每回合抽樣筆數超出可抽樣的範圍，請調低後再儲存。",
    );
    await waitFor(() => {
      expect(count).toHaveFocus();
    });
    expect(document.body.textContent).not.toMatch(/CANARY-/);
    expect(screen.queryByText(/儲存失敗/)).not.toBeInTheDocument();
  });

  it("turns the switch back on with the general line on TASK_ISOLATION_OFF_UNCONFIRMED", async () => {
    samplingHandler(() => settingsError(409, "TASK_ISOLATION_OFF_UNCONFIRMED"));
    const { user } = renderSection(<SamplingSection />);
    await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));
    await user.click(screen.getByRole("switch", { name: "是否啟用資料隔離（試標 / 正式）" }));
    await user.click(screen.getByRole("button", { name: "關掉隔離" }));

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(screen.getByRole("switch", { name: "是否啟用資料隔離（試標 / 正式）" })).toBeChecked();
    });
    expect(
      screen.getByText("儲存失敗，變更都沒有生效。內容還在，可以再按一次「儲存」。"),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/CANARY-/);
  });

  it("ends the edit on TASK_NOT_DRAFT with the language file's sentence", async () => {
    samplingHandler(() => settingsError(409, "TASK_NOT_DRAFT"));
    const { user, notify } = renderSection(<SamplingSection />);
    await user.click(screen.getByRole("button", { name: "編輯抽樣設定" }));

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "error",
          message: "任務已經不是草稿，這個區塊不能再改，這次的變更沒有儲存。",
        }),
      );
    });
    expect(screen.getByRole("button", { name: "編輯抽樣設定" })).toBeInTheDocument();
  });

  it("shows the reason instead of 編輯 once the task left its draft", () => {
    renderSection(
      <SamplingSection />,
      settingsData(),
      taskData({ status: "official_run_in_progress" }),
    );

    expect(screen.getByRole("button", { name: "編輯抽樣設定" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByText("任務已離開草稿狀態")).toBeInTheDocument();
  });
});
