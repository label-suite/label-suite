import { CornerDownRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";

import type { ChosenOutputType } from "../step-two-state";
import { useProblemMessage } from "../use-step-two-reason-message";
import { ConfigField } from "./config-field";
import { samePath, type MessageAt, type PanelProblems } from "./field-a11y";

/** Props of {@link OutputTypePanel}. */
export interface OutputTypePanelProps {
  /** The output type the panel edits. */
  type: ChosenOutputType;
  /** The name of the type it depends on, shown below its title; null for none. */
  dependsOn: string | null;
  /** Sets one key of this type's settings. */
  onChange: (key: string, value: unknown) => void;
  /** Every panel's problems. */
  problems: PanelProblems;
}

/**
 * One output type's panel (ui-design §設定面板): the title row is the round
 * number badge, the name and the chevron, with 「依賴：…」 below it when the
 * type depends on another; the body is the declared fields in order, the
 * shared Bypass switch last. Each field tells its own problem below itself.
 * While the panel holds the problem the line below the panels tells, its title describes itself with the blocker line, so the problem
 * is announced even when the panel is collapsed and its field is hidden.
 */
export function OutputTypePanel({ type, dependsOn, onChange, problems }: OutputTypePanelProps) {
  const { t } = useTranslation("taskNew");
  const problemMessage = useProblemMessage();
  // The problems of one field come in the code order: the first is the one told.
  const messageAt: MessageAt = (path) => {
    const found = problems.all.find(
      (problem) => problem.outputType === type.key && samePath(problem.path, path),
    );
    return found === undefined ? null : problemMessage(found, type);
  };

  return (
    <AccordionItem value={type.key}>
      <AccordionTrigger
        data-testid="output-accordion-toggle"
        aria-describedby={problems.first?.outputType === type.key ? problems.blockerId : undefined}
      >
        <span
          aria-hidden="true"
          className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-ring text-(length:--text-label) font-bold text-primary-foreground"
        >
          {type.number}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="break-words">
            <span className="sr-only">{`${String(type.number)}.`}</span> {type.name}
          </span>
          {dependsOn === null ? null : (
            <span className="flex items-center gap-(--space-xs) text-(length:--text-label) font-normal text-muted-foreground">
              <CornerDownRight aria-hidden="true" className="size-3" />
              {t("labelConfig.dependsOn", { name: dependsOn })}
            </span>
          )}
        </span>
      </AccordionTrigger>
      <AccordionContent className="flex flex-col gap-(--space-md)">
        {type.declaration.fields.map((field) => (
          <ConfigField
            key={field.key}
            field={field}
            outputType={type.key}
            settings={type.settings}
            onChange={onChange}
            messageAt={messageAt}
          />
        ))}
      </AccordionContent>
    </AccordionItem>
  );
}
