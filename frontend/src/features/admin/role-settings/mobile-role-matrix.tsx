import { useId } from "react";
import { useTranslation } from "react-i18next";

import type {
  PermissionKeyData,
  RoleMatrixData,
  RoleMatrixRoleData,
} from "@/api/generated/label-suite.schemas";
import { ContentTabButton, ContentTabs } from "@/components/ui/content-tabs";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

import { FixedLock } from "./fixed-lock";
import { cellId, cellsOf, isReadOnlyNote, type CellId, type CellValues } from "./matrix-cells";
import { permissionDescriptionKey, sectionTitleKey } from "./matrix-labels";
import { MobileRolePicker } from "./mobile-role-picker";

/** Which layer and which role the phone shows. */
export interface MobileSelection {
  /** The chosen layer. */
  layer: RoleMatrixRoleData["layer"];
  /** The chosen role, one of that layer. */
  role: RoleMatrixRoleData["key"];
}

/** Props of {@link MobileRoleMatrix}. */
export interface MobileRoleMatrixProps {
  /** The saved matrix: its roles, keys and cells, already in display order. */
  matrix: RoleMatrixData;
  /** The value of every cell on screen (the same draft the table uses). */
  values: CellValues;
  /** The non-fixed switches can be changed now. */
  editable: boolean;
  /** The cells the last refused save named. */
  invalid: ReadonlySet<CellId>;
  /** The layer and role shown. */
  selection: MobileSelection;
  /** Shows another layer or role. */
  onSelect: (selection: MobileSelection) => void;
  /** Called when a switch is changed. */
  onChange: (id: CellId, allowed: boolean) => void;
}

/**
 * The matrix below 768px (role-settings ui-design §元件樹 MobileRoleMatrix,
 * §版面與控制項對照「手機分段」; spec 06-02 §不同螢幕寬度的呈現 第 2 條, Q16):
 * no table. First 系統角色 or 任務角色 (the button type of Content Tabs), then one
 * role of that layer, then per section a card of that role's switches; keys
 * of the other layer do not appear. A fixed cell is a locked switch with the
 * lock on a muted row; an invalid cell is outlined only under its own role.
 * Changing the layer goes back to its first role. It reads and writes the
 * same draft as the table, so crossing 768px keeps every change.
 */
export function MobileRoleMatrix(props: MobileRoleMatrixProps) {
  const { t } = useTranslation("admin");
  const { matrix, selection, onSelect } = props;
  const layers = ["system", "task"] as const;
  const firstOf = (layer: MobileSelection["layer"]) =>
    matrix.roles.find((role) => role.layer === layer)?.key ?? selection.role;
  const keys = matrix.keys.filter((key) => key.layer === selection.layer);
  const sections = [...new Set(keys.map((key) => key.section))];

  return (
    <div className="flex flex-col gap-(--space-md)">
      <ContentTabs kind="buttons" aria-label={t("roleSettings.mobile.layers")}>
        {layers.map((layer) => (
          <ContentTabButton
            key={layer}
            active={layer === selection.layer}
            onClick={() => {
              if (layer !== selection.layer) onSelect({ layer, role: firstOf(layer) });
            }}
          >
            {t(`roleSettings.mobile.${layer}`)}
          </ContentTabButton>
        ))}
      </ContentTabs>
      <MobileRolePicker
        roles={matrix.roles.filter((role) => role.layer === selection.layer)}
        current={selection.role}
        onSelect={(role) => {
          onSelect({ ...selection, role });
        }}
      />
      {sections.map((section) => (
        <ModuleCard
          key={section}
          section={section}
          keys={keys.filter((key) => key.section === section)}
          {...props}
        />
      ))}
    </div>
  );
}

/** Props of {@link ModuleCard}. */
interface ModuleCardProps extends MobileRoleMatrixProps {
  /** The section of this card. */
  section: PermissionKeyData["section"];
  /** Its keys of the chosen layer. */
  keys: readonly PermissionKeyData[];
}

/** One section's card: its title, then a row per key. */
function ModuleCard({ section, keys, ...props }: ModuleCardProps) {
  const { t } = useTranslation("admin");
  const titleId = useId();

  return (
    <section aria-labelledby={titleId} className="rounded-lg border border-border bg-card">
      <h3
        id={titleId}
        className="border-b border-border px-(--space-md) py-(--space-sm) text-(length:--text-meta) font-semibold text-accent-foreground"
      >
        {t(sectionTitleKey(section))}
      </h3>
      {keys.map((key) => (
        <PermissionRow key={key.key} permission={key} {...props} />
      ))}
    </section>
  );
}

/** Props of {@link PermissionRow}. */
interface PermissionRowProps extends MobileRoleMatrixProps {
  /** The key of this row. */
  permission: PermissionKeyData;
}

/** One key for the chosen role: its description on the left, the switch on the right. */
function PermissionRow({
  permission,
  matrix,
  values,
  editable,
  invalid,
  selection,
  onChange,
}: PermissionRowProps) {
  const { t } = useTranslation("admin");
  const messageId = useId();
  const id = cellId(selection.role, permission.key);
  const cell = cellsOf(matrix).get(id);
  if (cell === undefined) return null;
  const descriptionKey = permissionDescriptionKey(permission.key);
  const description = descriptionKey === null ? "" : t(descriptionKey);
  const allowed = values.get(id) ?? cell.allowed;
  const bad = invalid.has(id);

  return (
    <div
      data-row=""
      data-locked={cell.fixed ? "" : undefined}
      data-invalid={bad ? "true" : undefined}
      className={cn(
        "flex min-h-12 items-center justify-between gap-(--space-md) border-b border-muted px-(--space-md) py-(--space-sm) text-(length:--text-caption) leading-normal last:border-b-0",
        cell.fixed && "bg-surface-subtle",
        bad && "bg-error-bg outline-2 -outline-offset-2 outline-error",
      )}
    >
      <div className="min-w-0 flex-1">
        <span>{description}</span>
        {isReadOnlyNote(values, selection.role, permission.key) ? (
          <span className="block text-(length:--text-label) text-muted-foreground">
            {t("roleSettings.matrix.readOnly")}
          </span>
        ) : null}
        {bad ? (
          <span id={messageId} className="block text-(length:--text-label) text-error">
            {t("roleSettings.matrix.invalid")}
          </span>
        ) : null}
      </div>
      <span className="inline-flex shrink-0 items-center gap-1.5">
        <Switch
          aria-label={description}
          checked={allowed}
          disabled={cell.fixed || !editable}
          aria-invalid={bad ? true : undefined}
          aria-describedby={bad ? messageId : undefined}
          onCheckedChange={(checked) => {
            onChange(id, checked);
          }}
        />
        {cell.fixed ? <FixedLock allowed={allowed} /> : null}
      </span>
    </div>
  );
}
