import { useId, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";

import type { ItemFieldData } from "@/api/generated/label-suite.schemas";
import { EvidenceBlock } from "@/components/sample-content/evidence-block";
import { Card } from "@/components/ui/card";

import { inputFields } from "./item-pair";
import { FieldText, ItemTexts } from "./item-texts";

const CARD = "min-w-0 p-(--space-lg) [overflow-wrap:anywhere]";

/** The levels the titles of the card may have on the page. */
type HeadingLevel = 2 | 4;

/** Props of {@link InputFields}. */
interface InputFieldsProps {
  /** The input fields, in order. */
  fields: readonly ItemFieldData[];
  /** The task's names for the texts of a pair; empty when the item is not a pair. */
  itemNames: readonly string[];
  /** The title, for the page that places the focus. */
  titleRef?: Ref<HTMLHeadingElement>;
  headingLevel: HeadingLevel;
}

/** The input fields under 「原始文本」. */
function InputFields({ fields, itemNames, titleRef, headingLevel }: InputFieldsProps) {
  const { t } = useTranslation("annotationWorkspace");
  const title = useId();
  const Heading = headingLevel === 2 ? "h2" : "h4";
  return (
    <section aria-labelledby={title} className="flex min-w-0 flex-col gap-1.5">
      <Heading
        ref={titleRef}
        id={title}
        tabIndex={-1}
        className="outline-none text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground"
      >
        {t("question.input")}
      </Heading>
      <ItemTexts inputs={fields} itemNames={itemNames} />
    </section>
  );
}

/** Props of {@link QuestionCard}. */
export interface QuestionCardProps {
  /** The item's fields, whole, in the task's order. */
  fields: readonly ItemFieldData[];
  /** The task's names for the texts of a pair; empty when the item is not a pair. */
  itemNames?: readonly string[];
  /** Whether the input stands here; false when a control shows it itself. */
  showsInput?: boolean;
  /** Whether the background stands here; false when a control shows it itself. */
  showsEvidence?: boolean;
  /** 「原始文本」, for the page that places the focus. */
  titleRef?: Ref<HTMLHeadingElement>;
  /** The level of its titles; 4 inside something that has a title of its own. */
  headingLevel?: HeadingLevel;
  /** Puts what it shows into a frame, for a page that has more below it. */
  frame?: (content: ReactNode) => ReactNode;
}

/** The fields to show: the background above, the input below; no card when there are none. */
export function QuestionCard({
  fields,
  itemNames = [],
  showsInput = true,
  showsEvidence = true,
  titleRef,
  headingLevel = 2,
  frame = (content) => content,
}: QuestionCardProps) {
  const { t } = useTranslation("annotationWorkspace");
  const evidence = showsEvidence ? fields.filter(({ role }) => role === "evidence") : [];
  const input = showsInput ? inputFields(fields) : [];
  if (evidence.length === 0 && input.length === 0) return null;
  const content = (
    <>
      {evidence.length === 0 ? null : (
        <EvidenceBlock
          title={t("question.evidence")}
          headingLevel={headingLevel}
          testId="ws-evidence-card"
          blocks={evidence.map((field) => ({
            name: field.name,
            content: <FieldText field={field} />,
          }))}
        />
      )}
      {input.length === 0 ? null : (
        <InputFields fields={input} {...{ itemNames, titleRef, headingLevel }} />
      )}
    </>
  );
  return (
    <Card data-testid="ws-question-card" className={CARD}>
      {frame(content)}
    </Card>
  );
}
