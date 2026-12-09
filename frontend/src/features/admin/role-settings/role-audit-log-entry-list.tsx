import { useTranslation } from "react-i18next";

import type {
  RoleMatrixCellChangeData,
  RoleMatrixChangeData,
} from "@/api/generated/label-suite.schemas";
import { Badge } from "@/components/ui/badge";
import { formatLocalDateTime } from "@/lib/date";

import { accountLabel } from "../deleted-user-label";

/** The drawer's time zone: Taipei, whatever the device reports (spec 06-02 Q29). */
const TAIPEI = "Asia/Taipei";

/** Props of {@link RoleAuditLogEntryList}. */
export interface RoleAuditLogEntryListProps {
  /** The recorded saves, newest first, each id once. */
  entries: readonly RoleMatrixChangeData[];
}

/**
 * The recorded saves (role-settings ui-design §元件樹 RoleAuditLogEntryList,
 * §文案「操作紀錄抽屜」; spec 06-02 §操作紀錄抽屜): per save the Taipei time as
 * `YYYY-MM-DD HH:mm`, the 權限更新 badge, 「操作者：」 with the actor's name in
 * bold, 「已刪除的使用者 #短碼」 once deleted (Q28) and 「—」 when the account
 * cannot be found, and one monospace line per changed cell in raw values,
 * never translated: `role · key  OFF → ON`.
 */
export function RoleAuditLogEntryList({ entries }: RoleAuditLogEntryListProps) {
  const { t } = useTranslation("admin");

  return (
    <ul role="list" className="flex flex-col gap-3">
      {entries.map((entry) => (
        <li
          key={entry.id}
          role="listitem"
          className="rounded-lg border border-border bg-card p-(--space-md)"
        >
          <div className="mb-2 flex items-center justify-between gap-(--space-sm)">
            <time
              dateTime={entry.occurredAt}
              className="shrink-0 font-mono text-(length:--text-label) text-muted-foreground"
            >
              {formatLocalDateTime(entry.occurredAt, TAIPEI)}
            </time>
            <Badge variant="role">{t("roleSettings.history.action")}</Badge>
          </div>
          <p className="mb-1.5 text-(length:--text-meta) text-muted-foreground">
            {t("roleSettings.history.actor")}
            <strong className="font-semibold text-foreground">
              {entry.actor === null
                ? t("roleSettings.history.unknownActor")
                : accountLabel(entry.actor, t)}
            </strong>
          </p>
          <div className="rounded-sm border border-muted bg-surface-subtle px-2.5 py-1.5 font-mono text-(length:--text-label) break-all whitespace-pre-wrap text-foreground">
            {entry.cells.map((cell) => (
              <p key={`${cell.roleKey}|${cell.permissionKey}`}>{changeLine(cell)}</p>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** One changed cell as `role · key  OFF → ON`, raw values only. */
function changeLine({ roleKey, permissionKey, before, after }: RoleMatrixCellChangeData): string {
  const state = (allowed: boolean) => (allowed ? "ON" : "OFF");
  return `${roleKey} · ${permissionKey}  ${state(before)} → ${state(after)}`;
}
