/** Which relations leave with an entity, told before anything is sent (spec 04-02 §仲裁版面 第 22 條; N2). */
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { LeavingRelations } from "./leaving-relations";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

const ONE = ["左心耳→位於→心房"];
const TWO = [...ONE, "左心耳→產生→淤滯"];
const WITH = [{ relation: "關係識別", entity: "實體辨識" }];

describe("LeavingRelations", () => {
  it.each([
    ["zh-TW", ONE, "用到這些實體的 1 筆關係會一起不進最終答案：左心耳→位於→心房"],
    ["zh-TW", TWO, "用到這些實體的 2 筆關係會一起不進最終答案：左心耳→位於→心房、左心耳→產生→淤滯"],
    [
      "en",
      ONE,
      "Relations that will also leave the final answer because they use these entities: 1 (左心耳→位於→心房)",
    ],
    [
      "en",
      TWO,
      "Relations that will also leave the final answer because they use these entities: 2 (左心耳→位於→心房, 左心耳→產生→淤滯)",
    ],
  ] as const)("%s: %j", async (language, relations, words) => {
    await changeInterfaceLanguage(language);
    render(<LeavingRelations relations={relations} undecidableWith={[]} />);

    expect(screen.getByRole("status").textContent).toBe(words);
  });

  it.each([
    ["zh-TW", "關係識別", "實體辨識", "關係識別一併記為無法判定，共用實體辨識的理由。"],
    [
      "en",
      "Relation Identification",
      "Entity Recognition",
      "Relation Identification is marked undecidable too and shares the reason given for Entity Recognition.",
    ],
  ] as const)("連帶「無法判定」(%s)", async (language, relation, entity, words) => {
    await changeInterfaceLanguage(language);
    render(<LeavingRelations relations={[]} undecidableWith={[{ relation, entity }]} />);

    expect(screen.getByRole("status").textContent).toBe(words);
  });

  it("沒有時不出現, and the same region tells what comes later", () => {
    const { rerender } = render(<LeavingRelations relations={[]} undecidableWith={[]} />);
    const region = screen.getByRole("status");
    expect(region).toBeEmptyDOMElement();
    rerender(<LeavingRelations relations={ONE} undecidableWith={WITH} />);

    expect(screen.getByRole("status")).toBe(region);
    expect(region.children).toHaveLength(2);
  });
});
