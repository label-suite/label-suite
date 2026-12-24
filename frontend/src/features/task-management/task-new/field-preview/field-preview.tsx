import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import { FieldError } from "@/components/field-error";

import { sourceKey, type SourcePath } from "../dataset/record-source";
import { currentRoles, dialogueOf, openColumns, type DatasetDraft } from "../dataset-draft";
import type { FieldRole } from "../field-role";
import type { DialogueMapping } from "./dialogue-detect";
import { DialogueFields } from "./dialogue-fields";
import { FieldPreviewTable } from "./field-preview-table";
import { listTitleOptions, listTitlePreview, type ListTitleDialogue } from "./list-title";
import { ListTitlePreview } from "./list-title-preview";
import { RecordSourceBar } from "./record-source-bar";

/** What the preview's controls do. */
export interface FieldPreviewActions {
  /** Chooses a record source. */
  onSourceChange: (path: SourcePath) => void;
  /** Chooses the list title field; null is auto. */
  onListTitleChange: (field: string | null) => void;
  /** Sets a column's role. */
  onRoleChange: (column: string, role: FieldRole) => void;
  /** Ticks or unticks the dialogue proposal. */
  onDialogueEnabledChange: (enabled: boolean) => void;
  /** Changes one dialogue mapping. */
  onDialogueFieldChange: (part: keyof DialogueMapping, value: string | null) => void;
}

/** Props of {@link FieldPreview}. */
export interface FieldPreviewProps {
  /** The dataset part of the page's content. */
  draft: DatasetDraft;
  /** The options: the input types' field counts. */
  options: TaskCreationOptionsData;
  /** What the controls do. */
  actions: FieldPreviewActions;
  /** The page's messages, as sentences. */
  messages: {
    /** On the record source row; null for none. */
    recordSource: string | null;
    /** Below the table, a line each. */
    inputCount: readonly string[];
  };
  /** The role feedback may show (no file is reading, Q18). */
  showFeedback: boolean;
  /** Why the record source cannot be changed, which disables it; null when it can. */
  sourceNote?: string | null;
  /** The first role select's id, for a page that moves focus to it. */
  firstRoleId?: string;
  /** What the page has to say about the roles, right below the title; none by default. */
  notes?: ReactNode;
}

/** The confirmed dialogue column with its text and speaker fields, which titles items. */
function titleDialogue({ dialogue }: DatasetDraft): ListTitleDialogue | null {
  const { column, declined, mapping } = dialogue;
  return column !== null && !declined && mapping.text !== null
    ? { column, text: mapping.text, speaker: mapping.speaker }
    : null;
}

/** Props of {@link PreviewBody}. */
interface PreviewBodyProps extends FieldPreviewProps {
  /** The dataset's profile. */
  profile: NonNullable<DatasetDraft["dataset"]["profile"]>;
  /** The id of the heading that names the table. */
  labelledBy: string;
}

/** The table and what is below it. */
function PreviewBody({ profile, labelledBy, draft, options, actions, ...props }: PreviewBodyProps) {
  const countId = useId();
  const { views } = draft.dataset;
  const { roles } = currentRoles(draft);
  const detection = dialogueOf(draft, options);
  const { inputCount } = props.messages;
  return (
    <>
      <FieldPreviewTable
        rows={views.tableRows}
        profile={profile}
        roles={roles}
        showFeedback={props.showFeedback}
        onRoleChange={actions.onRoleChange}
        labelledBy={labelledBy}
        firstRoleId={props.firstRoleId}
      />
      {inputCount.map((line, index) => (
        <FieldError key={line} id={`${countId}-${String(index)}`} testId="input-count-error" show>
          {line}
        </FieldError>
      ))}
      <ListTitlePreview
        lines={listTitlePreview(
          views.titleRows,
          draft.listTitle.field,
          openColumns(draft),
          roles,
          titleDialogue(draft),
        )}
      />
      {detection === null || draft.dialogue.column === null ? null : (
        <DialogueFields
          dialogue={draft.dialogue}
          detection={detection}
          onEnabledChange={actions.onDialogueEnabledChange}
          onFieldChange={actions.onDialogueFieldChange}
        />
      )}
    </>
  );
}

/**
 * The field preview (ui-design §欄位預覽區; Q1), for New Task and a draft's
 * basics alike: the title row with the total, the record source row (with the
 * list title), the table, then below it the Input count line, the labeling
 * list preview and the dialogue section. Without records only the source row
 * and its error show. Its content and what its controls do come from the page.
 */
export function FieldPreview(props: FieldPreviewProps) {
  const { draft, actions, messages } = props;
  const { t } = useTranslation("taskNew");
  const titleId = useId();
  const { dataset } = draft;
  const { profile } = dataset;

  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-(--space-md)">
      {/* One block, so that an empty note leaves no gap. */}
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-(--space-sm)">
          <h3
            id={titleId}
            data-testid="field-preview-title"
            className="text-(length:--text-caption) font-semibold text-foreground"
          >
            {t("fieldPreview.title")}
          </h3>
          <p
            data-testid="field-preview-hint"
            className="text-(length:--text-label) text-muted-foreground"
          >
            {t("fieldPreview.hint", { n: profile?.total ?? 0 })}
          </p>
        </div>
        {props.notes}
      </div>
      <RecordSourceBar
        candidates={dataset.candidates}
        current={draft.sourcePath === null ? null : sourceKey(draft.sourcePath)}
        onSourceChange={(key) => {
          const path = dataset.candidates.find((candidate) => candidate.key === key)?.path;
          if (path !== undefined) actions.onSourceChange(path);
        }}
        sourceNote={props.sourceNote ?? null}
        filesWithoutRecords={dataset.filesWithoutRecords}
        message={messages.recordSource}
        listTitleOptions={
          profile === null
            ? null
            : listTitleOptions(
                dataset.objectArrayColumns,
                openColumns(draft),
                currentRoles(draft).roles,
              )
        }
        listTitle={draft.listTitle}
        onListTitleChange={actions.onListTitleChange}
      />
      {profile === null ? null : <PreviewBody {...props} profile={profile} labelledBy={titleId} />}
    </section>
  );
}
