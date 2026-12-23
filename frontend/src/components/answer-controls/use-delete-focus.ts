import { useEffect, useRef } from "react";

/** The attribute around a list whose rows can be deleted. */
export const ROWS = { "data-rows": "" } as const;
/** The attribute of a row's delete button. */
export const REMOVES = { "data-removes": "" } as const;

/** Where the focus goes once the pressed row is gone. */
interface Leaving {
  /** The list, which is gone with its last row. */
  list: Element | null;
  /** The row's place among the ones drawn. */
  index: number;
  /** What takes the focus without any row left. */
  fallback: HTMLElement | null;
}

/**
 * Keeps the focus near a deleted row (ui-design §響應式與 a11y; F9): on the
 * same button of the next row, else of the one before, else on what `fallback`
 * finds from the button, the text of its control if none is given. Call what
 * it gives back just before the deletion; `count` is how many rows there are.
 */
export function useDeleteFocus(count: number) {
  const leaving = useRef<Leaving | null>(null);
  useEffect(() => {
    if (leaving.current === null) return;
    const { list, index, fallback } = leaving.current;
    leaving.current = null;
    const buttons = list?.isConnected === true ? list.querySelectorAll("[data-removes]") : [];
    const next = buttons[Math.min(index, buttons.length - 1)];
    if (next instanceof HTMLElement) next.focus();
    else fallback?.focus();
  }, [count]);
  return (button: HTMLElement, fallback?: HTMLElement | null) => {
    const list = button.closest("[data-rows]");
    leaving.current = {
      list,
      index: [...(list?.querySelectorAll("[data-removes]") ?? [])].indexOf(button),
      fallback:
        fallback ??
        button.closest("[data-span-control]")?.querySelector<HTMLElement>("[data-span-text]") ??
        null,
    };
  };
}
