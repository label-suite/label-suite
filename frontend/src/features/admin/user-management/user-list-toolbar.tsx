import { UserPlus } from "lucide-react";
import { useTranslation } from "react-i18next";

import {
  ManagedUserDataRole,
  type ManagedUserDataStatus,
} from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import {
  ListToolbar,
  ListToolbarActions,
  ListToolbarSearch,
  NativeSelect,
} from "@/components/ui/list-toolbar";
import type { KeywordComposition } from "@/lib/use-keyword-box";

const ROLE_VALUES: readonly ManagedUserDataRole[] = Object.values(ManagedUserDataRole);
/**
 * The status options in their fixed order, 啟用, 停用, 已刪除 (account-deletion
 * ui-design §元件樹 狀態篩選), not the generated enum's order.
 */
const STATUS_VALUES = [
  "active",
  "inactive",
  "deleted",
] as const satisfies readonly ManagedUserDataStatus[];

/** Props of {@link UserListToolbar}. */
export interface UserListToolbarProps {
  /** The search box's text as typed; the list hook applies it after a pause. */
  text: string;
  /** The applied role filter, or null for every role. */
  role: ManagedUserDataRole | null;
  /** The applied status filter, or null for every status. */
  status: ManagedUserDataStatus | null;
  /** Takes what the search box now shows. */
  onTextChange: (text: string) => void;
  /** The input method's events of the search box. */
  composition: KeywordComposition;
  /** Applies a role filter. */
  onRoleChange: (role: ManagedUserDataRole | null) => void;
  /** Applies a status filter. */
  onStatusChange: (status: ManagedUserDataStatus | null) => void;
  /** Opens the 「新增使用者」 dialog. */
  onAdd: () => void;
}

/**
 * The search and filter row (user-management ui-design §元件樹 UserListToolbar):
 * the keyword box, the role and status selects showing screen words (E-6), and
 * 「新增使用者」 at the right end. The box's text is held by the list
 * parameters hook, which applies it after a short pause and writes it with
 * every other change, so the box and the filters never disagree.
 */
export function UserListToolbar(props: UserListToolbarProps) {
  const { t } = useTranslation("admin");

  return (
    <ListToolbar>
      <ListToolbarSearch
        aria-label={t("toolbar.search")}
        placeholder={t("toolbar.searchPlaceholder")}
        value={props.text}
        onChange={(event) => {
          props.onTextChange(event.target.value);
        }}
        {...props.composition}
      />
      <NativeSelect
        aria-label={t("toolbar.roleFilter")}
        value={props.role ?? ""}
        onChange={(event) => {
          props.onRoleChange(ROLE_VALUES.find((value) => value === event.target.value) ?? null);
        }}
      >
        <option value="">{t("toolbar.allRoles")}</option>
        {ROLE_VALUES.map((value) => (
          <option key={value} value={value}>
            {t(`roles.${value}`)}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label={t("toolbar.statusFilter")}
        value={props.status ?? ""}
        onChange={(event) => {
          props.onStatusChange(STATUS_VALUES.find((value) => value === event.target.value) ?? null);
        }}
      >
        <option value="">{t("toolbar.allStatuses")}</option>
        {STATUS_VALUES.map((value) => (
          <option key={value} value={value}>
            {t(`statuses.${value}`)}
          </option>
        ))}
      </NativeSelect>
      <ListToolbarActions>
        <Button type="button" variant="cta" onClick={props.onAdd}>
          <UserPlus aria-hidden="true" />
          {t("toolbar.add")}
        </Button>
      </ListToolbarActions>
    </ListToolbar>
  );
}
