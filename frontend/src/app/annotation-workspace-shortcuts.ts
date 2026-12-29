/** The keys of the annotation workspace in the shortcut overview, by the role in the address. */
import { DECISION_WORDS, hasOpenRuling } from "@/features/annotation";
import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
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
const reviewerGroups = (canRule: boolean) => [
  {
    id: "annotationWorkspace",
    titleKey: "annotationWorkspace:shortcuts.group",
    shortcuts: [
      ...MOVES,
      { keys: ["Ctrl/Cmd", "Enter"], labelKey: "annotationWorkspace:review.submit.button" },
      ...(canRule
        ? [
            {
              keys: ["Ctrl/Cmd", "Enter"],
              labelKey: "annotationWorkspace:review.arbitration.submit",
            },
          ]
        : []),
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

/** The groups of the workspace for the role its address names, and for what is open in it now. */
export function annotationWorkspaceShortcutGroups(search: URLSearchParams) {
  if (readListAddress(search).role !== "reviewer") return ANNOTATOR_GROUPS;
  return reviewerGroups(hasOpenRuling(getWorkspaceTabsSnapshot().state.activeId ?? ""));
}
