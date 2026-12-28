/** Working the task list's filter buttons and sort button, for the tests of every page they are on. */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/** The button of the filter `label`, whatever is chosen in it; its × has another name. */
export function filterButton(label: string): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(`^${label}(：|: |$)`) });
}

/** Opens the filter `label` and gives the words of its options, in order. */
export async function filterOptions(label: string): Promise<string[]> {
  await userEvent.click(filterButton(label));
  return screen.getAllByRole("option", { selected: undefined }).flatMap((option) =>
    // The page-size select of the pagination has options as well.
    option instanceof HTMLOptionElement ? [] : [option.textContent],
  );
}

/** Opens the filter `label` and chooses `option`. */
export async function chooseFilter(label: string, option: string): Promise<void> {
  await userEvent.click(filterButton(label));
  await userEvent.click(screen.getByRole("option", { name: option }));
}
