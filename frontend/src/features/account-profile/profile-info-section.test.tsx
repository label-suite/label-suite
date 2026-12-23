/**
 * The profile section (spec account-profile 「儲存姓名與聯絡方式」「姓名與聯絡方式
 * 不合規則時不送出」「個人資料只回本人可見且遮蔽過的欄位」「沒有改自己角色、停用
 * 自己或動別人帳號的操作」「平台沒有回應時顯示可重試的說明」; profile-settings
 * task 10.1). MSW answers the PATCH; the toast slot belongs to the shell, so
 * these tests read what the section asked it to show. The sidebar half of
 * S05 is in src/app/profile-page.test.tsx.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ProfileData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { isRecord } from "@/lib/type-guards";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { endSession } from "@/lib/session-signal";
import { server } from "@/test/msw-server";
// Without it Node 26 cannot send the chosen file, and the save fails by itself.
import "@/test/blob-stream";
import { heldVariables } from "@/test/mutation-variables";
import {
  CURRENT_PROFILE_URL,
  SPEC_PROFILE,
  profileBody,
  profileErrorBody,
  profileErrorResponse,
} from "@/test/profile-fixtures";
import { SPEC_MEMBER } from "@/test/session-fixtures";

import { profileQueryKey } from "./profile-query";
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
  /** Whether the editing cell is closed, so the section shows values only. */
  locked?: boolean;
}

/** The section with the page's Email change hook, as ProfilePage wires it. */
function WithEmailChange({ profile, locked = false }: WithEmailChangeProps) {
  const notify = (notice: ProfileNotice) => {
    notices.push(notice);
  };
  const emailChange = useEmailChange(SPEC_MEMBER.id, profile, notify);
  return (
    <ProfileInfoSection
      profile={profile}
      account={{
        id: SPEC_MEMBER.id,
        name: profile.name,
        email: FULL_EMAIL,
        isCurrent: () => true,
        updateSession: () => undefined,
      }}
      notify={notify}
      emailChange={emailChange}
      locked={locked}
    />
  );
}

/** Renders the section for `profile` with a fresh cache. */
function renderSection(profile: ProfileData = SPEC_PROFILE, locked = false): QueryClient {
  const client = createQueryClient();
  client.setQueryData(profileQueryKey(SPEC_MEMBER.id), {
    data: profile,
    meta: { traceId: "t", timestamp: "x" },
  });
  render(
    <QueryClientProvider client={client}>
      <WithEmailChange profile={profile} locked={locked} />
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

function fileInput(): HTMLInputElement {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error("missing avatar picker");
  return input;
}

describe("avatar drafts", () => {
  const endpoint = CURRENT_PROFILE_URL + "-avatar";
  const pngFile = new File(["picture bytes"], "avatar.png", { type: "image/png" });
  const select = (file: File | null) =>
    fireEvent.change(fileInput(), { target: { files: file ? [file] : [] } });

  it.each(["PATCH", "PUT"])(
    "includes the draft owner's account on the first %s",
    async (method) => {
      let header: string | null = null;
      const handler = method === "PATCH" ? http.patch : http.put;
      server.use(
        handler(method === "PATCH" ? CURRENT_PROFILE_URL : endpoint, ({ request }) => {
          header = request.headers.get("X-Expected-Account-Id");
          return HttpResponse.json(profileBody());
        }),
      );
      renderSection();
      if (method === "PUT") select(pngFile);
      await userEvent.click(saveButton());
      await waitFor(() => {
        expect(notices).toHaveLength(1);
      });
      expect(header).toBe(SPEC_MEMBER.id);
    },
  );

  it.each(["avatar", "name", "contactInfo"])(
    "preserves the draft and identifies the server's rejected %s field",
    async (field) => {
      const user = userEvent.setup();
      server.use(
        http.put(endpoint, () =>
          HttpResponse.json(
            {
              ...profileErrorBody("VALIDATION_FAILED"),
              errors: [{ location: "body", field, code: "invalid", message: "欄位不合規則" }],
            },
            { status: 422 },
          ),
        ),
      );
      renderSection();
      select(pngFile);
      await user.click(saveButton());
      expect(await screen.findByRole("alert")).toHaveTextContent(
        field === "avatar" ? "檔案格式或大小不符" : "欄位不合規則",
      );
      expect(screen.getByTestId("avatar-preview").querySelector("img")).toBeInTheDocument();
      if (field === "avatar") expect(saveButton()).toBeDisabled();
      else
        expect(field === "name" ? nameField() : contactField()).toHaveAccessibleDescription(
          /欄位不合規則/,
        );
    },
  );

  it.each([
    ["saved", () => HttpResponse.json(profileBody())],
    ["refused", () => profileErrorResponse("PERMISSION_DENIED", 403)],
  ])(
    "an answer to an earlier session of the same account changes nothing (%s)",
    async (_, answer) => {
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let reached = 0;
      server.use(
        http.put(endpoint, async () => {
          reached += 1;
          await held;
          return answer();
        }),
      );
      const client = renderSection();
      select(pngFile);
      await userEvent.click(saveButton());
      await waitFor(() => {
        expect(reached).toBe(1);
      });
      // Still under way: nothing has failed by itself.
      expect(screen.getByRole("button", { name: "載入中" })).toBeDisabled();
      expect(screen.queryByRole("alert")).toBeNull();
      const cancel = vi.spyOn(client, "cancelQueries");
      const write = vi.spyOn(client, "setQueryData");

      // The account signs in again: its id is the same, its session is not.
      act(() => {
        endSession(client);
      });
      release();
      await waitFor(() => {
        expect(heldVariables(client)).toEqual([]);
        expect(saveButton()).toBeEnabled();
      });

      expect(cancel).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
      expect(notices).toEqual([]);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByTestId("avatar-preview").querySelector("img")).toBeInTheDocument();
    },
  );

  it("sends one file form with the text fields, preserves its draft on failure and retries", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    let attempts = 0;
    server.use(
      http.put(endpoint, () =>
        ++attempts === 1 ? HttpResponse.error() : HttpResponse.json(profileBody()),
      ),
    );
    try {
      const client = renderSection();
      await user.type(contactField(), "Contact");
      select(pngFile);
      const preview = screen.getByTestId("avatar-preview");
      expect(preview.querySelector("img")?.src).toMatch(/^blob:/);
      select(null);
      await user.click(saveButton());
      expect(await screen.findByRole("alert")).toHaveTextContent(UNAVAILABLE);
      await waitFor(() => {
        expect(heldVariables(client)).toEqual([]);
      });
      expect(preview.querySelector("img")?.src).toMatch(/^blob:/);
      expect(contactField()).toHaveValue("Contact");
      await user.click(saveButton());
      await waitFor(() => {
        expect(notices).toHaveLength(1);
        expect(heldVariables(client)).toEqual([]);
      });
      const uploads = fetchSpy.mock.calls.filter(([, init]) => init?.method === "PUT");
      expect(uploads).toHaveLength(2);
      for (const [, init] of uploads) {
        const form = init?.body;
        if (!(form instanceof FormData)) throw new Error("missing multipart form");
        expect(form.get("avatar")).toBe(pngFile);
        expect(form.get("avatarAction")).toBe("replace");
        expect(form.get("name")).toBe(SPEC_PROFILE.name);
        expect(form.get("contactInfo")).toBe("Contact");
      }
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("revokes the preview when removing it, returns focus, and sends no file with remove", async () => {
    const user = userEvent.setup();
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    server.use(http.put(endpoint, () => HttpResponse.json(profileBody())));
    try {
      renderSection();
      select(pngFile);
      const url = screen.getByTestId("avatar-preview").querySelector("img")?.src;
      await user.click(screen.getByRole("button", { name: "移除頭像" }));
      expect(revoke).toHaveBeenCalledWith(url);
      expect(screen.getByRole("button", { name: "上傳大頭照" })).toHaveFocus();
      expect(screen.queryByRole("button", { name: "移除頭像" })).toBeNull();
      select(pngFile);
      expect(screen.getByTestId("avatar-preview").querySelector("img")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "移除頭像" }));
      await user.click(saveButton());
      await waitFor(() => {
        expect(notices).toHaveLength(1);
      });
      const form = fetchSpy.mock.calls.find(([, init]) => init?.method === "PUT")?.[1]?.body;
      if (!(form instanceof FormData)) throw new Error("missing multipart form");
      expect(form.get("avatarAction")).toBe("remove");
      expect(form.has("avatar")).toBe(false);
    } finally {
      revoke.mockRestore();
      fetchSpy.mockRestore();
    }
  });

  it("keeps the last preview, blocks invalid files and accepts the inclusive 5 MiB limit", async () => {
    renderSection();
    select(pngFile);
    const preview = screen.getByTestId("avatar-preview").querySelector("img")?.src;
    for (const file of [
      new File(["x"], "unsupported.gif", { type: "image/gif" }),
      new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.png", { type: "image/png" }),
    ]) {
      select(file);
      expect(screen.getByRole("alert")).toHaveTextContent(
        "檔案格式或大小不符：請選擇 JPG、PNG 或 WebP，且不超過 5 MB",
      );
      expect(screen.getByTestId("avatar-preview").querySelector("img")?.src).toBe(preview);
      expect(saveButton()).toBeDisabled();
    }
    await act(async () => changeInterfaceLanguage("en"));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Invalid file: choose a JPG, PNG or WebP up to 5 MB",
    );
    const picker = screen.getByRole("button", { name: "Upload avatar" });
    expect(picker).toHaveAccessibleDescription(/JPG, PNG, or WebP — max 5 MB/);
    select(new File([new Uint8Array(5 * 1024 * 1024)], "limit.webp", { type: "image/webp" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });
});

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
    ).toEqual(["王", "變更", "儲存"]);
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

  it("offers a named upload control with the format hint and decorative initials", () => {
    renderSection();

    const avatar = screen.getByTestId("avatar-preview");
    expect(avatar).toHaveTextContent("王");
    expect(avatar).toHaveAttribute("aria-hidden", "true");
    expect(avatar).not.toHaveAttribute("role");
    expect(avatar).not.toHaveAttribute("tabindex");
    expect(screen.getByRole("button", { name: "上傳大頭照" })).toHaveAccessibleDescription(
      "JPG, PNG 或 WebP，上限 5 MB",
    );
    expect(fileInput()).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");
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
      client.getQueryData<{ data: ProfileData }>(profileQueryKey(SPEC_MEMBER.id))?.data.contactInfo,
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

describe("個人資料區塊的追蹤碼 (error-trace-id)", () => {
  it("[07-01-S80] 區段錯誤訊息附上追蹤碼: values kept, Save usable, the fields describe no trace id", async () => {
    const user = userEvent.setup();
    answerPatch(() =>
      HttpResponse.json(
        { ...profileErrorBody("INTERNAL_ERROR"), traceId: "9c1d7e2a" },
        {
          status: 500,
        },
      ),
    );
    renderSection();

    await user.clear(nameField());
    await user.type(nameField(), "王大明");
    await user.type(contactField(), "LINE: ming0101");
    await user.click(saveButton());

    const region = screen.getByRole("region", { name: "個人資料" });
    const alert = await within(region).findByRole("alert");
    expect(alert).toHaveTextContent(new RegExp(`^${UNAVAILABLE}追蹤碼：9c1d7e2a複製$`));
    expect(nameField()).toHaveValue("王大明");
    expect(contactField()).toHaveValue("LINE: ming0101");
    expect(saveButton()).toBeEnabled();
    for (const element of document.querySelectorAll("[aria-describedby]")) {
      const described = (element.getAttribute("aria-describedby") ?? "")
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ");
      expect(described).not.toContain("追蹤碼");
      expect(described).not.toContain("複製追蹤碼");
    }
  });

  it("422 欄位錯誤不附追蹤碼", async () => {
    const user = userEvent.setup();
    answerPatch(() =>
      HttpResponse.json(
        {
          ...profileErrorBody("VALIDATION_FAILED"),
          traceId: "9c1d7e2a",
          errors: [{ field: "name", location: "body", message: "姓名有誤", code: "invalid" }],
        },
        { status: 422 },
      ),
    );
    renderSection();

    await user.click(saveButton());

    await waitFor(() => {
      expect(nameField()).toHaveAttribute("aria-invalid", "true");
    });
    expect(screen.queryByText(/追蹤碼/)).toBeNull();
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });

  it("[07-01-S75] 斷線不附追蹤碼", async () => {
    const user = userEvent.setup();
    answerPatch(() => HttpResponse.error());
    renderSection();

    await user.click(saveButton());

    const region = screen.getByRole("region", { name: "個人資料" });
    expect(await within(region).findByRole("alert")).toHaveTextContent(
      new RegExp(`^${UNAVAILABLE}$`),
    );
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});

describe("locked (編輯個人資料與密碼被關掉)", () => {
  const PENDING_PROFILE: ProfileData = {
    ...SPEC_PROFILE,
    name: "陳小明",
    pendingEmailChange: { email: "new@example.com", resendAvailableInSeconds: 0 },
  };

  it("[01-04-S182] shows name, contact and the masked Email as text only", () => {
    renderSection({ ...PENDING_PROFILE, contactInfo: "" }, true);

    const region = screen.getByRole("region", { name: "個人資料" });
    expect(within(region).getByRole("definition", { name: "姓名" })).toHaveTextContent("陳小明");
    expect(within(region).getByRole("definition", { name: "聯絡方式" })).toHaveTextContent("—");
    expect(
      within(region).getByRole("definition", { name: "電子郵件（已遮蔽）" }),
    ).toHaveTextContent("ms.***@gmail.com");
    expect(within(region).queryByRole("textbox")).not.toBeInTheDocument();
    expect(region.querySelector("input, textarea, [disabled]")).toBeNull();
  });

  it("draws no Save, no change button and no avatar picker", () => {
    renderSection(PENDING_PROFILE, true);

    const region = screen.getByRole("region", { name: "個人資料" });
    expect(within(region).queryByRole("button")).not.toBeInTheDocument();
    expect(region.querySelector('input[type="file"]')).toBeNull();
    expect(within(region).queryByText("儲存")).not.toBeInTheDocument();
  });

  it("[01-04-S200] [01-04-S203] drops the section description, the pending notice and the resend", () => {
    renderSection(PENDING_PROFILE, true);

    const region = screen.getByRole("region", { name: "個人資料" });
    expect(within(region).queryByText("修改你的姓名與聯絡方式")).not.toBeInTheDocument();
    expect(within(region).queryByText(/已寄送驗證信至/)).not.toBeInTheDocument();
    expect(within(region).queryByText("重新寄送驗證信")).not.toBeInTheDocument();
  });

  it("[01-04-S203] drops the no-mail-service line", () => {
    renderSection({ ...SPEC_PROFILE, emailChangeAvailable: false }, true);

    expect(screen.queryByTestId("email-no-mail-hint")).not.toBeInTheDocument();
    expect(screen.queryByText(/還沒有設定寄信服務/)).not.toBeInTheDocument();
  });

  it("keeps the avatar picture out of the tab order", () => {
    renderSection(PENDING_PROFILE, true);

    expect(screen.getByTestId("avatar-preview")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "上傳大頭照" })).not.toBeInTheDocument();
  });
});
