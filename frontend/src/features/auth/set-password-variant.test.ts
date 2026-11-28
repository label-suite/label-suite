/**
 * Which copy the set-password page uses (spec password-reset「受邀者的設定密碼文案」;
 * frontend-routing「設定密碼頁的瀏覽器標題」; clarification D24, design D13):
 * the invitee's only once a check said the link is usable and is an
 * invitation, the reset copy in every other result.
 */
import { describe, expect, it } from "vitest";

import { setPasswordCopy, setPasswordVariant } from "./set-password-variant";

describe("setPasswordVariant", () => {
  it.each(["checking", "unusable", "unavailable"] as const)(
    "uses the reset copy while %s, whatever the purpose",
    (outcome) => {
      expect(setPasswordVariant(outcome, "invite")).toBe("reset");
      expect(setPasswordVariant(outcome, "reset")).toBe("reset");
      expect(setPasswordVariant(outcome, null)).toBe("reset");
    },
  );

  it.each(["ready", "success"] as const)("follows the answered purpose once %s", (outcome) => {
    expect(setPasswordVariant(outcome, "invite")).toBe("invite");
    expect(setPasswordVariant(outcome, "reset")).toBe("reset");
  });
});

describe("setPasswordCopy", () => {
  it("returns keys, not words, so a language switch only redraws", () => {
    expect(setPasswordCopy("reset")).toEqual({
      pageName: "resetPassword.pageName",
      region: "resetPassword.region",
      title: "resetPassword.title",
      subtitle: "resetPassword.subtitle",
      subtitleDone: "resetPassword.subtitleDone",
      submit: "resetPassword.submit",
      success: "resetPassword.success",
    });
    expect(setPasswordCopy("invite")).toEqual({
      pageName: "setPassword.pageName",
      region: "setPassword.region",
      title: "setPassword.title",
      subtitle: "setPassword.subtitle",
      subtitleDone: "setPassword.subtitleDone",
      submit: "setPassword.submit",
      success: "setPassword.success",
    });
  });
});
