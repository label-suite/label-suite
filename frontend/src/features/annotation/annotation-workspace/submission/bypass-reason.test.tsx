/** The reason for 「無法判定」 (spec 04-02 §「無法判定」 第 6、15 條; ui-design §「無法判定」). */
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { BypassReason } from "./bypass-reason";

function Page({ start }: { start: string }) {
  const [reason, setReason] = useState(start);
  return <BypassReason value={reason} onChange={setReason} />;
}
const box = () => screen.getByRole("textbox");

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

describe.each([
  ["zh-TW", "無法判定的理由", "理由會隨標記送出寫入歷程，審核員可見", "已達字數上限 500 字"],
  [
    "en",
    "Reason for marking this undecidable",
    "This reason is written into the history on submit, visible to the reviewer.",
    "You have reached the 500-character limit",
  ],
] as const)("%s", (language, label, help, limit) => {
  it("has a name and says all the time who reads it", async () => {
    await changeInterfaceLanguage(language);
    render(<Page start="" />);

    expect(screen.getByRole("textbox", { name: label })).toHaveAccessibleDescription(help);
    expect(screen.getByText(help)).toBeVisible();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("[04-02-S406] 無法判定的理由最多 500 字: typed, pasted and with an input method", async () => {
    await changeInterfaceLanguage(language);
    const full = `${"字".repeat(499)}😀`;
    render(<Page start={full.slice(0, 499)} />);
    expect(screen.queryByText(limit)).toBeNull();

    await userEvent.type(box(), "😀呀");
    expect(box()).toHaveValue(full);
    expect(screen.getByRole("status")).toHaveTextContent(limit);

    await userEvent.paste("再多一些");
    expect(box()).toHaveValue(full);

    fireEvent.compositionStart(box());
    fireEvent.change(box(), { target: { value: `${full}ㄏㄠ` } });
    expect(box()).toHaveValue(`${full}ㄏㄠ`);
    fireEvent.compositionEnd(box());
    expect(box()).toHaveValue(full);
    expect(screen.getByText(help)).toBeVisible();
  });
});
