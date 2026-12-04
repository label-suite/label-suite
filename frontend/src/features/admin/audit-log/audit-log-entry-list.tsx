import { useTranslation } from "react-i18next";

import type {
  AccountChangeData,
  AccountChangeDataAction,
  AccountChangeFieldData,
} from "@/api/generated/label-suite.schemas";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { formatLocalDateTime } from "@/lib/date";

/** The badge colour of each kind of change (ui-design §design token 對應 異動操作類型徽章). */
const ACTION_BADGES = {
  created: "success",
  activated: "success",
  updated: "info",
  setupMailResent: "info",
  deactivated: "error",
  roleChanged: "role",
} as const satisfies Record<AccountChangeDataAction, BadgeVariant>;

/** Props of {@link AuditLogEntryList}. */
export interface AuditLogEntryListProps {
  /** The account's changes, newest first. */
  entries: readonly AccountChangeData[];
}

/**
 * One account's recorded changes (user-management ui-design §元件樹
 * AuditLogEntryList; spec 06-01 §異動紀錄): per change the time in the
 * device's time zone (S57), the kind as a badge (AL-01..AL-06), who did it
 * (AL-07, AL-08) and what changed in screen words (AL-09..AL-15), never a raw
 * field name or enum value. The records carry no link or token (S52, S54).
 */
export function AuditLogEntryList({ entries }: AuditLogEntryListProps) {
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
              {formatLocalDateTime(entry.occurredAt)}
            </time>
            <Badge variant={ACTION_BADGES[entry.action]}>
              {t(`audit.actions.${entry.action}`)}
            </Badge>
          </div>
          <p className="mb-1.5 text-[13px] text-muted-foreground">
            {t("audit.actor", {
              name: entry.actor === null ? t("audit.system") : entry.actor.name,
            })}
          </p>
          <ChangeLines entry={entry} />
        </li>
      ))}
    </ul>
  );
}

/** Props of {@link ChangeLines}. */
interface ChangeLinesProps {
  /** The change whose fields are listed. */
  entry: AccountChangeData;
}

/** The difference box: one line per changed field, or the resend sentence. */
function ChangeLines({ entry }: ChangeLinesProps) {
  const { t: translate } = useTranslation("admin");
  const t: Translate = (key, values) => translate(key, { ...values });
  const lines =
    entry.action === "setupMailResent"
      ? [t("audit.resent")]
      : entry.changes.map((change) => changeLine(change, t));
  if (lines.length === 0) return null;

  return (
    <div className="rounded-sm border border-muted bg-surface-subtle px-2.5 py-1.5 font-mono text-(length:--text-label) break-all whitespace-pre-wrap text-foreground">
      {lines.map((line, index) => (
        // A field appears at most once per change, so the position is stable.
        <p key={index}>{line}</p>
      ))}
    </div>
  );
}

/** Translates an `admin` key with interpolation values. */
type Translate = (key: string, values?: Readonly<Record<string, string>>) => string;

/** A value in screen words: roles and statuses translated, names and Emails as they are. */
function screenValue(change: AccountChangeFieldData, value: string, t: Translate): string {
  if (change.field === "role") return t(`roles.${value}`);
  if (change.field === "status") return t(`statuses.${value}`);
  return value;
}

/** One line: 「欄位：改前 → 改後」, or 「欄位：值」 when there was no value before (AL-13, AL-14). */
function changeLine(change: AccountChangeFieldData, t: Translate): string {
  const field = t(`audit.fields.${change.field}`);
  const after = change.after === null ? "" : screenValue(change, change.after, t);
  if (change.before === null) {
    return t("audit.value", { field, value: after });
  }
  return t("audit.change", { field, before: screenValue(change, change.before, t), after });
}
