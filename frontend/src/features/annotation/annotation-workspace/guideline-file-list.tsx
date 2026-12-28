import { useContext } from "react";
import { File, FileText, Image, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { GuidelineFileData } from "@/api/generated/label-suite.schemas";
import { cn } from "@/lib/utils";

import {
  OpenGuidelineFile,
  kindOf,
  type GuidelineFileKind,
  type GuidelineGroup,
} from "./guideline-files-context";

/** Props of {@link GuidelineFileList}. */
export interface GuidelineFileListProps {
  /** The files of the instructions, in the order they were uploaded. */
  files: readonly GuidelineFileData[];
  /** Whom they are for; absent where there is one group only. */
  group?: GuidelineGroup;
}

/** The colours only tell the kinds apart: a PDF's red is no error. */
const LOOKS: Readonly<Record<GuidelineFileKind, { icon: LucideIcon; look: string }>> = {
  image: { icon: Image, look: "bg-accent text-icon-accent" },
  pdf: { icon: File, look: "bg-error-bg text-error" },
  markdown: { icon: FileText, look: "bg-file-markdown-bg text-file-markdown" },
  other: { icon: File, look: "bg-muted text-muted-foreground" },
};

/**
 * The files below the instructions (spec 04-02 §右欄 第 8、9 條). A whole row is
 * one button that opens the file on this page. Without files there is nothing,
 * and nothing says so.
 */
export function GuidelineFileList({ files, group }: GuidelineFileListProps) {
  const { t } = useTranslation("annotationWorkspace");
  const open = useContext(OpenGuidelineFile);
  if (files.length === 0) return null;
  return (
    <ul
      tabIndex={-1}
      data-testid="ws-guideline-files"
      className="mt-(--space-md) flex flex-col gap-(--space-sm) outline-none"
    >
      {files.map((file) => {
        const kind = kindOf(file);
        const { icon: Icon, look } = LOOKS[kind];
        return (
          // Another file in the same place is another row.
          <li key={`${String(file.index)}/${file.fileName}`}>
            <button
              type="button"
              data-testid="ws-guideline-file-item"
              data-kind={kind}
              onClick={(event) => {
                open(group === undefined ? file : { ...file, group }, event.currentTarget);
              }}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-(--radius-md) border border-border bg-card px-3 py-2.5 text-left text-(length:--text-meta) text-foreground outline-none hover:border-ring hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span
                data-testid="ws-guideline-file-icon"
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-(--radius-sm)",
                  look,
                )}
              >
                <Icon aria-hidden="true" className="size-3.5" />
              </span>
              <span
                data-testid="ws-guideline-file-name"
                title={file.fileName}
                className="min-w-0 flex-1 truncate font-medium"
              >
                {file.fileName}
              </span>{" "}
              <span
                data-testid="ws-guideline-file-action"
                className="shrink-0 text-(length:--text-label) text-muted-foreground"
              >
                {t("guide.preview")}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
