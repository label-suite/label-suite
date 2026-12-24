/** Working the account list's filter buttons and its two 「清除篩選」, for the tests beside it. */
import { screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/** The button of the filter `label`, whatever is chosen in it; its × has another name. */
export function filterButton(label: string): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(`^${label}(：|: |$)`) });
}

/** The options of the open panel, in order. */
export function openOptions(): HTMLElement[] {
  return within(screen.getByRole("listbox")).getAllByRole("option");
}

/** Opens the filter `label` and chooses `option`. */
export async function chooseFilter(user: UserEvent, label: string, option: string): Promise<void> {
  await user.click(filterButton(label));
  await user.click(within(screen.getByRole("listbox")).getByRole("option", { name: option }));
}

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
