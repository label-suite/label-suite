/**
 * How the annotation workspace asks for a notice (annotation-submission
 * ui-design D7): the one place that says where its notices are, at the top, so
 * none of them covers the buttons that save. The shell owns the notice, and a
 * feature may not import it (frontend-agent-rules F1), so the page hands the
 * shell's showToast in.
 */
import type { ToastNotice } from "@/components/ui/toast";

/** What a notice of the workspace says; where it is, is not its caller's to decide. */
export type WorkspaceNotice = Omit<ToastNotice, "placement">;

/** Shows one notice, in the place of the one on show. */
export type NotifyWorkspace = (notice: WorkspaceNotice) => void;

/** Shows one notice as {@link NotifyWorkspace} does, and gives back what closes that one. */
export type NotifyClosable = (notice: WorkspaceNotice) => () => void;

/** The workspace's way to show a notice, from the shell's; it gives back what the shell does. */
export function workspaceNotify<Shown>(
  show: (notice: ToastNotice) => Shown,
): (notice: WorkspaceNotice) => Shown {
  return (notice) => show({ ...notice, placement: "top-center" });
}
