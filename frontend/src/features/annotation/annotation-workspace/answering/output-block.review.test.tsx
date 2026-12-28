/**
 * The blocks as a correction (annotation-review-unit ui-design §修正區): they ask
 * for no reason, and relations take the entities they are given.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { answerItem, blocksOf, type OutputType } from "./answer-blocks";
import { ENTITY, RELATION, SINGLE, input } from "./answering-fixtures.test-helper";
import { OutputBlock, UnifiedBlock } from "./output-block";
import { prefilledAnswer, startsOf } from "./output-starts";
import type { AnswerSpan } from "./answer-values";
import { useItemAnswer } from "./use-item-answer";

const ITEM = answerItem([input("text", "台積電在台北設廠")], []);
const ALONE = { ...RELATION, entitySource: null };

function Correction({
  outputs,
  entities,
}: {
  outputs: readonly OutputType[];
  entities?: readonly AnswerSpan[];
}) {
  const [held, setHeld] = useState<Parameters<typeof useItemAnswer>[0]>(() =>
    prefilledAnswer(startsOf(outputs, ITEM, [])),
  );
  const answer = useItemAnswer(held, setHeld);
  const common = { item: ITEM, answer, announced: false, announce: () => undefined };
  return blocksOf(outputs).map((block) =>
    "relation" in block ? (
      <UnifiedBlock
        key={block.key}
        entity={block.entity}
        relation={block.relation}
        {...common}
        asksReason={false}
      />
    ) : (
      <OutputBlock
        key={block.key}
        output={block.output}
        questionShown={false}
        {...common}
        asksReason={false}
        entities={entities}
      />
    ),
  );
}

describe("修正區", () => {
  it("審核員勾無法判定沒有理由欄: one output type", async () => {
    render(<Correction outputs={[SINGLE]} />);
    await userEvent.click(screen.getByRole("button", { name: "無法判定 (Bypass)" }));

    expect(screen.getByRole("button", { name: "無法判定 (Bypass)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByTestId("bypass-reason")).toBeNull();
  });

  it("the block of two does not speak of a reason either", async () => {
    render(<Correction outputs={[ENTITY, RELATION]} />);
    await userEvent.click(screen.getByRole("button", { name: "實體辨識：無法判定 (Bypass)" }));

    expect(screen.queryByTestId("bypass-reason")).toBeNull();
    expect(screen.getByTestId("bypass-linked-note")).toHaveTextContent(
      /^關係識別一併記為無法判定。$/,
    );
  });

  it("relations list and take exactly the entities they are given", () => {
    render(
      <Correction
        outputs={[ALONE]}
        entities={[
          { segment: null, start: 0, end: 3, label: "ORG", text: "台積電" },
          { label: "", text: "火星" },
        ]}
      />,
    );

    const list = screen.getByRole("heading", { name: "已標記實體" }).parentElement;
    expect(list?.querySelectorAll("li")).toHaveLength(2);
    expect(list).toHaveTextContent("火星");
    expect(screen.queryByTestId("ws-no-entities")).toBeNull();
  });
});
