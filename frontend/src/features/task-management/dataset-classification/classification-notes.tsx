import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";

/** What a batch action did, to be read out once. */
export interface ClassificationAnnouncement {
  /** Rises with every action, so the same sentence is read again. */
  id: number;
  /** The sentence. */
  text: string;
}

/** Props of {@link ClassificationNotes}. */
export interface ClassificationNotesProps {
  /** The record source changed and nothing has been classified since. */
  sourceChanged: boolean;
  /** The column the list title lost by being protected; null for none. */
  revertedTitle: string | null;
  /** What the last batch action did; null before the first. */
  announcement: ClassificationAnnouncement | null;
}

/**
 * The notes under the introduction (ui-design §第二步與任務詳情共用 第 8、9 條),
 * one line each, in one polite live region that also reads out a batch
 * action's result; the focus never moves here.
 */
export function ClassificationNotes({
  sourceChanged,
  revertedTitle,
  announcement,
}: ClassificationNotesProps) {
  const { t } = useTranslation("taskNew");
  return (
    <div aria-live="polite" className="relative">
      {sourceChanged || revertedTitle !== null ? (
        <Alert variant="warning" role="note" className="mt-(--space-md)">
          <AlertDescription className="[overflow-wrap:anywhere]">
            {sourceChanged ? <span>{t("classification.notes.sourceChanged")}</span> : null}
            {revertedTitle === null ? null : (
              <span>{t("classification.notes.titleReverted", { column: revertedTitle })}</span>
            )}
          </AlertDescription>
        </Alert>
      ) : null}
      <span data-testid="classification-announcement" className="sr-only">
        {announcement === null ? null : <span key={announcement.id}>{announcement.text}</span>}
      </span>
    </div>
  );
}
