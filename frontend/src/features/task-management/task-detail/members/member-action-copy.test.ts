/**
 * The confirmation's words (approved screen 7; spec task-members 「確認視窗的
 * 內文依角色、動作與試算結果」; clarification Q5): the four bodies × whether the
 * count is 0 × the two warnings, and removing a reviewer with nothing pending.
 */
import { describe, expect, it } from "vitest";

import type {
  TaskMemberDataTaskRole,
  TaskMembershipImpactData,
} from "@/api/generated/label-suite.schemas";
import { i18n } from "@/lib/i18n";

import {
  invitationRemovalCopy,
  memberActionCopy,
  type CopyLine,
  type MemberDialogAction,
} from "./member-action-copy";

const NONE: TaskMembershipImpactData = {
  openAnnotations: 0,
  pendingReviews: 0,
  annotatorShortfall: false,
  reviewerShortfall: false,
};

function text(line: CopyLine): string {
  return i18n.t(line.key, { ns: "taskDetail", ...line.values });
}

function copy(
  action: MemberDialogAction,
  role: TaskMemberDataTaskRole,
  impact: Partial<TaskMembershipImpactData> = {},
) {
  const result = memberActionCopy({
    action,
    role,
    name: "林小華",
    roleName: role === "annotator" ? "標記員" : "審核員",
    impact: { ...NONE, ...impact },
    minAnnotators: 3,
  });
  return {
    title: text(result.title),
    body: result.body.map(text).join(""),
    warnings: result.warnings.map(text),
    confirm: text(result.confirm),
  };
}

describe("memberActionCopy", () => {
  it.each([
    [
      "disable",
      "annotator",
      0,
      "停用林小華（標記員）？",
      "已送出的標記會保留並計入統計。重新啟用後不會自動取回。",
    ],
    [
      "disable",
      "annotator",
      4,
      "停用林小華（標記員）？",
      "已送出的標記會保留並計入統計。4 筆還沒送出的作業會改為未指派，草稿一併作廢。重新啟用後不會自動取回。",
    ],
    [
      "remove",
      "annotator",
      0,
      "移除林小華（標記員）？",
      "已送出的標記會保留並計入統計。其他任務角色不受影響。",
    ],
    [
      "remove",
      "annotator",
      2,
      "移除林小華（標記員）？",
      "已送出的標記會保留並計入統計。2 筆還沒送出的作業會改為未指派，草稿一併作廢。其他任務角色不受影響。",
    ],
    [
      "disable",
      "reviewer",
      0,
      "停用林小華（審核員）？",
      "已完成的審核會保留。停用期間會移出審核設定的名單，重新啟用時恢復。",
    ],
    [
      "disable",
      "reviewer",
      3,
      "停用林小華（審核員）？",
      "已完成的審核會保留。3 筆待審會退回，由系統重新分派。停用期間會移出審核設定的名單，重新啟用時恢復。",
    ],
    [
      "remove",
      "reviewer",
      0,
      "移除林小華（審核員）？",
      "已完成的審核會保留。他會移出審核設定的名單。其他任務角色不受影響。",
    ],
    [
      "remove",
      "reviewer",
      5,
      "移除林小華（審核員）？",
      "已完成的審核會保留。5 筆待審會退回，由系統重新分派，並移出審核設定的名單。其他任務角色不受影響。",
    ],
  ] as const)("%s %s with %d open: the title and body", (action, role, count, title, body) => {
    const result = copy(action, role, { openAnnotations: count, pendingReviews: count });
    expect(result.title).toBe(title);
    expect(result.body).toBe(body);
    expect(result.warnings).toEqual([]);
    expect(result.confirm).toBe(action === "disable" ? "停用" : "移除");
  });

  it.each([
    [
      "disable",
      "annotator",
      { annotatorShortfall: true },
      "停用後啟用中的標記員少於 3 位，之後發布會被擋下。",
    ],
    [
      "remove",
      "annotator",
      { annotatorShortfall: true },
      "移除後啟用中的標記員少於 3 位，之後發布會被擋下。",
    ],
    [
      "disable",
      "reviewer",
      { reviewerShortfall: true },
      "停用後沒有人能收新的審核工作，之後發布會被擋下。",
    ],
    [
      "remove",
      "reviewer",
      { reviewerShortfall: true },
      "移除後沒有人能收新的審核工作，之後發布會被擋下。",
    ],
  ] as const)("%s %s adds the warning %j", (action, role, impact, warning) => {
    expect(copy(action, role, impact).warnings).toEqual([warning]);
  });

  it("removing a reviewer with nothing pending never says 筆待審會退回", () => {
    expect(copy("remove", "reviewer").body).not.toMatch(/筆待審會退回/);
  });

  it("gives a co-leader only the roles note on remove and nothing else", () => {
    expect(copy("remove", "project_leader").body).toBe("其他任務角色不受影響。");
    expect(copy("disable", "project_leader").body).toBe("");
  });

  it("words the English removal warning as a removal, not a disable", () => {
    const en = i18n.getFixedT("en", "taskDetail");
    const removal = en("members.dialog.annotatorShortfallRemove", { min: 3 });
    expect(removal).toMatch(/removal/);
    expect(removal).not.toBe(en("members.dialog.annotatorShortfallDisable", { min: 3 }));
  });
});

describe("invitationRemovalCopy", () => {
  it.each([
    ["zh-TW", "標記員", "標記員"],
    ["en", "Annotator", "annotator"],
  ] as const)(
    "asks with one sentence, nothing about work (%s)",
    (lng, roleName, roleInSentence) => {
      const result = invitationRemovalCopy({ email: "a@e.org", roleName, roleInSentence });
      const say = (copyLine: CopyLine) =>
        i18n.t(copyLine.key, { ns: "taskDetail", lng, ...copyLine.values });

      expect([say(result.title), ...result.body.map(say), say(result.confirm)]).toEqual(
        lng === "en"
          ? [
              "Remove a@e.org (Annotator)?",
              "Remove the annotator invitation sent to a@e.org? The link in the email will no longer let them join this task.",
              "Remove",
            ]
          : [
              "移除a@e.org（標記員）？",
              "要移除寄給 a@e.org 的標記員邀請嗎？移除之後，信裡的連結就不能再用來加入這個任務。",
              "移除",
            ],
      );
      expect(result.warnings).toEqual([]);
    },
  );
});
