import { useEffect, useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type {
  GetTaskMemberSearchTaskRole,
  TaskMemberSearchItemData,
} from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/list-toolbar";
import { Skeleton } from "@/components/ui/skeleton";
import type { ToastNotice } from "@/components/ui/toast";

import type { MemberActions } from "./use-member-actions";
import {
  ADDABLE_ROLES,
  SEARCH_MAX_LENGTH,
  useMemberSearch,
  type MemberSearchState,
} from "./use-member-search";

const COLUMNS = ["account", "name", "email", "taskCount", "actions"] as const;
const TABLE =
  "min-w-90 whitespace-normal md:min-w-160 md:whitespace-nowrap [&_td]:px-(--space-md) [&_th]:px-(--space-md)";

/** Props of {@link MemberSearchEntry}. */
export interface MemberSearchEntryProps {
  /** The task. */
  taskId: string;
  /** The fewest characters a keyword needs (`searchMinLength`). */
  minLength: number;
  /** The member actions. */
  actions: MemberActions;
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
  /** A read or an action found the permission gone. */
  onAccessLoss: () => void;
}

/** Props of {@link ResultRows}. */
interface ResultRowsProps {
  /** What the table shows. */
  state: MemberSearchState;
  /** The fewest characters a keyword needs. */
  minLength: number;
  /** The role the search is for, to name the add buttons. */
  roleName: string;
  /** The account being added, or null. */
  adding: string | null;
  /** 「重試」 after a failure. */
  onRetry: () => void;
  /** 「加入任務」 on a row. */
  onAdd: (item: TaskMemberSearchItemData) => void;
}

/** One row spanning the table: the hint, no match, or the failure. */
function MessageRow({ children }: { children: ReactNode }) {
  return (
    <DataTableRow className="hover:bg-transparent">
      <DataTableCell colSpan={COLUMNS.length} className="px-5 py-10 whitespace-normal">
        {children}
      </DataTableCell>
    </DataTableRow>
  );
}

/** A message row's line: plain centred text, the prototype's `.empty-state-cell` description. */
function MessageText({ children }: { children: ReactNode }) {
  return (
    <p className="mx-auto max-w-[520px] text-center text-(length:--text-caption) text-muted-foreground">
      {children}
    </p>
  );
}

/** The table body for each state of the search (approved screen 8). */
function ResultRows({ state, minLength, roleName, adding, onRetry, onAdd }: ResultRowsProps) {
  const { t } = useTranslation("taskDetail");
  switch (state.kind) {
    case "hint":
      return (
        <MessageRow>
          <MessageText>{t("members.search.hint", { count: minLength })}</MessageText>
        </MessageRow>
      );
    case "loading":
    case "accessLoss":
      return Array.from({ length: 3 }, (_, row) => (
        <DataTableRow key={row} aria-hidden="true">
          {COLUMNS.map((column) => (
            <DataTableCell key={column}>
              <Skeleton className="h-4 w-full" />
            </DataTableCell>
          ))}
        </DataTableRow>
      ));
    case "failed":
      return (
        <MessageRow>
          <div className="flex flex-wrap items-center justify-center gap-(--space-sm) rounded-md border border-dashed border-border bg-surface-subtle p-3.5 text-(length:--text-meta) text-muted-foreground">
            <span>{t("members.search.failed")}</span>
            <Button type="button" variant="neutral-outline" size="xs" onClick={onRetry}>
              {t("members.search.retry")}
            </Button>
          </div>
        </MessageRow>
      );
    case "empty":
      return (
        <MessageRow>
          <MessageText>{t("members.search.empty")}</MessageText>
        </MessageRow>
      );
    case "results":
      return state.items.map((item) => (
        <DataTableRow key={item.userId}>
          <DataTableCell
            muted
            className="font-mono text-(length:--text-label) [overflow-wrap:anywhere]"
          >
            {item.email}
          </DataTableCell>
          <DataTableCell className="font-semibold">{item.name}</DataTableCell>
          <DataTableCell muted className="[overflow-wrap:anywhere]">
            {item.email}
          </DataTableCell>
          <DataTableCell>{item.activeTaskCount}</DataTableCell>
          <DataTableCell>
            <Button
              type="button"
              size="xs"
              loading={adding === item.userId}
              aria-label={t("members.search.addLabel", { role: roleName, name: item.name })}
              onClick={() => {
                onAdd(item);
              }}
            >
              {t("members.search.add")}
            </Button>
          </DataTableCell>
        </DataTableRow>
      ));
  }
}

/** What the hidden status line announces for `state`; empty for nothing. */
function announcement(state: MemberSearchState, t: (key: string) => string): string {
  if (state.kind === "loading") return t("members.search.searching");
  if (state.kind === "empty") return t("members.search.empty");
  return state.kind === "failed" ? t("members.search.failed") : "";
}

/** Props of {@link EntryCard}. */
export interface EntryCardProps {
  /** The h3. */
  title: string;
  /** The line under it. */
  hint: string;
  /** The entry's controls. */
  children: ReactNode;
}

/** One entry of 「加入成員」: its h3, hint line and controls, unframed (prototype `.member-entry-card`). */
export function EntryCard({ title, hint, children }: EntryCardProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-(--space-sm)">
      <h3 id={titleId} className="text-(length:--text-body) font-bold text-foreground">
        {title}
      </h3>
      <p className="text-(length:--text-meta) text-muted-foreground">{hint}</p>
      {children}
    </section>
  );
}

/** Props of {@link RoleSelect}. */
export interface RoleSelectProps {
  /** The role chosen. */
  value: GetTaskMemberSearchTaskRole;
  /** Turns the select off. */
  disabled?: boolean;
  /** Ids of lines that describe it. */
  describedBy?: string;
  /** Called with the role chosen. */
  onChange: (role: GetTaskMemberSearchTaskRole) => void;
}

/**
 * 「要指派的任務角色」: 標記員 or 審核員, full width below 768px. From 768px it
 * is the prototype's `.role-select-inline`: about 130px wide, the short height
 * at 13px, and it shrinks beside the search box only down to its own label.
 */
export function RoleSelect({ value, disabled = false, describedBy, onChange }: RoleSelectProps) {
  const { t } = useTranslation("taskDetail");
  return (
    <NativeSelect
      aria-label={t("members.search.roleLabel")}
      size="sm"
      wrapperClassName="w-full md:w-32"
      className="w-full min-w-max text-(length:--text-meta)"
      value={value}
      disabled={disabled}
      aria-describedby={describedBy}
      onChange={(event) => {
        const next = ADDABLE_ROLES.find((role) => role === event.target.value);
        if (next !== undefined) onChange(next);
      }}
    >
      {ADDABLE_ROLES.map((role) => (
        <option key={role} value={role}>
          {t(`members.roles.${role}`)}
        </option>
      ))}
    </NativeSelect>
  );
}

/** Props of {@link ResultsTable}. */
interface ResultsTableProps extends ResultRowsProps {
  /** The table's accessible name. */
  label: string;
}

/** The five-column result table. */
function ResultsTable({ label, ...rows }: ResultsTableProps) {
  const { t } = useTranslation("taskDetail");
  return (
    <DataTable
      label={label}
      busy={rows.state.kind === "loading"}
      className={TABLE}
      containerClassName="rounded-md border border-border"
    >
      <DataTableHeader>
        <DataTableRow>
          {COLUMNS.map((column) => (
            <DataTableHead key={column}>{t(`members.search.columns.${column}`)}</DataTableHead>
          ))}
        </DataTableRow>
      </DataTableHeader>
      <DataTableBody>
        <ResultRows {...rows} />
      </DataTableBody>
    </DataTable>
  );
}

/**
 * 「搜尋平台成員」 (ui-design §元件樹 MemberSearchEntry, §畫面狀態「搜尋結果表」;
 * spec task-members 「搜尋平台成員的畫面」「從搜尋結果加入成員的畫面」): the
 * search box and the role beside it (stacked below 768px), and the five-column
 * result table whose body is the hint, three skeleton rows, the failure with
 * 「重試」, no match, or the accounts found, each with 「加入任務」. Changes are
 * announced once by a hidden status line.
 */
export function MemberSearchEntry({
  taskId,
  minLength,
  actions,
  notify,
  onAccessLoss,
}: MemberSearchEntryProps) {
  const { t } = useTranslation("taskDetail");
  const search = useMemberSearch(taskId, minLength);
  const [adding, setAdding] = useState<string | null>(null);
  const roleName = t(`members.roles.${search.role}`);
  const lost = search.state.kind === "accessLoss";

  useEffect(() => {
    if (lost) onAccessLoss();
  }, [lost, onAccessLoss]);

  const add = async (item: TaskMemberSearchItemData) => {
    setAdding(item.userId);
    const result = await actions.add(item.userId, search.role);
    setAdding(null);
    if (!result.ok && result.outcome.place === "page") {
      onAccessLoss();
      return;
    }
    notify(
      result.ok
        ? { variant: "success", message: t("members.notices.updated"), placement: "bottom-end" }
        : {
            variant: result.outcome.variant,
            message: t(result.outcome.key, { role: roleName }),
            placement: "bottom-end",
          },
    );
  };

  return (
    <EntryCard title={t("members.search.title")} hint={t("members.search.description")}>
      <div className="flex flex-col gap-(--space-sm) md:flex-row">
        <Input
          type="search"
          className="md:flex-1"
          value={search.keyword}
          maxLength={SEARCH_MAX_LENGTH}
          placeholder={t("members.search.placeholder")}
          aria-label={t("members.search.label")}
          onChange={(event) => {
            search.setKeyword(event.target.value);
          }}
        />
        <RoleSelect value={search.role} onChange={search.setRole} />
      </div>
      <ResultsTable
        label={t("members.search.tableLabel")}
        state={search.state}
        minLength={minLength}
        roleName={roleName}
        adding={adding}
        onRetry={search.retry}
        onAdd={(item) => {
          void add(item);
        }}
      />
      <p role="status" className="sr-only">
        {announcement(search.state, t)}
      </p>
    </EntryCard>
  );
}
