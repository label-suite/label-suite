import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";
import { Chip, ChipGroup } from "@/components/ui/chip";
import type {
  TaskCategoryOption,
  TaskCreationOptionsData,
} from "@/api/generated/label-suite.schemas";

import {
  setCategoryKeys,
  setInputTypeKey,
  setOutputTypeKeys,
  useTaskNewDraft,
} from "../task-new-draft-store";

/** Props of {@link OutputSelection}. */
export interface OutputSelectionProps {
  /** The creation options: every category, input type and output type and their names. */
  options: TaskCreationOptionsData;
  /** 「請先選擇輸入類型」 when it shows under the input type group (Q18). */
  inputTypeMessage: string | null;
}

/** Props of {@link ChoiceBox}. */
interface ChoiceBoxProps {
  /** The title's id, which names the chip group. */
  titleId: string;
  /** The title. */
  title: string;
  /** The chips and whatever sits below them. */
  children: ReactNode;
}

/** One of the three framed groups with its own title (Q2, Q3; S184). */
function ChoiceBox({ titleId, title, children }: ChoiceBoxProps) {
  return (
    <div className="flex flex-col gap-(--space-sm) rounded-md border border-border bg-surface-subtle p-(--space-md)">
      <p id={titleId} className="text-(length:--text-label) font-semibold text-foreground">
        {title}
      </p>
      {children}
    </div>
  );
}

/** Props of {@link CategoryOutputs}. */
interface CategoryOutputsProps {
  /** The category. */
  category: TaskCategoryOption;
  /** The id of the title that names its chip group. */
  labelledBy: string;
  /** Every chosen output type key. */
  chosen: readonly string[];
}

/** One category's output types, single or multiple as the options say. */
function CategoryOutputs({ category, labelledBy, chosen }: CategoryOutputsProps) {
  const own = new Set(category.outputTypes.map((type) => type.key));
  const others = chosen.filter((key) => !own.has(key));
  const mine = chosen.filter((key) => own.has(key));
  const chips = category.outputTypes.map((type) => (
    <Chip key={type.key} value={type.key}>
      {type.name}
    </Chip>
  ));
  return category.selection === "single" ? (
    <ChipGroup
      selection="single"
      aria-labelledby={labelledBy}
      value={mine[0] ?? null}
      onValueChange={(key) => {
        setOutputTypeKeys([...others, key]);
      }}
    >
      {chips}
    </ChipGroup>
  ) : (
    <ChipGroup
      selection="multiple"
      aria-labelledby={labelledBy}
      value={mine}
      onValueChange={(keys) => {
        setOutputTypeKeys([...others, ...keys]);
      }}
    >
      {chips}
    </ChipGroup>
  );
}

/** Props of {@link OutputTypes}. */
interface OutputTypesProps {
  /** The chosen categories, in the options' order. */
  categories: readonly TaskCategoryOption[];
  /** The output type title's id. */
  titleId: string;
  /** Every chosen output type key. */
  chosen: readonly string[];
}

/** The output types: a prompt, one category's chips, or one subtitled group per category. */
function OutputTypes({ categories, titleId, chosen }: OutputTypesProps) {
  const { t } = useTranslation("taskNew");
  const baseId = useId();
  const [only] = categories;
  if (only === undefined) {
    return (
      <p className="text-(length:--text-caption) text-muted-foreground">
        {t("selection.chooseCategory")}
      </p>
    );
  }
  if (categories.length === 1) {
    return <CategoryOutputs category={only} labelledBy={titleId} chosen={chosen} />;
  }
  return (
    <div className="flex flex-col gap-(--space-md)">
      {categories.map((category) => {
        const subtitleId = `${baseId}-${category.key}`;
        return (
          <div key={category.key} className="flex flex-col gap-(--space-xs)">
            <p
              id={subtitleId}
              data-testid="output-type-subtitle"
              className="text-(length:--text-label) text-muted-foreground"
            >
              {category.name}
            </p>
            <CategoryOutputs category={category} labelledBy={subtitleId} chosen={chosen} />
          </div>
        );
      })}
    </div>
  );
}

/**
 * The three choices (ui-design §三組選擇; spec 03-02 §選這個任務要產出什麼):
 * categories (multiple), input type (single) with its message below, and the
 * output types of the chosen categories. Every name is the creation options';
 * the draft keeps keys only, so a language switch keeps what is chosen (S60).
 * The input type never filters the other two (E9).
 */
export function OutputSelection({ options, inputTypeMessage }: OutputSelectionProps) {
  const { t } = useTranslation("taskNew");
  const draft = useTaskNewDraft();
  const categoryTitle = useId();
  const inputTitle = useId();
  const outputTitle = useId();
  const messageId = useId();
  const chosenCategories = options.categories.filter((category) =>
    draft.categoryKeys.includes(category.key),
  );

  return (
    <div className="flex flex-col gap-(--space-md)">
      <ChoiceBox titleId={categoryTitle} title={t("selection.category")}>
        <ChipGroup
          selection="multiple"
          aria-labelledby={categoryTitle}
          value={draft.categoryKeys}
          onValueChange={setCategoryKeys}
        >
          {options.categories.map((category) => (
            <Chip key={category.key} value={category.key}>
              {category.name}
            </Chip>
          ))}
        </ChipGroup>
      </ChoiceBox>
      <ChoiceBox titleId={inputTitle} title={t("selection.inputType")}>
        <ChipGroup
          selection="single"
          aria-labelledby={inputTitle}
          aria-describedby={inputTypeMessage === null ? undefined : messageId}
          value={draft.inputTypeKey}
          onValueChange={setInputTypeKey}
        >
          {options.inputTypes.map((type) => (
            <Chip key={type.key} value={type.key}>
              {type.name}
            </Chip>
          ))}
        </ChipGroup>
        {inputTypeMessage === null ? null : (
          <FieldError id={messageId} testId="input-type-error" show>
            {inputTypeMessage}
          </FieldError>
        )}
      </ChoiceBox>
      <ChoiceBox titleId={outputTitle} title={t("selection.outputType")}>
        <div data-testid="output-types">
          <OutputTypes
            categories={chosenCategories}
            titleId={outputTitle}
            chosen={draft.outputTypeKeys}
          />
        </div>
      </ChoiceBox>
    </div>
  );
}
