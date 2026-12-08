import { Ban } from "lucide-react";
import { useTranslation } from "react-i18next";

import type {
  PermissionKeyData,
  RoleMatrixData,
  RoleMatrixRoleData,
} from "@/api/generated/label-suite.schemas";
import { Badge } from "@/components/ui/badge";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import { cn } from "@/lib/utils";

import { cellId, cellsOf, isReadOnlyNote, type CellId, type CellValues } from "./matrix-cells";
import { MatrixCell } from "./matrix-cell";
import { permissionDescriptionKey, roleNameKey, sectionTitleKey } from "./matrix-labels";

/** Props of {@link PermissionMatrixTable}. */
export interface PermissionMatrixTableProps {
  /** The id of the visible 角色權限矩陣 heading that names the table. */
  titleId: string;
  /** The saved matrix: its roles, keys and cells, already in display order. */
  matrix: RoleMatrixData;
  /** The value of every cell on screen (the draft while editing). */
  values: CellValues;
  /** The non-fixed checkboxes can be changed now. */
  editable: boolean;
  /** The cells the last refused save named. */
  invalid: ReadonlySet<CellId>;
  /** Called when a checkbox is changed. */
  onChange: (id: CellId, allowed: boolean) => void;
}

/** The keys of one section, in the order they came. */
interface SectionGroup {
  section: PermissionKeyData["section"];
  keys: PermissionKeyData[];
}

/** Groups `keys` into consecutive sections, keeping the backend's order (design D5). */
function sectionsOf(keys: readonly PermissionKeyData[]): SectionGroup[] {
  const groups: SectionGroup[] = [];
  for (const key of keys) {
    const last = groups.at(-1);
    if (last?.section === key.section) last.keys.push(key);
    else groups.push({ section: key.section, keys: [key] });
  }
  return groups;
}

const HEAD = "px-(--space-md) py-2 text-[11px] font-bold tracking-[0.06em] uppercase";

/**
 * The matrix as a table, from 768px (role-settings ui-design §元件樹
 * PermissionMatrixTable, §版面與控制項對照「完整表格」「緊湊表格」; spec 06-02
 * §兩層授權模型, §適用格): 功能權限 spanning two header rows, the 系統角色 and
 * 任務角色 groups over their role columns, six section rows, and per key its
 * description and one cell per role. A cross-layer cell has no checkbox:
 * 需任務角色 under a system role, — under a task role (Q4). From 1280px the
 * table keeps its natural width and scrolls sideways with the first column
 * fixed; from 768 to 1279 (this page's own `xl:` breakpoint, E-1) columns are
 * fixed, 功能權限 takes 34%, and headers and badges wrap, the badge without its
 * icon. Everything is drawn in the order the backend sends (design D5).
 */
export function PermissionMatrixTable(props: PermissionMatrixTableProps) {
  const { roles } = props.matrix;

  return (
    <DataTable
      labelledBy={props.titleId}
      containerClassName="rounded-lg border border-border bg-card"
      className="min-w-0 table-fixed text-(length:--text-meta) whitespace-normal xl:min-w-195 xl:table-auto"
    >
      <MatrixHeader roles={roles} />
      <DataTableBody className="[&>tr:hover]:bg-accent">
        {sectionsOf(props.matrix.keys).map((group) => (
          <SectionRows key={group.section} group={group} {...props} />
        ))}
      </DataTableBody>
    </DataTable>
  );
}

/** Props of {@link MatrixHeader}. */
interface MatrixHeaderProps {
  /** The role columns, in order. */
  roles: readonly RoleMatrixRoleData[];
}

/** The two header rows: 功能權限 with the two role groups, then the role names. */
function MatrixHeader({ roles }: MatrixHeaderProps) {
  const { t } = useTranslation("admin");
  const system = roles.filter((role) => role.layer === "system");
  const task = roles.filter((role) => role.layer === "task");

  return (
    <DataTableHeader className="bg-card">
      <tr>
        <DataTableHead
          rowSpan={2}
          className={cn(
            HEAD,
            "z-10 w-[34%] border-r bg-card text-left text-muted-foreground xl:sticky xl:left-0 xl:w-auto xl:min-w-62.5",
          )}
        >
          {t("roleSettings.matrix.permission")}
        </DataTableHead>
        <DataTableHead
          colSpan={system.length}
          scope="colgroup"
          className={cn(
            HEAD,
            "border-r border-b-2 border-b-ring bg-accent text-center text-accent-foreground max-xl:px-(--space-xs)",
          )}
        >
          {t("roleSettings.matrix.systemRoles")}
        </DataTableHead>
        <DataTableHead
          colSpan={task.length}
          scope="colgroup"
          className={cn(
            HEAD,
            "border-b-2 border-b-task-role bg-task-role-bg text-center text-task-role max-xl:px-(--space-xs)",
          )}
        >
          {t("roleSettings.matrix.taskRoles")}
        </DataTableHead>
      </tr>
      <tr>
        {roles.map((role, index) => (
          <DataTableHead
            key={role.key}
            className={cn(
              "border-r px-(--space-md) py-2 text-center text-(length:--text-label) font-semibold tracking-normal normal-case xl:whitespace-nowrap",
              "whitespace-normal max-xl:px-(--space-xs)",
              role.layer === "system"
                ? "bg-accent text-accent-foreground"
                : "bg-task-role-bg text-task-role",
              index === system.length - 1 && "border-r-2",
              index === roles.length - 1 && "border-r-0",
            )}
          >
            {t(roleNameKey(role.key))}
          </DataTableHead>
        ))}
      </tr>
    </DataTableHeader>
  );
}

/** Props of {@link SectionRows}. */
interface SectionRowsProps extends PermissionMatrixTableProps {
  /** The section and its keys. */
  group: SectionGroup;
}

/** One section: its title row, then one row per key. */
function SectionRows({ group, ...props }: SectionRowsProps) {
  const { t } = useTranslation("admin");

  return (
    <>
      <tr data-section-row="">
        <DataTableCell
          colSpan={props.matrix.roles.length + 1}
          className="border-t-2 border-b border-border bg-surface-subtle px-(--space-md) py-1.5 text-[11px] font-bold tracking-[0.05em] text-muted-foreground uppercase"
        >
          {t(sectionTitleKey(group.section))}
        </DataTableCell>
      </tr>
      {group.keys.map((key) => (
        <KeyRow key={key.key} permission={key} {...props} />
      ))}
    </>
  );
}

/** Props of {@link KeyRow}. */
interface KeyRowProps extends PermissionMatrixTableProps {
  /** The permission key of this row. */
  permission: PermissionKeyData;
}

/** One key: its description, then a cell per role column. */
function KeyRow({ permission, matrix, values, editable, invalid, onChange }: KeyRowProps) {
  const { t } = useTranslation("admin");
  const cells = cellsOf(matrix);
  const descriptionKey = permissionDescriptionKey(permission.key);
  const description = descriptionKey === null ? "" : t(descriptionKey);
  const systemCount = matrix.roles.filter((role) => role.layer === "system").length;

  return (
    <DataTableRow className="border-border">
      <DataTableHead
        scope="row"
        className="z-5 border-r bg-card px-(--space-md) py-(--space-sm) text-left text-(length:--text-meta) leading-normal font-normal tracking-normal whitespace-normal text-foreground normal-case xl:sticky xl:left-0"
      >
        {description}
      </DataTableHead>
      {matrix.roles.map((role, index) => {
        const position = {
          groupEnd: index === systemCount - 1,
          last: index === matrix.roles.length - 1,
        };
        if (role.layer !== permission.layer) {
          return (
            <CrossLayerCell key={role.key} taskKey={permission.layer === "task"} {...position} />
          );
        }
        const id = cellId(role.key, permission.key);
        const cell = cells.get(id);
        if (cell === undefined)
          return <CrossLayerCell key={role.key} taskKey={false} {...position} />;
        return (
          <MatrixCell
            key={role.key}
            label={t("roleSettings.matrix.cell", {
              role: t(roleNameKey(role.key)),
              permission: description,
            })}
            layer={role.layer}
            allowed={values.get(id) ?? cell.allowed}
            fixed={cell.fixed}
            adminSection={permission.section === "admin"}
            editable={editable}
            invalid={invalid.has(id)}
            readOnly={isReadOnlyNote(values, role.key, permission.key)}
            onChange={(allowed) => {
              onChange(id, allowed);
            }}
            {...position}
          />
        );
      })}
    </DataTableRow>
  );
}

/** Props of {@link CrossLayerCell}. */
interface CrossLayerCellProps {
  /** A task key under a system role: the badge; otherwise the dash. */
  taskKey: boolean;
  /** The column ends the system role group. */
  groupEnd: boolean;
  /** The column is the last one. */
  last: boolean;
}

/** A cell of the other layer: never stored, never a checkbox (spec 06-02 §適用格 第 4 條, Q26). */
function CrossLayerCell({ taskKey, groupEnd, last }: CrossLayerCellProps) {
  const { t } = useTranslation("admin");

  return (
    <DataTableCell
      className={cn(
        "border-r border-border p-(--space-sm) text-center max-xl:px-(--space-xs)",
        taskKey ? "bg-ring/2.5" : "text-(length:--text-body) text-muted-foreground",
        groupEnd && "border-r-2",
        last && "border-r-0",
      )}
    >
      {taskKey ? (
        <Badge
          variant="warning"
          className="font-bold max-xl:px-1.5 max-xl:leading-tight max-xl:whitespace-normal"
        >
          <Ban aria-hidden="true" className="max-xl:hidden" />
          {t("roleSettings.matrix.taskRoleRequired")}
        </Badge>
      ) : (
        "—"
      )}
    </DataTableCell>
  );
}
