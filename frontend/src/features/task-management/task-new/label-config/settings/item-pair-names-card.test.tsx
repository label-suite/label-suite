/**
 * The item-pair names card and the pair's small titles (ui-design §項目對名稱卡;
 * spec task-label-config 「項目對名稱」).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { OPTIONS_EN, OPTIONS_ZH } from "../../task-new-fixtures.test-helper";
import { chosenOf, previewRecord } from "../label-config.test-helper";
import type { PreviewRecord } from "../preview-text";
import { StepTwoCard } from "../step-two-card";

const CONDITIONS = { canProceed: true, reason: null, problem: null, problems: [] };
const PAIR = previewRecord(
  { premise: "天氣很好", hypothesis: "外面在下雨" },
  { premise: "input", hypothesis: "input" },
);

/** Props of {@link Host}. */
interface HostProps {
  /** The names to start with; null for an input type without names. */
  initial: string[] | null;
  /** The preview record; null before any dataset. */
  record?: PreviewRecord | null;
}

/** The card with item names it keeps itself, as the store would. */
function Host({ initial, record = PAIR }: HostProps) {
  const [names, setNames] = useState(initial);
  return (
    <StepTwoCard
      chosen={chosenOf(["single_label"])}
      conditions={CONDITIONS}
      record={record}
      inputFieldCount={initial === null ? 1 : 2}
      onChange={() => undefined}
      itemNames={
        names === null
          ? null
          : {
              names,
              onChange: (index, name) => {
                setNames((current) =>
                  current === null ? current : current.map((v, i) => (i === index ? name : v)),
                );
              },
            }
      }
    />
  );
}

function titles(): string[] {
  const preview = screen.getByTestId("generation-input-preview");
  return within(preview)
    .getAllByText(/./, { selector: "span.font-semibold" })
    .map((node) => node.textContent);
}

afterEach(async () => {
  await i18n.changeLanguage("zh-TW");
});

describe("ItemPairNamesCard", () => {
  it("[03-02-S136] (card half) a pair shows the card above the panels with the column names", () => {
    render(<Host initial={["premise", "hypothesis"]} />);

    const card = screen.getByTestId("item-pair-labels-card");
    expect(within(card).getByRole("heading", { name: "項目對名稱" })).toBeInTheDocument();
    expect(within(card).queryByRole("button")).toBeNull();
    expect(screen.getByRole("textbox", { name: "項目一名稱" })).toHaveValue("premise");
    expect(screen.getByRole("textbox", { name: "項目二名稱" })).toHaveValue("hypothesis");
    expect(
      card.compareDocumentPosition(screen.getAllByTestId("output-accordion-toggle")[0] ?? card) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("[03-02-S137] renaming the first name updates its small title at once", async () => {
    const user = userEvent.setup();
    render(<Host initial={["premise", "hypothesis"]} />);

    const first = screen.getByRole("textbox", { name: "項目一名稱" });
    await user.clear(first);
    await user.type(first, "前提");

    expect(titles()).toEqual(["前提", "hypothesis"]);
  });

  it("[03-02-S138] clearing a name keeps the box empty and falls back on that side only", async () => {
    const user = userEvent.setup();
    render(<Host initial={["前提", "hypothesis"]} />);

    await user.clear(screen.getByRole("textbox", { name: "項目一名稱" }));

    expect(screen.getByRole("textbox", { name: "項目一名稱" })).toHaveValue("");
    expect(titles()).toEqual(["premise", "hypothesis"]);
    expect(document.querySelector("[aria-invalid]")).toBeNull();
  });

  it("[03-02-S139] (card half) a single item has no card", () => {
    render(<Host initial={null} record={null} />);

    expect(screen.queryByTestId("item-pair-labels-card")).toBeNull();
  });

  it("[03-02-S168] without input columns the names are the fallbacks, in English too", async () => {
    const zh = OPTIONS_ZH.inputTypes.find((type) => type.itemNameFallbacks !== null);
    const en = OPTIONS_EN.inputTypes.find((type) => type.itemNameFallbacks !== null);
    const { unmount } = render(<Host initial={zh?.itemNameFallbacks ?? []} record={null} />);
    expect(screen.getByRole("textbox", { name: "項目一名稱" })).toHaveValue("句子 A");
    expect(screen.getByRole("textbox", { name: "項目二名稱" })).toHaveValue("句子 B");
    unmount();

    await i18n.changeLanguage("en");
    render(<Host initial={en?.itemNameFallbacks ?? []} record={null} />);

    expect(screen.getByRole("heading", { name: "Item pair labels" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Item 1 label" })).toHaveValue("Sentence A");
    expect(screen.getByRole("textbox", { name: "Item 2 label" })).toHaveValue("Sentence B");
  });
});
