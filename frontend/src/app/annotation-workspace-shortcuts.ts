/** The keys of the annotation workspace in the shortcut overview, by the role in the address. */
import { DECISION_WORDS } from "@/features/annotation";
import { readListAddress } from "@/lib/annotation-address";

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

/** The groups of the workspace for the role its address names. */
export function annotationWorkspaceShortcutGroups(search: URLSearchParams) {
  return readListAddress(search).role === "reviewer" ? REVIEWER_GROUPS : ANNOTATOR_GROUPS;
}
