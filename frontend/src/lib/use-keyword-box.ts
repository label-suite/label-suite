/**
 * A list's search box over the keyword in the URL (list-page-stays-mounted
 * system-design §搜尋框). The typed text is held here and applied after a
 * pause. The page stays on screen while its own write travels to the URL and
 * back, so the box remembers what it wrote: that keyword coming back is no
 * reason to touch the text, which may have grown since. Any other change of
 * the keyword (going back, another link) replaces the text.
 */
import { useCallback, useEffect, useEffectEvent, useState } from "react";

/** How long typed text waits after the last keystroke before it is applied. */
export const SEARCH_DELAY_MS = 300;

/** Options of {@link useKeywordBox}. */
export interface KeywordBoxOptions {
  /** The keyword in the URL now. */
  applied: string;
  /** Writes the keyword, from the first page; called once the text has paused. */
  apply: (keyword: string) => void;
  /** The most characters the box takes; any number when left out. */
  maxLength?: number;
}

/** The box's text and the keyword it stands for. */
export interface KeywordBox {
  /** The text as typed. */
  text: string;
  /** Takes what the box shows, cut to the limit. */
  setText: (text: string) => void;
  /** The text trimmed and cut to the limit; the page writes it with every change of the URL. */
  keyword: string;
  /**
   * Called before the page itself writes the URL with a keyword: the box's
   * own unless given, an empty one when it clears the filters.
   */
  noteWrite: (keyword?: string) => void;
}

/** Holds the search box's text and applies it after {@link SEARCH_DELAY_MS} without typing. */
export function useKeywordBox({ applied, apply, maxLength }: KeywordBoxOptions): KeywordBox {
  const [text, setText] = useState(applied);
  const [seen, setSeen] = useState(applied);
  // The keyword of our own write that the URL does not show yet.
  const [written, setWritten] = useState<string | null>(null);
  const keyword = text.trim().slice(0, maxLength).trim();

  // Adjusted while rendering (React's "adjust state on a prop change"), so no
  // frame shows the new keyword's rows with the old text.
  if (applied !== seen) {
    setSeen(applied);
    setWritten(null);
    if (applied !== written && applied !== keyword) setText(applied);
  }

  const noteWrite = useCallback(
    (next: string = keyword) => {
      // A write of the keyword the URL has changes nothing there, so it would
      // leave a mark that a later change from outside could match.
      setWritten(next === applied ? null : next);
    },
    [keyword, applied],
  );

  const applyPaused = useEffectEvent(() => {
    noteWrite();
    apply(keyword);
  });
  useEffect(() => {
    if (keyword === applied) return;
    const timer = window.setTimeout(() => {
      applyPaused();
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [keyword, applied]);

  return {
    text,
    setText: useCallback(
      (next: string) => {
        setText(next.slice(0, maxLength));
      },
      [maxLength],
    ),
    keyword,
    noteWrite,
  };
}
