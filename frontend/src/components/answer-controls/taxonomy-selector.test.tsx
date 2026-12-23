/** The label selector draws the choice it is given, reports a tick and keeps none itself. */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TaxonomySelector, type TaxonomySelectorProps } from "./taxonomy-selector";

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

const NODES = [
  { id: "emotion", name: "emotion", path: "emotion", depth: 1 },
  { id: "joy", name: "joy", path: "emotion › joy", depth: 2 },
  { id: "fear", name: "fear", path: "emotion › fear", depth: 2 },
  { id: "surprise", name: "surprise", path: "surprise", depth: 1 },
];
const LIMIT = "已達最多可選數量（3），請先移除一個再選";

/** The selector over a choice of its own, starting with `selected`. */
function Choice({
  start = [],
  ...given
}: Partial<TaxonomySelectorProps> & { start?: readonly string[] }) {
  const [selected, setSelected] = useState(start);
  return (
    <TaxonomySelector
      nodes={NODES}
      selected={selected}
      onToggle={(id) => {
        setSelected(
          selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id],
        );
      }}
      limit={3}
      errors={[]}
      label="多標籤"
      {...given}
    />
  );
}

const box = (name: string) => screen.getByRole("checkbox", { name });
const openPanel = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByTestId("taxonomy-selector-trigger"));

it("[04-02-S82] 多選的已選標籤只顯示節點名: the path is only in the remove button's name", async () => {
  const user = userEvent.setup();
  render(<Choice limitMessage={LIMIT} />);
  await openPanel(user);
  await user.click(box("emotion › joy"));
  await user.click(box("emotion"));

  expect(screen.getAllByTestId("taxonomy-selected-path").map((tag) => tag.textContent)).toEqual([
    "joy",
    "emotion",
  ]);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(screen.getByRole("button", { name: "移除 emotion › joy" })).toBeInTheDocument();
});

describe("at the limit", () => {
  const FULL = ["joy", "fear", "surprise"];

  it("[04-02-S85] 超過選取上限: the fourth cannot be ticked, and the sentence shows in the open panel too", async () => {
    const user = userEvent.setup();
    const { container } = render(<Choice start={["joy", "fear"]} limitMessage={LIMIT} />);
    expect(screen.queryByText(LIMIT)).toBeNull();
    await openPanel(user);
    await user.click(box("surprise"));

    const panel = within(screen.getByRole("dialog"));
    expect(panel.getByText(LIMIT)).toHaveClass(
      "text-(length:--text-label)",
      "text-muted-foreground",
    );
    expect(within(container).getByTestId("taxonomy-limit")).toHaveTextContent(LIMIT);
    await user.click(box("emotion"));
    expect(box("emotion")).not.toBeChecked();
    expect(screen.getAllByTestId("taxonomy-selected-path")).toHaveLength(3);
    expect(container.querySelector("[aria-live=polite]")).toHaveTextContent(LIMIT);

    await user.click(box("surprise"));
    expect(screen.queryByText(LIMIT)).toBeNull();
    await user.click(box("emotion"));
    expect(box("emotion")).toBeChecked();
  });

  it("says nothing for a limit of 0, which is none", async () => {
    const user = userEvent.setup();
    render(<Choice start={FULL} limit={0} limitMessage={LIMIT} />);
    await openPanel(user);
    await user.click(box("emotion"));

    expect(screen.getAllByTestId("taxonomy-selected-path")).toHaveLength(4);
    expect(screen.queryByText(LIMIT)).toBeNull();
  });

  it("without the sentence the others just cannot be ticked", async () => {
    const user = userEvent.setup();
    render(<Choice start={FULL} />);
    await openPanel(user);
    await user.click(box("emotion"));

    expect(box("emotion")).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByTestId("taxonomy-limit")).toBeNull();
  });
});

describe("on a phone", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [undefined, "sheet"],
    [false, "dropdown"],
  ])("with phoneSheet %s the panel is a %s", async (phoneSheet, placement) => {
    vi.stubGlobal("matchMedia", (media: string) => ({
      matches: true,
      media,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const user = userEvent.setup();
    render(<Choice {...(phoneSheet === undefined ? {} : { phoneSheet })} />);
    await openPanel(user);

    expect(screen.getByRole("dialog")).toHaveAttribute("data-placement", placement);
    expect(screen.queryAllByTestId("taxonomy-selector-handle")).toHaveLength(
      placement === "sheet" ? 1 : 0,
    );
  });
});

it("moves the focus to the next label's button when one is removed, then to the trigger", async () => {
  const user = userEvent.setup();
  render(<Choice start={["joy", "fear"]} keepsFocus />);
  await user.click(screen.getByRole("button", { name: "移除 emotion › joy" }));
  const last = screen.getByRole("button", { name: "移除 emotion › fear" });
  expect(last).toHaveFocus();
  await user.click(last);

  expect(screen.getByTestId("taxonomy-selector-trigger")).toHaveFocus();
});
