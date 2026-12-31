/** The keys the overview lists on the workspace, by role (spec 07-01 §快捷鍵總覽). */
import { describe, expect, it } from "vitest";

import { annotationWorkspaceShortcutGroups } from "./annotation-workspace-shortcuts";

const rowsOf = (role: string) =>
  annotationWorkspaceShortcutGroups(new URLSearchParams({ task_id: "t", role })).map(
    ({ id, shortcuts }) => [id, shortcuts.map(({ keys, labelKey }) => [keys.join("+"), labelKey])],
  );

describe("annotationWorkspaceShortcutGroups", () => {
  it("a reviewer submits with the same key as an annotator, under the words of his own button", () => {
    expect(rowsOf("reviewer")[0]).toEqual([
      "annotationWorkspace",
      [
        ["Alt+←", "annotationWorkspace:shortcuts.previous"],
        ["Alt+→", "annotationWorkspace:shortcuts.next"],
        ["Ctrl/Cmd+Enter", "annotationWorkspace:review.submit.button"],
      ],
    ]);
  });

  it("only an annotator has a key that saves: a reviewer's decisions are saved by themselves", () => {
    expect(JSON.stringify(rowsOf("reviewer"))).not.toContain("shortcuts.save");
    expect(rowsOf("annotator")).toEqual([
      [
        "annotationWorkspace",
        [
          ["Alt+←", "annotationWorkspace:shortcuts.previous"],
          ["Alt+→", "annotationWorkspace:shortcuts.next"],
          ["Ctrl/Cmd+S", "annotationWorkspace:shortcuts.save"],
          ["Ctrl/Cmd+Enter", "annotationWorkspace:shortcuts.submit"],
        ],
      ],
    ]);
  });

  it("a project leader only moves: what he decides cannot be taken back, so no key sends it", () => {
    expect(rowsOf("project_leader")).toEqual([
      [
        "annotationWorkspace",
        [
          ["Alt+←", "annotationWorkspace:exception.previous"],
          ["Alt+→", "annotationWorkspace:exception.next"],
        ],
      ],
    ]);
  });
});
