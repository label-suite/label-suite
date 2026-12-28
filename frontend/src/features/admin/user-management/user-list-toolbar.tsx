import { UserPlus } from "lucide-react";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import {
  ManagedUserDataRole,
  type ManagedUserDataStatus,
} from "@/api/generated/label-suite.schemas";
import { SingleFilter } from "@/components/list-controls/single-filter";
import { SortMenu } from "@/components/list-controls/sort-menu";
import { Button } from "@/components/ui/button";
import { ListToolbar, ListToolbarClear, ListToolbarSearch } from "@/components/ui/list-toolbar";
import type { KeywordComposition } from "@/lib/use-keyword-box";

const ROLE_VALUES: readonly ManagedUserDataRole[] = Object.values(ManagedUserDataRole);
/**
 * The status options in their fixed order, 啟用, 停用, 已刪除 (account-deletion
 * ui-design §元件樹), not the generated enum's order.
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
  /** The applied status filter, or null for the active and the disabled accounts. */
  status: ManagedUserDataStatus | null;
  /** Takes what the search box now shows. */
  onTextChange: (text: string) => void;
  /** The input method's events of the search box. */
  composition: KeywordComposition;
  /** Applies a role filter. */
  onRoleChange: (role: ManagedUserDataRole | null) => void;
  /** Applies a status filter. */
  onStatusChange: (status: ManagedUserDataStatus | null) => void;
  /** The box shows a keyword or a filter is set: 「清除篩選」 is there. */
  showClear: boolean;
  /** Clears the keyword and both filters. */
  onClear: () => void;
  /** The search box, where the focus goes after clearing. */
  searchRef: Ref<HTMLInputElement>;
  /** Opens the 「新增使用者」 dialog. */
  onAdd: () => void;
}

/**
 * The search and filter row (user-list-controls ui-design §元件樹, §版面與控制項
 * 對照): the role and status filters named by their columns, the phone's sort
 * button, 「清除篩選」 while there is a condition, and at the right end the
 * search box and 「新增使用者」. The button stands in the row itself, so on a phone it can share
 * a line. The box's text is held by the list parameters hook, which applies it
 * after a short pause and writes it with every other change, so the box and the
 * filters never disagree.
 */
export function UserListToolbar(props: UserListToolbarProps) {
  const { t } = useTranslation("admin");

  return (
    <ListToolbar layout="filters">
      <SingleFilter
        label={t("table.role")}
        options={ROLE_VALUES.map((value) => ({ value, label: t(`roles.${value}`) }))}
        value={props.role}
        onChange={props.onRoleChange}
      />
      <SingleFilter
        label={t("table.status")}
        options={STATUS_VALUES.map((value) => ({ value, label: t(`statuses.${value}`) }))}
        value={props.status}
        onChange={props.onStatusChange}
      />
      <SortMenu />
      {props.showClear ? (
        <ListToolbarClear onClick={props.onClear}>{t("empty.clear")}</ListToolbarClear>
      ) : null}
      <ListToolbarSearch
        ref={props.searchRef}
        aria-label={t("toolbar.search")}
        placeholder={t("toolbar.searchPlaceholder")}
        value={props.text}
        onChange={(event) => {
          props.onTextChange(event.target.value);
        }}
        {...props.composition}
      />
      <Button type="button" variant="cta" onClick={props.onAdd}>
        <UserPlus aria-hidden="true" />
        {t("toolbar.add")}
      </Button>
    </ListToolbar>
  );
}
