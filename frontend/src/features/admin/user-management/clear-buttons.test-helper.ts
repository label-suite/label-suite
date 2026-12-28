/** The account list's two 「清除篩選」, for the tests beside it. */
import { within } from "@testing-library/react";

function slot(name: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(`[data-slot="${name}"]`);
  if (element === null) throw new Error(`no ${name} on the page`);
  return element;
}

/** The toolbar's 「清除篩選」, or null while there is no condition. */
export function toolbarClear(name = "清除篩選"): HTMLElement | null {
  return within(slot("list-toolbar")).queryByRole("button", { name });
}

/** The 「清除篩選」 where the table goes when nothing matches. */
export function emptyClear(): HTMLElement {
  return within(slot("empty")).getByRole("button", { name: "清除篩選" });
}
