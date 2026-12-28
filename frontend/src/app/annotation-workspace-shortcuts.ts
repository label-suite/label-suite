/** The keys of the annotation workspace in the shortcut overview. */
export const ANNOTATION_WORKSPACE_SHORTCUT_GROUP = {
  id: "annotationWorkspace",
  titleKey: "annotationWorkspace:shortcuts.group",
  shortcuts: [
    { keys: ["Alt", "←"], labelKey: "annotationWorkspace:shortcuts.previous" },
    { keys: ["Alt", "→"], labelKey: "annotationWorkspace:shortcuts.next" },
    { keys: ["Ctrl/Cmd", "S"], labelKey: "annotationWorkspace:shortcuts.save" },
    { keys: ["Ctrl/Cmd", "Enter"], labelKey: "annotationWorkspace:shortcuts.submit" },
  ],
};
