import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/ui/skeleton";

import { PlainOnError } from "./plain-on-error";

/** Above this size the page would stand still while it formats, so the file stays text. */
const LARGEST_FORMATTED = 1_048_576;

/**
 * The parser is large and few pages need it, so it is loaded with the first
 * file. React keeps a part that did not arrive as failed for good, so a failure
 * puts a new one in its place, which the next file that is opened asks for.
 */
function loadFormatter() {
  return lazy(async () => {
    try {
      const { FormattedMarkdown } = await import("./formatted-markdown");
      return { default: FormattedMarkdown };
    } catch (error: unknown) {
      formatter = loadFormatter();
      throw error;
    }
  });
}

let formatter = loadFormatter();

/** Props of {@link MarkdownDocument}. */
export interface MarkdownDocumentProps {
  /** The Markdown as it was written. */
  text: string;
  /** The size of the file in bytes. */
  size: number;
  /** The level of the file's highest heading on the page: right below the heading above it. */
  topLevel: 3 | 4;
  /** The file can be read on the screen now: formatted, or as text. */
  onShown?: () => void;
}

/** Tells once that what it stands beside is on the screen; it waits with it for the formatter. */
function Shown({ tell }: { tell: (() => void) | undefined }): null {
  const latest = useRef(tell);
  latest.current = tell;
  useEffect(() => {
    latest.current?.();
  }, []);
  return null;
}

/**
 * One Markdown file of a task's guidelines (spec 04-02 §說明檔案的三種預覽 第 5–11 條).
 * One that is very large, or cannot be formatted, is shown whole as it was
 * written: it was read, so nobody has to wait for its looks.
 */
export function MarkdownDocument(props: MarkdownDocumentProps): ReactNode {
  const { text, size, topLevel, onShown } = props;
  const { t } = useTranslation("annotationWorkspace");
  // The same one as long as this file is shown.
  const [FormattedMarkdown] = useState(() => formatter);
  const shown = <Shown tell={onShown} />;
  if (text.trim() === "") {
    return (
      <>
        <p>{t("question.empty")}</p>
        {shown}
      </>
    );
  }
  const plain = (
    <>
      <div className="[overflow-wrap:anywhere] whitespace-pre-wrap">{text}</div>
      {shown}
    </>
  );
  if (size > LARGEST_FORMATTED) return plain;
  return (
    // The key: another file in the same place is tried again.
    <PlainOnError key={text} plain={plain}>
      <Suspense fallback={<Skeleton className="h-24 w-full" />}>
        <FormattedMarkdown text={text} topLevel={topLevel} />
        {shown}
      </Suspense>
    </PlainOnError>
  );
}
