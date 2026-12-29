import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { ListToolbar, ListToolbarSearch, NativeSelect } from "@/components/ui/list-toolbar";
import { SEARCH_MAX_LENGTH } from "@/lib/annotation-address";
import type { KeywordComposition } from "@/lib/use-keyword-box";
import { cn } from "@/lib/utils";

/** One status the filter offers. */
export interface StatusOption<Status extends string> {
  /** The value in the address. */
  value: Status;
  /** Its word in the interface language. */
  label: string;
}

/** Props of {@link AnnotationToolbar}. */
export interface AnnotationToolbarProps<Status extends string> {
  /** The statuses to choose from, in their order. */
  statuses: readonly StatusOption<Status>[];
  /** The words of the first option, which takes every status. */
  allStatuses: string;
  /** What a screen reader calls the filter. */
  statusLabel: string;
  /** What a screen reader calls the search box: what it compares with. */
  searchLabel: string;
  /** The applied status, or null for every status. */
  status: Status | null;
  /** The search box's text as typed. */
  text: string;
  /** The input method's events of the search box. */
  composition: KeywordComposition;
  /** 「清除篩選」 shows. */
  showClear: boolean;
  /** Applies a status. */
  onStatusChange: (status: Status | null) => void;
  /** Takes what the search box now shows. */
  onTextChange: (text: string) => void;
  /** Clears the status and the search. */
  onClear: () => void;
}

/**
 * The filter row above the list (annotator-list-view ui-design §篩選列): the
 * status, 「清除篩選」 and the search box. Without a condition 「清除篩選」 keeps
 * its place on a desktop but cannot be seen or focused, and takes no height on
 * a phone, as on the task list. It is applied while typing, so there is no
 * button to search.
 */
export function AnnotationToolbar<Status extends string>(props: AnnotationToolbarProps<Status>) {
  const { t } = useTranslation("annotationList");
  const { statuses, showClear } = props;

  return (
    <ListToolbar role="search" aria-label={t("toolbar.label")} data-testid="annotation-toolbar">
      <NativeSelect
        aria-label={props.statusLabel}
        wrapperClassName="w-full md:w-auto md:min-w-45"
        value={props.status ?? ""}
        onChange={(event) => {
          const chosen = statuses.find(({ value }) => value === event.target.value);
          props.onStatusChange(chosen?.value ?? null);
        }}
      >
        <option value="">{props.allStatuses}</option>
        {statuses.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </NativeSelect>
      <Button
        type="button"
        variant="outline"
        className={cn("self-start md:self-auto", showClear ? null : "max-md:hidden md:invisible")}
        aria-hidden={showClear ? undefined : true}
        tabIndex={showClear ? undefined : -1}
        onClick={props.onClear}
      >
        <X aria-hidden="true" />
        {t("empty.clear")}
      </Button>
      <ListToolbarSearch
        aria-label={props.searchLabel}
        placeholder={t("toolbar.searchPlaceholder")}
        maxLength={SEARCH_MAX_LENGTH}
        value={props.text}
        wrapperClassName="md:max-w-70"
        onChange={(event) => {
          props.onTextChange(event.target.value);
        }}
        {...props.composition}
      />
    </ListToolbar>
  );
}
