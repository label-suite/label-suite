import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

/** Props of {@link UploadWaitNote}. */
export interface UploadWaitNoteProps {
  /** Files are being sent. */
  waiting: boolean;
  /** What to say when no result came (ui-design N18, N36), as a sentence; none by default. */
  warning?: string | null;
}

/**
 * What to expect while the files are sent (ui-design N17, W10). The status is
 * always there, so each sentence is read out once; it never covers the
 * button. At the right on a desktop, at the left on a phone.
 */
export function UploadWaitNote({ waiting, warning = null }: UploadWaitNoteProps) {
  const { t } = useTranslation("taskNew");
  return (
    <p
      role="status"
      className={cn(
        "text-left text-(length:--text-label) md:text-right",
        waiting || warning === null ? "text-muted-foreground" : "text-warning",
      )}
    >
      {waiting ? t("classification.uploading") : warning}
    </p>
  );
}
