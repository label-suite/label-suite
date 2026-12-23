import { CircleAlert, Info } from "lucide-react";
import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";

import type { ItemFieldData } from "@/api/generated/label-suite.schemas";
import { EvidenceBlock } from "@/components/sample-content/evidence-block";
import { SampleContent } from "@/components/sample-content/sample-content";
import { SegmentBlock } from "@/components/sample-content/segment-block";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";

import { QuestionSkeleton } from "./question-skeleton";
import { WorkspaceLoadError } from "./workspace-load-error";
import type { QuestionState } from "./workspace-model";

/** One field's whole text; the card around it is the only frame. */
function FieldText({ field }: { field: ItemFieldData }) {
  const { t } = useTranslation("annotationWorkspace");
  const content =
    field.text === ""
      ? ({ kind: "empty", note: t("question.empty") } as const)
      : ({ kind: field.format === "json" ? "raw" : "text", text: field.text } as const);
  return <SampleContent framed={false} testId="ws-field-text" content={content} />;
}

/** Props of {@link InputFields}. */
interface InputFieldsProps {
  /** The input fields, in order. */
  fields: readonly ItemFieldData[];
  /** The title, for the page that places the focus. */
  titleRef?: Ref<HTMLHeadingElement>;
}

/** The input fields under 「原始文本」; each has its name once there are two. */
function InputFields({ fields, titleRef }: InputFieldsProps) {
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
      <div className="flex min-w-0 flex-col gap-(--space-md)">
        {fields.map((field) => (
          <SegmentBlock key={field.name} name={fields.length > 1 ? field.name : null}>
            <FieldText field={field} />
          </SegmentBlock>
        ))}
      </div>
    </section>
  );
}

/** The fields: the background above, the input below, each in the order given. */
function QuestionFields({ fields, titleRef }: InputFieldsProps) {
  const { t } = useTranslation("annotationWorkspace");
  const evidence = fields.filter(({ role }) => role === "evidence");
  const input = fields.filter(({ role }) => role === "input");
  return (
    <>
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
      {input.length === 0 ? null : <InputFields fields={input} titleRef={titleRef} />}
    </>
  );
}

/** Props of {@link QuestionArea}. */
export interface QuestionAreaProps {
  /** The question of the item in the address, or why it is not there. */
  question: QuestionState;
  /** The 「重試」 button, for the page that places the focus. */
  retryRef?: Ref<HTMLButtonElement>;
  /** 「原始文本」, for the page that places the focus. */
  titleRef?: Ref<HTMLHeadingElement>;
  /** The workspace itself is still being read, so nothing is said about it yet. */
  opening?: boolean;
}

/**
 * The question and what stands under it (annotation-workspace-open ui-design
 * §中欄：題目). The card stays while its content is read or could not be. A
 * task without an output type has nothing to answer: one sentence stands in
 * the place of the card. The line that nothing can be answered yet is the
 * place where the answers go; #778 replaces it.
 */
export function QuestionArea({ question, retryRef, titleRef, opening = false }: QuestionAreaProps) {
  const { t } = useTranslation("annotationWorkspace");
  if (question.kind === "incomplete") {
    return (
      <Alert variant="error" data-testid="ws-task-incomplete">
        <CircleAlert aria-hidden="true" />
        <AlertDescription>{t("question.incomplete")}</AlertDescription>
      </Alert>
    );
  }
  return (
    <>
      <Card
        data-testid="ws-question-card"
        aria-busy={question.kind === "loading" ? true : undefined}
        className="min-w-0 p-(--space-lg) [overflow-wrap:anywhere]"
      >
        {question.kind === "loading" ? <QuestionSkeleton /> : null}
        {question.kind === "failed" ? (
          <WorkspaceLoadError
            title={t("question.loadError")}
            onRetry={question.retry}
            retrying={question.retrying}
            retryRef={retryRef}
          />
        ) : null}
        {question.kind === "ready" ? (
          <QuestionFields fields={question.fields} titleRef={titleRef} />
        ) : null}
      </Card>
      {opening ? null : (
        <Alert variant="info" role="note" data-testid="ws-read-only-note">
          <Info aria-hidden="true" />
          <AlertDescription>{t("question.readOnly")}</AlertDescription>
        </Alert>
      )}
    </>
  );
}
