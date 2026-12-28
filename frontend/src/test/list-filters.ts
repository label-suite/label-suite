/** Working a list's filter buttons (components/list-controls), for the tests of every page with one. */
import { screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";

/** The button of the filter `label`, whatever is chosen in it; its × has another name. */
export function filterButton(label: string): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(`^${label}(：|: |$)`) });
}

/** The options of the open panel, in order. */
export function openOptions(): HTMLElement[] {
  return within(screen.getByRole("listbox")).getAllByRole("option");
}

/** Opens the filter `label` and gives the words of its options, in order. */
export async function filterOptions(label: string): Promise<(string | null)[]> {
  await userEvent.click(filterButton(label));
  return openOptions().map((option) => option.textContent);
}

/** Opens the filter `label` and chooses `option`; `user` is the test's own, for fake timers. */
export async function chooseFilter(
  label: string,
  option: string,
  user: Pick<UserEvent, "click"> = userEvent,
): Promise<void> {
  await user.click(filterButton(label));
  await user.click(within(screen.getByRole("listbox")).getByRole("option", { name: option }));
}
