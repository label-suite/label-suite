import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";

import type { ItemFieldData } from "@/api/generated/label-suite.schemas";
import { EvidenceBlock } from "@/components/sample-content/evidence-block";
import { Card } from "@/components/ui/card";

import { inputFields } from "./item-pair";
import { FieldText, ItemTexts } from "./item-texts";

const CARD = "min-w-0 p-(--space-lg) [overflow-wrap:anywhere]";

/** Props of {@link InputFields}. */
interface InputFieldsProps {
  /** The input fields, in order. */
  fields: readonly ItemFieldData[];
  /** The task's names for the texts of a pair; empty when the item is not a pair. */
  itemNames: readonly string[];
  /** The title, for the page that places the focus. */
  titleRef?: Ref<HTMLHeadingElement>;
}

/** The input fields under 「原始文本」. */
function InputFields({ fields, itemNames, titleRef }: InputFieldsProps) {
  const { t } = useTranslation("annotationWorkspace");
  const title = useId();
  return (
    <section aria-labelledby={title} className="flex min-w-0 flex-col gap-1.5">
      <h2
        ref={titleRef}
        id={title}
        tabIndex={-1}
        className="outline-none text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground"
      >
        {t("question.input")}
      </h2>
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
}

/** The fields to show: the background above, the input below; no card when there are none. */
export function QuestionCard({
  fields,
  itemNames = [],
  showsInput = true,
  showsEvidence = true,
  titleRef,
}: QuestionCardProps) {
  const { t } = useTranslation("annotationWorkspace");
  const evidence = showsEvidence ? fields.filter(({ role }) => role === "evidence") : [];
  const input = showsInput ? inputFields(fields) : [];
  if (evidence.length === 0 && input.length === 0) return null;
  return (
    <Card data-testid="ws-question-card" className={CARD}>
      {evidence.length === 0 ? null : (
        <EvidenceBlock
          title={t("question.evidence")}
          headingLevel={2}
          testId="ws-evidence-card"
          blocks={evidence.map((field) => ({
            name: field.name,
            content: <FieldText field={field} />,
          }))}
        />
      )}
      {input.length === 0 ? null : (
        <InputFields fields={input} itemNames={itemNames} titleRef={titleRef} />
      )}
    </Card>
  );
}
