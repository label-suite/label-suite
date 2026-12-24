import { useState, type ChangeEvent, type CompositionEvent } from "react";

/**
 * `next` with what was put into `before` cut so that the whole has at most
 * `max` characters: the text around it stays, as with a native `maxlength`,
 * but counted in characters.
 */
export function fitted(before: string, next: string, max: number): string {
  const old = Array.from(before);
  const now = Array.from(next);
  if (now.length <= max) return next;
  let head = 0;
  while (head < old.length && old[head] === now[head]) head += 1;
  let tail = 0;
  while (tail < old.length - head && old[old.length - 1 - tail] === now[now.length - 1 - tail])
    tail += 1;
  const room = Math.max(0, max - head - tail);
  const put = now.slice(head, now.length - tail).slice(0, room);
  return [...now.slice(0, head), ...put, ...now.slice(now.length - tail)].slice(0, max).join("");
}

/**
 * The handlers of a text box with a limit that never loses what was there. An
 * input method's text is kept apart until it is chosen, and only then cut and
 * reported (04-02 §自由文本 第 4 條).
 */
export function useLimitedText(
  value: string,
  onChange: (value: string) => void,
  max: number | null,
) {
  const [composing, setComposing] = useState<string | null>(null);
  const take = (box: HTMLTextAreaElement) => {
    const next = max === null ? box.value : fitted(value, box.value, max);
    if (next !== box.value) {
      // The browser would put the cursor at the end of a text it is given.
      const at = Math.max(0, box.selectionStart - (box.value.length - next.length));
      box.value = next;
      box.setSelectionRange(at, at);
    }
    if (next !== value) onChange(next);
  };
  return {
    shown: composing ?? value,
    handlers: {
      onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
        if (composing === null) take(event.target);
        else setComposing(event.target.value);
      },
      onCompositionStart: (event: CompositionEvent<HTMLTextAreaElement>) => {
        setComposing(event.currentTarget.value);
      },
      onCompositionEnd: (event: CompositionEvent<HTMLTextAreaElement>) => {
        setComposing(null);
        take(event.currentTarget);
      },
    },
  };
}
