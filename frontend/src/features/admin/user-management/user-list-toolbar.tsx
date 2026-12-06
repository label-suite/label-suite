import { useEffect, useState } from "react";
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

/** How long the keyword waits after the last keystroke before it is applied. */
export const SEARCH_DELAY_MS = 300;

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
  /** The applied keyword (from the URL). */
  q: string;
  /** The applied role filter, or null for every role. */
  role: ManagedUserDataRole | null;
  /** The applied status filter, or null for every status. */
  status: ManagedUserDataStatus | null;
  /** Applies a new keyword, trimmed. */
  onQueryChange: (q: string) => void;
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
 * 「新增使用者」 at the right end. The box shows what is typed and applies it
 * after a short pause; a keyword changed from outside (clearing the filters,
 * going back) replaces what the box shows.
 */
export function UserListToolbar(props: UserListToolbarProps) {
  const { q, onQueryChange } = props;
  const { t } = useTranslation("admin");
  const [text, setText] = useState(q);
  const [applied, setApplied] = useState(q);

  // A keyword changed from outside replaces the box's text (React's "adjust
  // state on a prop change" pattern, without an effect).
  if (q !== applied) {
    setApplied(q);
    setText(q);
  }

  useEffect(() => {
    const keyword = text.trim();
    if (keyword === applied) return;
    const timer = window.setTimeout(() => {
      setApplied(keyword);
      onQueryChange(keyword);
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [text, applied, onQueryChange]);

  return (
    <ListToolbar>
      <ListToolbarSearch
        aria-label={t("toolbar.search")}
        placeholder={t("toolbar.searchPlaceholder")}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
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
        <Button type="button" onClick={props.onAdd}>
          <UserPlus aria-hidden="true" />
          {t("toolbar.add")}
        </Button>
      </ListToolbarActions>
    </ListToolbar>
  );
}
