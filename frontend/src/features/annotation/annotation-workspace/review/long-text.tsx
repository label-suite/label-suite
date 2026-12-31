import { useEffect, useMemo, useState } from "react";

import { piecesOf } from "./long-text-pieces";

/** Props of {@link LongText}. */
export interface LongTextProps {
  /** The text; its line breaks count where it stands. */
  text: string;
}

/** How many blocks are laid out in one frame. */
const AT_ONCE = 2;

/** How many blocks of a text are laid out by now: a few more with each frame. */
function useLaidOut(text: string, blocks: number): number {
  const [laidOut, setLaidOut] = useState({ text, count: 0 });
  const count = laidOut.text === text ? laidOut.count : 0;
  useEffect(() => {
    if (count >= blocks) return;
    const frame = requestAnimationFrame(() => {
      setLaidOut({ text, count: count + AT_ONCE });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [text, count, blocks]);
  return count;
}

/**
 * A text that may be megabytes long. All of it is in the page at once, so it can
 * be searched and selected; but in blocks, whose layout is spread over many frames
 * so that the page is never held up. Until then a block is laid out when it comes
 * near the view. None may wait for ever: what is not laid out is not in the name
 * of the button it stands in, and would not be read aloud.
 *
 * A block ends with the line break of the text that it was cut after, which is
 * drawn and copied once. The first piece is none, to begin on the line it stands
 * on, and neither is the last: WebKit copies one more break at the end of a block.
 * A usual text is nothing but itself.
 */
export function LongText({ text }: LongTextProps) {
  const pieces = useMemo(() => piecesOf(text), [text]);
  const blocks = pieces.slice(1, -1);
  const laidOut = useLaidOut(text, blocks.length);
  return (
    <>
      {pieces[0]}
      {blocks.map((piece, index) => (
        <span
          key={index}
          className={
            index < laidOut
              ? "block"
              : "block [contain-intrinsic-block-size:auto_200lh] [content-visibility:auto]"
          }
        >
          {piece}
        </span>
      ))}
      {pieces.length > 1 ? pieces.at(-1) : null}
    </>
  );
}
