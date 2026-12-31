/** The keys of the annotation workspace in the shortcut overview, by the role in the address. */
import { DECISION_WORDS, hasOpenRuling } from "@/features/annotation";
import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { readWorkspaceRole } from "@/lib/annotation-address";

const MOVES = [
  { keys: ["Alt", "←"], labelKey: "annotationWorkspace:shortcuts.previous" },
  { keys: ["Alt", "→"], labelKey: "annotationWorkspace:shortcuts.next" },
];

/** What an annotator can press. */
const ANNOTATOR_GROUPS = [
  {
    id: "annotationWorkspace",
    titleKey: "annotationWorkspace:shortcuts.group",
    shortcuts: [
      ...MOVES,
      { keys: ["Ctrl/Cmd", "S"], labelKey: "annotationWorkspace:shortcuts.save" },
      { keys: ["Ctrl/Cmd", "Enter"], labelKey: "annotationWorkspace:shortcuts.submit" },
    ],
  },
];

/** What a reviewer can press: he saves nothing himself, and decides on all output types at once. */
const REVIEWER_GROUPS = [
  {
    id: "annotationWorkspace",
    titleKey: "annotationWorkspace:shortcuts.group",
    shortcuts: [
      ...MOVES,
      { keys: ["Ctrl/Cmd", "Enter"], labelKey: "annotationWorkspace:review.submit.button" },
    ],
  },
  {
    id: "annotationReview",
    titleKey: "annotationWorkspace:review.shortcuts",
    shortcuts: [
      { keys: ["A"], labelKey: `common:${DECISION_WORDS.accept}` },
      { keys: ["B"], labelKey: `common:${DECISION_WORDS.bypass}` },
    ],
  },
];

/**
 * What a reviewer can press on a unit he rules on: the same key sends the
 * ruling, and there is no decision to make for all output types at once.
 */
const ARBITER_GROUPS = [
  {
    id: "annotationWorkspace",
    titleKey: "annotationWorkspace:shortcuts.group",
    shortcuts: [
      ...MOVES,
      { keys: ["Ctrl/Cmd", "Enter"], labelKey: "annotationWorkspace:review.arbitration.submit" },
    ],
  },
];

/** What a project leader can press: he only moves, for what he decides cannot be taken back. */
const LEADER_GROUPS = [
  {
    id: "annotationWorkspace",
    titleKey: "annotationWorkspace:shortcuts.group",
    shortcuts: [
      { keys: ["Alt", "←"], labelKey: "annotationWorkspace:exception.previous" },
      { keys: ["Alt", "→"], labelKey: "annotationWorkspace:exception.next" },
    ],
  },
];

/** The groups of the workspace for the role its address names, and for what is open in it now. */
export function annotationWorkspaceShortcutGroups(search: URLSearchParams) {
  const role = readWorkspaceRole(search);
  if (role === "project_leader") return LEADER_GROUPS;
  if (role === "annotator") return ANNOTATOR_GROUPS;
  const canRule = hasOpenRuling(getWorkspaceTabsSnapshot().state.activeId ?? "");
  return canRule ? ARBITER_GROUPS : REVIEWER_GROUPS;
}
