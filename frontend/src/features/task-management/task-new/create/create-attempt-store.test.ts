/**
 * The create attempt (design D4; clarification Q6, Q11; spec task-creation
 * 「同一次建立帶同一個識別」「送出中不能重複送出」, store half).
 */
import { beforeEach, describe, expect, it } from "vitest";

import {
  beginCreateAttempt,
  clearCreateAttempt,
  failCreateAttempt,
  getCreateAttempt,
  rememberExpectedAccount,
  succeedCreateAttempt,
} from "./create-attempt-store";

const INITIAL = {
  key: null,
  expectedAccountId: null,
  phase: "idle",
  sent: false,
  lastError: null,
  lastProblem: null,
  lastRefusal: null,
  createdTaskId: null,
};

let made = 0;
function makeKey(): string {
  made += 1;
  return `key-${String(made)}`;
}

beforeEach(() => {
  made = 0;
  clearCreateAttempt();
});

describe("create-attempt-store", () => {
  it("starts idle without a key", () => {
    expect(getCreateAttempt()).toEqual(INITIAL);
  });

  it("remembers the first account only", () => {
    rememberExpectedAccount("account-a");
    rememberExpectedAccount("account-b");

    expect(getCreateAttempt().expectedAccountId).toBe("account-a");
  });

  it("makes the key on the first press and marks it submitting", () => {
    rememberExpectedAccount("account-a");

    const sent = beginCreateAttempt(makeKey);

    expect(sent).toEqual({ key: "key-1", expectedAccountId: "account-a" });
    expect(getCreateAttempt()).toMatchObject({
      key: "key-1",
      phase: "submitting",
      lastError: null,
    });
  });

  it("失敗後再按用同一個識別 (store half): a failure keeps the key, and its error goes on the next press", () => {
    beginCreateAttempt(makeKey);
    failCreateAttempt("failed");
    expect(getCreateAttempt()).toMatchObject({ phase: "idle", lastError: "failed", key: "key-1" });

    const again = beginCreateAttempt(makeKey);

    expect(again.key).toBe("key-1");
    expect(getCreateAttempt().lastError).toBeNull();
  });

  it("衝突之後再按換新的識別 (store half): a conflict drops the key, the next press makes a new one", () => {
    beginCreateAttempt(makeKey);
    failCreateAttempt("conflict");
    expect(getCreateAttempt().key).toBeNull();

    expect(beginCreateAttempt(makeKey).key).toBe("key-2");
  });

  it("records the created task", () => {
    beginCreateAttempt(makeKey);

    succeedCreateAttempt("task-1");

    expect(getCreateAttempt()).toMatchObject({ phase: "succeeded", createdTaskId: "task-1" });
  });

  it("makes a UUID by default", () => {
    expect(beginCreateAttempt().key).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it("清除後全部回到初始: clearing returns to the start", () => {
    rememberExpectedAccount("account-a");
    beginCreateAttempt(makeKey);
    failCreateAttempt("failed");

    clearCreateAttempt();

    expect(getCreateAttempt()).toEqual(INITIAL);
  });
});
