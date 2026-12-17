import { ExternalLink } from "lucide-react";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import type { TaskGuidelineAttachmentData } from "@/api/generated/label-suite.schemas";

import type { GuidelineGroupKey } from "../../../task-new/guidelines/task-new-guidelines-store";
import { attachmentHref } from "./guideline-form";

/** Props of {@link AttachmentLinks}. */
export interface AttachmentLinksProps {
  /** The task the attachments belong to. */
  taskId: string;
  /** The current guideline version. */
  versionNo: number;
  /** The group the attachments belong to. */
  group: GuidelineGroupKey;
  /** The group's attachments, in upload order. */
  attachments: readonly TaskGuidelineAttachmentData[];
}

/**
 * A group's attachment list in the guideline view (ui-design §元件樹
 * AttachmentLinks): the file names separated by commas, each a link that
 * opens in a new tab and says so to a screen reader; 「無附件」 when empty.
 */
export function AttachmentLinks({ taskId, versionNo, group, attachments }: AttachmentLinksProps) {
  const { t } = useTranslation("taskDetail");
  if (attachments.length === 0) return <>{t("settings.guideline.noAttachments")}</>;
  return (
    <>
      {attachments.map((attachment, at) => (
        <Fragment key={attachment.index}>
          {at > 0 ? t("settings.guideline.attachmentSeparator") : null}
          <a
            href={attachmentHref(taskId, versionNo, group, attachment.index)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-(--space-xs) text-primary hover:underline"
          >
            {attachment.fileName}
            <ExternalLink aria-hidden="true" className="size-3.5" />
            <span className="sr-only">{t("settings.guideline.newTab")}</span>
          </a>
        </Fragment>
      ))}
    </>
  );
}
