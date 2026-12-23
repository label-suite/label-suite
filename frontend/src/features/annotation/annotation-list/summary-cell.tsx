import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

/** Cuts the text after three lines (spec 04-01 §文本摘要的截斷與展開 第 39 條). */
const CLAMP = "line-clamp-3";

/** Whether the text takes more than three lines at the width it has now, open or not. */
function overflows(text: HTMLElement): boolean {
  const open = !text.classList.contains(CLAMP);
  // An open text is cut only for the measurement: nothing is painted in between.
  if (open) text.classList.add(CLAMP);
  // Both heights are rounded, so one pixel is not another line.
  const result = text.scrollHeight > text.clientHeight + 1;
  if (open) text.classList.remove(CLAMP);
  return result;
}

/** Props of {@link SummaryCell}. */
export interface SummaryCellProps {
  /** The row's id as shown; it tells the buttons apart for a screen reader. */
  id: string;
  /** The summary, drawn as plain text. */
  text: string;
  /** The class of the least width; 200px when left out. */
  minWidthClassName?: string;
}

/**
 * The text summary of a row (spec 04-01 §文本摘要的截斷與展開): three lines, and
 * 「展開全文」 only when the text really takes more. The whole text is always in
 * the page, so a screen reader needs no button. Whether it is open belongs to
 * the row: the list keys its rows by item, so it follows the item and is
 * forgotten once the item leaves the page. The row leaves a click on a button
 * alone, so this one does not open the workspace.
 */
export function SummaryCell({ id, text, minWidthClassName = "min-w-50" }: SummaryCellProps) {
  const { t } = useTranslation("annotationList");
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);

  useLayoutEffect(() => {
    const element = content.current;
    if (element === null) return;
    const measure = () => {
      setLong(overflows(element));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [text]);

  const toggle = () => {
    flushSync(() => {
      setExpanded(!expanded);
    });
    // A long text that closes can leave its row above the window.
    if (expanded) root.current?.scrollIntoView({ block: "nearest" });
  };

  return (
    <div ref={root} className={cn("max-w-130 whitespace-normal", minWidthClassName)}>
      <p
        ref={content}
        data-testid="summary-text"
        className={cn("[overflow-wrap:anywhere]", expanded ? null : CLAMP)}
      >
        {text}
      </p>
      {long ? (
        <button
          type="button"
          data-testid="list-text-toggle"
          aria-expanded={expanded}
          aria-label={t(expanded ? "table.collapseName" : "table.expandName", { id })}
          className="mt-1 block min-h-6 cursor-pointer rounded-(--radius-sm) text-(length:--text-label) font-semibold text-primary outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onClick={toggle}
        >
          {t(expanded ? "table.collapse" : "table.expand")}
        </button>
      ) : null}
    </div>
  );
}
