/**
 * Step three's store (design D4, D6; clarification Q10; spec task-creation
 * 「抽樣筆數依大分類預填」, store half).
 */
import { beforeEach, describe, expect, it } from "vitest";

import {
  clearStartup,
  enterStartup,
  getStartupState,
  isStartupDirty,
  setIsolationEnabled,
  setSamplingRaw,
} from "./task-new-startup-store";

beforeEach(() => {
  clearStartup();
});

describe("task-new-startup-store", () => {
  it("starts blank, with data isolation on", () => {
    expect(getStartupState()).toEqual({
      samplingRaw: "",
      edited: false,
      prefilled: null,
      isolationEnabled: true,
    });
    expect(isStartupDirty()).toBe(false);
  });

  it("[03-02-S176] (store half) prefills on entering step three", () => {
    enterStartup(100, [0.12]);

    expect(getStartupState().samplingRaw).toBe("12");
    expect(isStartupDirty()).toBe(false);
  });

  it("沒手改過時依新的資料重算 (store half): 100 with classification, then 200 with generation too, is 36", () => {
    enterStartup(100, [0.12]);

    enterStartup(200, [0.12, 0.18]);

    expect(getStartupState().samplingRaw).toBe("36");
  });

  it("手改過的筆數不被覆蓋 (store half): an edited count is kept on entering again", () => {
    enterStartup(100, [0.12]);
    setSamplingRaw("30");

    enterStartup(20, [0.12]);

    expect(getStartupState()).toMatchObject({ samplingRaw: "30", edited: true });
  });

  it("keeps what was typed as typed, an empty field included", () => {
    enterStartup(100, [0.12]);

    setSamplingRaw("");

    expect(getStartupState().samplingRaw).toBe("");
  });

  it("is dirty when the count differs from the prefill or isolation is off", () => {
    enterStartup(100, [0.12]);
    setSamplingRaw("13");
    expect(isStartupDirty()).toBe(true);
    setSamplingRaw("12");
    expect(isStartupDirty()).toBe(false);

    setIsolationEnabled(false);

    expect(isStartupDirty()).toBe(true);
  });

  it("清除後全部回到初始: clearing returns to the start", () => {
    enterStartup(100, [0.12]);
    setSamplingRaw("30");
    setIsolationEnabled(false);

    clearStartup();

    expect(getStartupState()).toEqual({
      samplingRaw: "",
      edited: false,
      prefilled: null,
      isolationEnabled: true,
    });
  });
});
