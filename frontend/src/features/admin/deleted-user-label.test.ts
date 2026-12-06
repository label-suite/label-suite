/**
 * The name a deleted account goes by (account-deletion ui-design §文案 DL-10,
 * §元件樹 deletedUserLabel): built from the short code alone, in the
 * interface language.
 */
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { deletedUserLabel } from "./deleted-user-label";

describe("deletedUserLabel", () => {
  it("reads 「已刪除的使用者 #短碼」 in the Chinese interface", () => {
    expect(deletedUserLabel("7KQ2MX", i18n.getFixedT("zh-TW", "admin"))).toBe(
      "已刪除的使用者 #7KQ2MX",
    );
  });

  it("reads 「Deleted user #code」 in the English interface", () => {
    expect(deletedUserLabel("R4TW9P", i18n.getFixedT("en", "admin"))).toBe("Deleted user #R4TW9P");
  });
});
