/** The label selector draws the choice it is given, reports a tick and keeps none itself. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { TaxonomySelector } from "./taxonomy-selector";

it("reports a tick and a removal, and draws only the choice it is given", async () => {
  const user = userEvent.setup();
  const onToggle = vi.fn<(id: string) => void>();
  render(
    <TaxonomySelector
      nodes={[
        { id: "joy", name: "joy", path: "joy", depth: 1 },
        { id: "fear", name: "fear", path: "fear", depth: 1 },
      ]}
      selected={["joy"]}
      onToggle={onToggle}
      limit={0}
      errors={[]}
      label="多標籤"
    />,
  );

  await user.click(screen.getByRole("button", { name: "移除 joy" }));
  await user.click(screen.getByTestId("taxonomy-selector-trigger"));
  await user.click(screen.getByRole("checkbox", { name: "fear" }));

  expect(onToggle.mock.calls).toEqual([["joy"], ["fear"]]);
  expect(screen.getByRole("checkbox", { name: "fear" })).not.toBeChecked();
  expect(screen.getByRole("checkbox", { name: "joy" })).toBeChecked();
});
