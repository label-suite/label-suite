import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Props of {@link QuestionFrame}. */
export interface QuestionFrameProps {
  /** The question. */
  children: ReactNode;
}

/**
 * A frame the question scrolls in, because the items are below it (spec 03-03
 * §負責人裁定 第 14 條): its title and five and a half lines, on a phone nine and
 * a half, so the half line shows that there is more. It is a stop for the
 * keyboard only while there is something to scroll.
 */
export function QuestionFrame({ children }: QuestionFrameProps) {
  const { t } = useTranslation("annotationWorkspace");
  const frame = useRef<HTMLDivElement>(null);
  const [isLong, setIsLong] = useState(false);
  useLayoutEffect(() => {
    const element = frame.current;
    if (element === null) return;
    const measure = () => {
      setIsLong(element.scrollHeight > element.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [children]);
  const stop = isLong
    ? { role: "region", tabIndex: 0, "aria-label": t("leader.rulings.question") }
    : {};
  return (
    <div
      ref={frame}
      data-testid="leader-ruling-question"
      {...stop}
      className="max-h-[calc(var(--question-lines)*var(--text-caption)*var(--leading-body)+2rem)] min-w-0 overflow-y-auto rounded-(--radius-sm) outline-none [--question-lines:9.5] focus-visible:ring-[3px] focus-visible:ring-ring/50 md:[--question-lines:5.5]"
    >
      {children}
    </div>
  );
}
