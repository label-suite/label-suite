/**
 * The review settings' editor (spec task-settings 「審核設定的編輯」「審核設定的
 * 編輯在畫面上擋下並說明空狀態與失效的人選」; ui-design §元件樹 ReviewSettingsEditor).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaskReviewRosterEligibleData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { ReviewSettingsEditor } from "./review-settings-editor";
import type { ReviewListError, ReviewValues } from "./roster-rules";

afterEach(() => changeInterfaceLanguage("zh-TW"));

function person(membershipId: string, name: string | null): TaskReviewRosterEligibleData {
  return {
    membershipId,
    name,
    deletedCode: name === null ? "U9" : null,
    selected: false,
    arbiter: false,
  };
}

const ELIGIBLE = [person("r1", "R1"), person("r2", "R2"), person("r3", "R3")];

function Editor({
  eligible = ELIGIBLE,
  start = { reviewers: ["r1", "r2"], arbiters: ["r1"] },
  listError = null,
  onOpenMembers,
}: {
  eligible?: TaskReviewRosterEligibleData[];
  start?: ReviewValues;
  listError?: ReviewListError | null;
  onOpenMembers?: () => void;
}) {
  const [draft, setDraft] = useState(start);
  const [dropped, setDropped] = useState<string | null>(null);
  return (
    <ReviewSettingsEditor
      eligible={eligible}
      draft={draft}
      listError={listError}
      dropped={dropped}
      saving={false}
      onOpenMembers={onOpenMembers}
      onChange={(change) => {
        setDraft(change.draft);
        setDropped(change.dropped);
      }}
    />
  );
}

function group(name: string) {
  return screen.getByRole("group", { name });
}

describe("ReviewSettingsEditor", () => {
  it("offers only the ticked reviewers as arbiters", () => {
    render(<Editor />);

    expect(within(group("審核員")).getAllByRole("checkbox")).toHaveLength(3);
    const arbiters = within(group("仲裁者")).getAllByRole("checkbox");
    expect(arbiters.map((box) => box.closest("label")?.textContent)).toEqual(["R1", "R2"]);
    const arbiter = within(group("仲裁者")).getByRole("checkbox", { name: "R1" });
    expect(arbiter).toBeChecked();
    // Drawn for the theme: an unchosen box is not a bright square in the dark.
    expect(arbiter).toHaveClass("dark:scheme-dark");
  });

  it("unticks the arbiter with the reviewer and says so in a status line", async () => {
    const user = userEvent.setup();
    render(<Editor />);

    await user.click(within(group("審核員")).getByRole("checkbox", { name: "R1" }));

    expect(within(group("仲裁者")).queryByRole("checkbox", { name: "R1" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "R1已取消審核員，仲裁者也一併取消，儲存後生效。",
    );
  });

  it.each([
    [
      "zh-TW",
      "被指定者保留處理仲裁，不會收到新的審核工作；仲裁時不能裁自己標記過或審過的那一單位。可留空，留空時由專案負責人裁定爭議。",
    ],
    [
      "en",
      "Designated arbiters are reserved for arbitration and receive no new review work; an arbiter cannot rule on a unit they annotated or reviewed. Leave empty to have the project leader rule on disputes.",
    ],
  ] as const)("[03-03-S144] 編輯區講明仲裁者不接新審核 (%s)", async (language, note) => {
    await changeInterfaceLanguage(language);
    render(<Editor />);

    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it("keeps the arbiter note on screen and has no number field, radio or switch", () => {
    render(<Editor />);

    expect(
      screen.getByText(
        "被指定者保留處理仲裁，不會收到新的審核工作；仲裁時不能裁自己標記過或審過的那一單位。可留空，留空時由專案負責人裁定爭議。",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  it("asks for reviewers first when none is ticked", () => {
    render(<Editor start={{ reviewers: [], arbiters: [] }} />);

    expect(screen.getByText("先勾選審核員，才能從中指定仲裁者。")).toBeInTheDocument();
  });

  it.each([
    ["required", "請至少勾選一位審核員。"],
    ["noPlainReviewer", "請至少保留一位未被指定為仲裁者的審核員"],
    ["rosterChanged", "勾選的審核員有人已被停用或移除，清單已更新，請再確認一次。"],
  ] as const)("words %s under the reviewer list and ties it to the fieldset", (error, text) => {
    render(<Editor listError={error} />);

    expect(screen.getByTestId("review-settings-error")).toHaveTextContent(text);
    expect(group("審核員")).toHaveAttribute("aria-describedby", "review-settings-error");
  });

  it("shows the empty sentence and 前往成員管理 without any active reviewer", async () => {
    const user = userEvent.setup();
    const onOpenMembers = vi.fn();
    render(
      <Editor
        eligible={[]}
        start={{ reviewers: [], arbiters: [] }}
        onOpenMembers={onOpenMembers}
      />,
    );

    expect(
      screen.getByText("這個任務還沒有啟用中的審核員。先到「成員管理」加入審核員，再回來勾選。"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "前往成員管理" }));
    expect(onOpenMembers).toHaveBeenCalledTimes(1);
  });

  it("has no 前往成員管理 for someone who cannot open member management", () => {
    render(<Editor eligible={[]} start={{ reviewers: [], arbiters: [] }} />);

    expect(screen.queryByRole("button", { name: "前往成員管理" })).not.toBeInTheDocument();
  });

  it("names a deleted reviewer by code, never blank", () => {
    render(<Editor eligible={[person("r9", null)]} start={{ reviewers: [], arbiters: [] }} />);

    expect(screen.getByRole("checkbox", { name: "已刪除的使用者 #U9" })).toBeInTheDocument();
  });
});
