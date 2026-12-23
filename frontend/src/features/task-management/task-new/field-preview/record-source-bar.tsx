import { Database } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";
import { NativeSelect } from "@/components/ui/list-toolbar";
import { Separator } from "@/components/ui/separator";

import { sourceLabel } from "../dataset/record-source";
import type { MergedSource } from "../draft-dataset";
import type { ListTitleOption, ListTitleState } from "./list-title";

/** Props of {@link RecordSourceBar}. */
export interface RecordSourceBarProps {
  /** The record sources, best first. */
  candidates: readonly MergedSource[];
  /** The chosen source's key; null without one. */
  current: string | null;
  /** Chooses a source by key. */
  onSourceChange: (key: string) => void;
  /** Why the source cannot be changed, which disables the select; null when it can. */
  sourceNote?: string | null;
  /** Read files with no records under the chosen source. */
  filesWithoutRecords: readonly string[];
  /** No records found, or too few, as a sentence: the row's last line. */
  message: string | null;
  /** The list title options; null when there is no table to title. */
  listTitleOptions: readonly ListTitleOption[] | null;
  /** The list title choice. */
  listTitle: ListTitleState;
  /** Chooses the list title field; null is auto. */
  onListTitleChange: (field: string | null) => void;
}

/** Props of {@link ListTitleRow}. */
interface ListTitleRowProps {
  /** The options besides auto. */
  options: readonly ListTitleOption[];
  /** The list title choice. */
  listTitle: ListTitleState;
  /** Chooses the list title field; null is auto. */
  onChange: (field: string | null) => void;
}

/** The list title select and its fall-back notice (spec 03-02 §清單標題 第 1–4、9–11 條). */
function ListTitleRow({ options, listTitle, onChange }: ListTitleRowProps) {
  const { t } = useTranslation("taskNew");
  const titleId = useId();

  return (
    <>
      <Separator />
      <div className="flex flex-wrap items-center gap-(--space-sm)">
        <label htmlFor={titleId} className="font-medium text-foreground">
          {t("fieldPreview.listTitle.label")}
        </label>
        <NativeSelect
          id={titleId}
          data-testid="list-title-field-select"
          value={listTitle.field ?? ""}
          wrapperClassName="max-w-full"
          onChange={(event) => {
            onChange(event.target.value === "" ? null : event.target.value);
          }}
        >
          <option value="">{t("fieldPreview.listTitle.auto")}</option>
          {options.map((option) => (
            <option key={option.column} value={option.column}>
              {option.firstItemText
                ? t("fieldPreview.listTitle.firstItem", { column: option.column })
                : option.column}
            </option>
          ))}
        </NativeSelect>
      </div>
      {listTitle.stale ? (
        <p data-testid="list-title-revert-notice" className="text-warning">
          {t("fieldPreview.listTitle.reverted")}
        </p>
      ) : null}
    </>
  );
}

/**
 * The record source row above the table (ui-design §欄位預覽區 資料列來源列;
 * spec 03-02 §資料列來源, §清單標題 第 1–4、9 條; Q1): the source select with
 * the candidate count, disabled with its reason below when imported files fix
 * it (spec 03-03 §基本資料 第 17 條), then the list title select and its fall-back notice,
 * then no-records or too-few in red and per-file warnings for files without
 * records under the source.
 */
export function RecordSourceBar(props: RecordSourceBarProps) {
  const { t } = useTranslation("taskNew");
  const sourceId = useId();
  const messageId = useId();
  const noteId = useId();
  const { sourceNote = null } = props;
  const describedBy = [
    ...(sourceNote === null ? [] : [noteId]),
    ...(props.message === null ? [] : [messageId]),
  ].join(" ");
  const { candidates, current, message, listTitleOptions, listTitle } = props;
  const currentLabel = candidates.find((candidate) => candidate.key === current);

  return (
    <div
      data-testid="record-source-bar"
      className="flex flex-col gap-(--space-sm) rounded-md border border-border bg-surface-subtle p-(--space-md) text-(length:--text-caption)"
    >
      <div className="flex flex-wrap items-center gap-(--space-sm)">
        <Database aria-hidden="true" className="size-4 text-muted-foreground" />
        <label htmlFor={sourceId} className="font-medium text-foreground">
          {t("fieldPreview.source.label")}
        </label>
        {candidates.length > 0 ? (
          <NativeSelect
            id={sourceId}
            value={current ?? ""}
            disabled={sourceNote !== null || candidates.length < 2}
            aria-describedby={describedBy === "" ? undefined : describedBy}
            wrapperClassName="max-w-full"
            onChange={(event) => {
              props.onSourceChange(event.target.value);
            }}
          >
            {candidates.map((candidate) => (
              <option key={candidate.key} value={candidate.key}>
                {t("fieldPreview.source.option", {
                  path: sourceLabel(candidate.path),
                  n: candidate.count,
                })}
              </option>
            ))}
          </NativeSelect>
        ) : null}
        {candidates.length > 1 ? (
          <span className="text-muted-foreground">
            {t("fieldPreview.source.candidates", { n: candidates.length })}
          </span>
        ) : null}
      </div>
      {sourceNote === null ? null : (
        <p id={noteId} className="text-(length:--text-label) text-muted-foreground">
          {sourceNote}
        </p>
      )}
      {listTitleOptions === null ? null : (
        <ListTitleRow
          options={listTitleOptions}
          listTitle={listTitle}
          onChange={props.onListTitleChange}
        />
      )}
      {message === null ? null : (
        <FieldError id={messageId} testId="record-source-error" show>
          {message}
        </FieldError>
      )}
      {currentLabel === undefined
        ? null
        : props.filesWithoutRecords.map((name) => (
            <p key={name} className="text-warning">
              {t("fieldPreview.source.unavailable", { name, path: sourceLabel(currentLabel.path) })}
            </p>
          ))}
    </div>
  );
}
