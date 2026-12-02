/**
 * The profile section (spec account-profile 「儲存姓名與聯絡方式」「姓名與聯絡方式
 * 不合規則時不送出」「個人資料只回本人可見且遮蔽過的欄位」「沒有改自己角色、停用
 * 自己或動別人帳號的操作」「平台沒有回應時顯示可重試的說明」; profile-settings
 * task 10.1). MSW answers the PATCH; the toast slot belongs to the shell, so
 * these tests read what the section asked it to show. The sidebar half of
 * S05 is in src/app/profile-page.test.tsx.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { getGetCurrentProfileQueryKey } from "@/api/generated/label-suite";
import type { ProfileData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { isRecord } from "@/lib/type-guards";
import { server } from "@/test/msw-server";
import {
  CURRENT_PROFILE_URL,
  SPEC_PROFILE,
  profileBody,
  profileErrorResponse,
} from "@/test/profile-fixtures";

import type { ProfileNotice } from "./notice";
import { ProfileInfoSection } from "./profile-info-section";
import { useEmailChange } from "./email-change/use-email-change";

const UNAVAILABLE = "平台暫時沒有回應，請稍後再試。";
const FULL_EMAIL = "ms.chen@gmail.com";

let notices: ProfileNotice[] = [];
let patches: unknown[] = [];

/** Answers PATCH by echoing the body back as the stored profile, trimmed like the backend. */
function echoPatch(): void {
  server.use(
    http.patch(CURRENT_PROFILE_URL, async ({ request }) => {
      const body: unknown = await request.json();
      patches.push(body);
      if (
        !isRecord(body) ||
        typeof body.name !== "string" ||
        typeof body.contactInfo !== "string"
      ) {
        return profileErrorResponse("VALIDATION_FAILED", 422);
      }
      return HttpResponse.json(
        profileBody({ ...SPEC_PROFILE, name: body.name.trim(), contactInfo: body.contactInfo }),
      );
    }),
  );
}

/** Records PATCH bodies and answers with `answer`. */
function answerPatch(answer: () => Response | Promise<Response>): void {
  server.use(
    http.patch(CURRENT_PROFILE_URL, async ({ request }) => {
      const body: unknown = await request.json();
      patches.push(body);
      return answer();
    }),
  );
}

/** Props of {@link WithEmailChange}. */
interface WithEmailChangeProps {
  /** The stored profile. */
  profile: ProfileData;
}

/** The section with the page's Email change hook, as ProfilePage wires it. */
function WithEmailChange({ profile }: WithEmailChangeProps) {
  const notify = (notice: ProfileNotice) => {
    notices.push(notice);
  };
  const emailChange = useEmailChange(profile, notify);
  return (
    <ProfileInfoSection
      profile={profile}
      account={{ name: profile.name, email: FULL_EMAIL }}
      notify={notify}
      emailChange={emailChange}
    />
  );
}

/** Renders the section for `profile` with a fresh cache. */
function renderSection(profile: ProfileData = SPEC_PROFILE): QueryClient {
  const client = createQueryClient();
  client.setQueryData(getGetCurrentProfileQueryKey(), {
    data: profile,
    meta: { traceId: "t", timestamp: "x" },
  });
  render(
    <QueryClientProvider client={client}>
      <WithEmailChange profile={profile} />
    </QueryClientProvider>,
  );
  return client;
}

function nameField(): HTMLElement {
  return screen.getByRole("textbox", { name: /姓名/ });
}

function contactField(): HTMLElement {
  return screen.getByRole("textbox", { name: "聯絡方式" });
}

function saveButton(): HTMLElement {
  return screen.getByRole("button", { name: "儲存" });
}

beforeEach(() => {
  notices = [];
  patches = [];
});

describe("個人資料區塊的內容", () => {
  it("[01-04-S04] 這一頁沒有改自己角色或停用自己的操作: only name, contact, the masked Email with 變更, and Save", () => {
    renderSection();

    const region = screen.getByRole("region", { name: "個人資料" });
    expect(within(region).getAllByRole("textbox")).toHaveLength(3);
    expect(
      within(region)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["變更", "儲存"]);
    expect(within(region).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(region).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(region).queryByRole("switch")).not.toBeInTheDocument();
    expect(region).not.toHaveTextContent(/角色|帳號狀態|停用/);
  });

  it("個人設定頁的 Email 只顯示遮蔽字串: read-only, named 電子郵件（已遮蔽）, no full Email", () => {
    renderSection();

    const email = screen.getByRole("textbox", { name: "電子郵件（已遮蔽）" });
    expect(email).toHaveValue("ms.***@gmail.com");
    expect(email).toHaveAttribute("readonly");
    expect(document.body).not.toHaveTextContent(FULL_EMAIL);
    expect(screen.queryByDisplayValue(FULL_EMAIL)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "變更電子郵件" })).toHaveTextContent("變更");
  });

  it("shows the initials as a non-interactive 72px circle hidden from assistive technology", () => {
    renderSection();

    const avatar = screen.getByTestId("avatar-preview");
    expect(avatar).toHaveTextContent("王");
    expect(avatar).toHaveAttribute("aria-hidden", "true");
    expect(avatar).not.toHaveAttribute("role");
    expect(avatar).not.toHaveAttribute("tabindex");
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it("marks the name as required and shows the stored values", () => {
    renderSection({ ...SPEC_PROFILE, contactInfo: "手機 0912" });

    expect(nameField()).toHaveValue("王小明");
    expect(nameField()).toHaveAttribute("aria-required", "true");
    expect(contactField()).toHaveValue("手機 0912");
    expect(screen.getByText("7 / 255")).toBeInTheDocument();
    expect(contactField()).toHaveAccessibleDescription(/可填寫電話、LINE 或其他聯絡方式/);
  });
});

describe("主按鈕的版面", () => {
  it("puts 儲存 at the right of the card on desktop widths, full width on phones", () => {
    renderSection();

    const button = within(screen.getByRole("region", { name: "個人資料" })).getByRole("button", {
      name: "儲存",
    });
    expect(button.parentElement).toHaveClass("md:justify-end");
    expect(button).toHaveClass("w-full", "md:w-auto");
  });
});

describe("儲存姓名與聯絡方式", () => {
  it("[01-04-S07] 改聯絡方式: PATCH 200 and 儲存成功", async () => {
    const user = userEvent.setup();
    echoPatch();
    const client = renderSection();

    await user.type(contactField(), "LINE: ming0101");
    await user.click(saveButton());

    await waitFor(() => {
      expect(notices).toEqual([{ variant: "success", message: "儲存成功" }]);
    });
    expect(patches).toEqual([{ name: "王小明", contactInfo: "LINE: ming0101" }]);
    expect(contactField()).toHaveValue("LINE: ming0101");
    expect(
      client.getQueryData<{ data: ProfileData }>(getGetCurrentProfileQueryKey())?.data.contactInfo,
    ).toBe("LINE: ming0101");
  });

  it("[01-04-S08] 聯絡方式可以留空: an emptied contact saves with no error", async () => {
    const user = userEvent.setup();
    echoPatch();
    renderSection({ ...SPEC_PROFILE, contactInfo: "手機 0912" });

    await user.clear(contactField());
    await user.click(saveButton());

    await waitFor(() => {
      expect(notices).toEqual([{ variant: "success", message: "儲存成功" }]);
    });
    expect(patches).toEqual([{ name: "王小明", contactInfo: "" }]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("[01-04-S05] sends the trimmed name and shows what the backend stored", async () => {
    const user = userEvent.setup();
    echoPatch();
    renderSection();

    await user.clear(nameField());
    await user.type(nameField(), "  王大明  ");
    await user.click(saveButton());

    await waitFor(() => {
      expect(notices).toHaveLength(1);
    });
    expect(patches).toEqual([{ name: "王大明", contactInfo: "" }]);
    expect(nameField()).toHaveValue("王大明");
  });

  it("disables the section's controls while saving and sends once on a double click", async () => {
    const user = userEvent.setup();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    answerPatch(async () => {
      await held;
      return HttpResponse.json(profileBody());
    });
    renderSection();

    await user.dblClick(saveButton());

    const busy = await screen.findByRole("button", { name: "載入中" });
    expect(busy).toBeDisabled();
    expect(nameField()).toBeDisabled();
    expect(contactField()).toBeDisabled();
    release();
    await waitFor(() => {
      expect(saveButton()).toBeEnabled();
    });
    expect(patches).toHaveLength(1);
  });
});

describe("姓名與聯絡方式不合規則時不送出", () => {
  it.each([
    ["", "cleared"],
    ["   ", "only spaces"],
  ])(
    "[01-04-S06] 姓名清空不送出 (%#: %s): the sentence, focus on the name, no PATCH",
    async (value) => {
      const user = userEvent.setup();
      echoPatch();
      renderSection();

      await user.clear(nameField());
      if (value !== "") await user.type(nameField(), value);
      await user.click(saveButton());

      expect(await screen.findByRole("alert")).toHaveTextContent("姓名為必填欄位");
      expect(nameField()).toHaveFocus();
      expect(nameField()).toHaveAttribute("aria-invalid", "true");
      expect(nameField()).toHaveAccessibleDescription("姓名為必填欄位");
      expect(patches).toEqual([]);
    },
  );

  it("[01-04-S60] 姓名超過一百字: the sentence, no PATCH", async () => {
    const user = userEvent.setup();
    echoPatch();
    renderSection();

    await user.clear(nameField());
    await user.click(nameField());
    await user.paste("名".repeat(101));
    await user.click(saveButton());

    expect(await screen.findByRole("alert")).toHaveTextContent("姓名最多 100 字");
    expect(patches).toEqual([]);
  });

  it("accepts exactly 100 characters", async () => {
    const user = userEvent.setup();
    echoPatch();
    renderSection();

    await user.clear(nameField());
    await user.click(nameField());
    await user.paste("名".repeat(100));
    await user.click(saveButton());

    await waitFor(() => {
      expect(patches).toHaveLength(1);
    });
  });

  it("[01-04-S09] 聯絡方式顯示字數: the count follows every character", async () => {
    const user = userEvent.setup();
    renderSection();

    const typed = "LINE: ab1234";
    for (const [index, character] of Array.from(typed).entries()) {
      await user.type(contactField(), character);
      expect(screen.getByText(`${String(index + 1)} / 255`)).toBeInTheDocument();
    }
    expect(screen.getByText("12 / 255")).toBeInTheDocument();
  });

  it("[01-04-S10] 聯絡方式超過上限: the sentence, no PATCH", async () => {
    const user = userEvent.setup();
    echoPatch();
    renderSection();

    await user.click(contactField());
    await user.paste("a".repeat(256));
    await user.click(saveButton());

    expect(await screen.findByRole("alert")).toHaveTextContent("聯絡方式不能超過 255 個字元");
    expect(contactField()).toHaveFocus();
    expect(patches).toEqual([]);
  });

  it("puts focus on the first field in error and clears a field's error on input", async () => {
    const user = userEvent.setup();
    echoPatch();
    renderSection();

    await user.clear(nameField());
    await user.click(contactField());
    await user.paste("a".repeat(256));
    await user.click(saveButton());

    expect(nameField()).toHaveFocus();
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    await user.type(nameField(), "王");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(nameField()).not.toHaveAttribute("aria-invalid");
  });
});

describe("平台沒有回應時顯示可重試的說明", () => {
  it.each([
    ["a 503", () => profileErrorResponse("DATABASE_UNAVAILABLE", 503)],
    ["a failed connection", () => HttpResponse.error()],
    ["a 409", () => profileErrorResponse("ACCOUNT_UPDATE_CONFLICT", 409)],
  ])(
    "[01-04-S59] 送出後平台沒有回應 (%s): the sentence in the section, values kept, Save again",
    async (_label, answer) => {
      const user = userEvent.setup();
      answerPatch(answer);
      renderSection();

      await user.clear(nameField());
      await user.type(nameField(), "王大明");
      await user.type(contactField(), "LINE: ming0101");
      await user.click(saveButton());

      const region = screen.getByRole("region", { name: "個人資料" });
      expect(await within(region).findByRole("alert")).toHaveTextContent(UNAVAILABLE);
      expect(nameField()).toHaveValue("王大明");
      expect(contactField()).toHaveValue("LINE: ming0101");
      expect(saveButton()).toBeEnabled();
      expect(notices).toEqual([]);
    },
  );

  it("clears the sentence when the next save succeeds", async () => {
    const user = userEvent.setup();
    let failing = true;
    server.use(
      http.patch(CURRENT_PROFILE_URL, async () => {
        await delay(1);
        return failing ? HttpResponse.error() : HttpResponse.json(profileBody());
      }),
    );
    renderSection();

    await user.click(saveButton());
    await screen.findByRole("alert");
    failing = false;
    await user.click(saveButton());

    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
    expect(notices).toHaveLength(1);
  });
});
