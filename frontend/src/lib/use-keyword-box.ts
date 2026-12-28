/**
 * A list's search box over the keyword in the URL (list-page-stays-mounted
 * system-design §搜尋框). The typed text is held here and applied after a
 * pause. The page stays on screen while its own write travels to the URL and
 * back, so the box remembers what it wrote: that keyword coming back is no
 * reason to touch the text, which may have grown since. Any other change of
 * the keyword (going back, another link) replaces the text.
 *
 * While an input method has a word open, whatever it is made of, nothing from
 * outside changes the text: that would end the word and lose letters. Once the
 * word closes, what stands in the box counts. Apart from that, the letters may
 * not be the word yet ({@link isWordAsTyped}): then they are not applied, any
 * other write carries the last text that could be, and the pause starts when
 * the word is chosen.
 */
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";

/** How long typed text waits after the last keystroke before it is applied. */
export const SEARCH_DELAY_MS = 300;

const AS_TYPED = /^[\p{Script=Latin}\p{M}\p{Nd}\p{P}\p{S}\s\uAC00-\uD7A3]*$/u;

/**
 * Whether a word an input method has open is already what it says: only Latin
 * letters, digits and marks, or whole Korean syllables. A phone's keyboard
 * keeps an ordinary English word open until the next space, so waiting for its
 * end would never search it. Bopomofo, kana, single Korean letters and Han
 * characters are still on their way to another word (clarification Q15).
 *
 * @param word The open word alone, as the composition event gives it.
 */
export function isWordAsTyped(word: string): boolean {
  return AS_TYPED.test(word);
}

/** Options of {@link useKeywordBox}. */
export interface KeywordBoxOptions {
  /** The keyword in the URL now. */
  applied: string;
  /** Writes the keyword, from the first page; called once the text has paused. */
  apply: (keyword: string) => void;
  /** The most characters the box takes; any number when left out. */
  maxLength?: number;
}

/** The events of an input method, for the box's `<input>`. */
export interface KeywordComposition {
  /** A word is being chosen from here on; which one, the next update says. */
  onCompositionStart: () => void;
  /** The open word is now `data`; the input still holds the text from before. */
  onCompositionUpdate: (event: { data: string }) => void;
  /** The word is chosen, or given up; the input holds the result. */
  onCompositionEnd: (event: { currentTarget: { value: string } }) => void;
}

/** The box's text and the keyword it stands for. */
export interface KeywordBox {
  /** The text as typed. */
  text: string;
  /** Takes what the box shows, cut to the limit. */
  setText: (text: string) => void;
  /** Spread on the box's `<input>`, so a word is not applied before it is one. */
  composition: KeywordComposition;
  /**
   * The text trimmed and cut to the limit, without a word still to be chosen;
   * the page writes it with every change of the URL.
   */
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
  // An input method has a word open.
  const [composing, setComposing] = useState(false);
  // The text to write while the search waits for that word; null when it does not.
  const [settled, setSettled] = useState<string | null>(null);
  const typed = (settled ?? text).trim();
  // What the URL has already is not cut: the page may count its length otherwise.
  const keyword = typed === applied ? applied : typed.slice(0, maxLength).trim();

  // Adjusted while rendering (React's "adjust state on a prop change"), so no
  // frame shows the new keyword's rows with the old text.
  if (applied !== seen) {
    setSeen(applied);
    setWritten(null);
    if (applied !== written && applied !== keyword) {
      if (composing) setSettled(applied);
      else setText(applied);
    }
  }

  const noteWrite = useCallback(
    (next: string = keyword) => {
      // A write of the keyword the URL has changes nothing there, so it would
      // leave a mark that a later change from outside could match.
      setWritten(next === applied ? null : next);
      // Clearing the filters drops the text from before the open word as well.
      setSettled((current) => (current === null ? null : next));
    },
    [keyword, applied],
  );

  const applyPaused = useEffectEvent(() => {
    noteWrite();
    apply(keyword);
  });
  useEffect(() => {
    if (settled !== null || keyword === applied) return;
    const timer = window.setTimeout(() => {
      applyPaused();
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [settled, keyword, applied]);

  const composition = useMemo<KeywordComposition>(
    () => ({
      onCompositionStart: () => {
        setComposing(true);
        setSettled(text);
      },
      onCompositionUpdate: ({ data }) => {
        setSettled((current) => (isWordAsTyped(data) ? null : (current ?? text)));
      },
      // The last change event may come before this or after it: both bring the same text.
      onCompositionEnd: ({ currentTarget: { value } }) => {
        setComposing(false);
        setSettled(null);
        setText(value.slice(0, maxLength));
      },
    }),
    [text, maxLength],
  );

  return {
    text,
    setText: useCallback(
      (next: string) => {
        // Cutting an open word would end the input method's choice.
        setText(composing ? next : next.slice(0, maxLength));
      },
      [composing, maxLength],
    ),
    composition,
    keyword,
    noteWrite,
  };
}
