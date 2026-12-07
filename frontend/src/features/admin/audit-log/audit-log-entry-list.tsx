import { Trans, useTranslation } from "react-i18next";

import type {
  AccountChangeData,
  AccountChangeDataAction,
  AccountChangeFieldData,
} from "@/api/generated/label-suite.schemas";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { formatLocalDateTime } from "@/lib/date";

import { accountLabel } from "../deleted-user-label";

/** The badge colour of each kind of change (ui-design §design token 對應 異動操作類型徽章). */
const ACTION_BADGES = {
  created: "success",
  activated: "success",
  updated: "info",
  setupMailResent: "info",
  deactivated: "error",
  deleted: "error",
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
 * A deletion has no difference box, and a deleted actor is named by DL-10
 * (account-deletion ui-design §元件樹 AuditLogEntryList; S74, S76).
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
          <p className="mb-1.5 text-(length:--text-meta) text-muted-foreground">
            {t("audit.actor", {
              name: entry.actor === null ? t("audit.system") : accountLabel(entry.actor, t),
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

/** The difference box: one line per changed field, or the resend sentence; none for a deletion. */
function ChangeLines({ entry }: ChangeLinesProps) {
  const { t } = useTranslation("admin");
  if (entry.action === "deleted") return null;
  if (entry.action !== "setupMailResent" && entry.changes.length === 0) return null;

  return (
    <div className="rounded-sm border border-muted bg-surface-subtle px-2.5 py-1.5 font-mono text-(length:--text-label) break-all whitespace-pre-wrap text-foreground">
      {entry.action === "setupMailResent" ? (
        <p>{t("audit.resent")}</p>
      ) : (
        entry.changes.map((change) => (
          // A field appears at most once per change, so it keys the line.
          <ChangeLine key={change.field} change={change} />
        ))
      )}
    </div>
  );
}

/** Props of {@link ChangeLine}. */
interface ChangeLineProps {
  /** The field change shown on this line. */
  change: AccountChangeFieldData;
}

/**
 * One line: 「欄位：改前 → 改後」, or 「欄位：值」 when there was no value before
 * and none was cleared (AL-13, AL-14). Whether a side was cleared is read from
 * `beforeRemoved` / `afterRemoved`, never guessed from `null` (spec 06-01 Q13).
 * The i18n setup does not escape interpolated values, so every value goes in
 * as a React child through `components`, where React renders it as text
 * (design D9, Hard Rule 9); only the field label, a fixed string, is
 * interpolated.
 */
function ChangeLine({ change }: ChangeLineProps) {
  const { t } = useTranslation("admin");
  const field = t(`audit.fields.${change.field}`);
  const after = <SideValue change={change} value={change.after} removed={change.afterRemoved} />;
  if (change.before === null && !change.beforeRemoved) {
    return (
      <p>
        <Trans t={t} i18nKey="audit.value" values={{ field }} components={{ value: after }} />
      </p>
    );
  }
  return (
    <p>
      <Trans
        t={t}
        i18nKey="audit.change"
        values={{ field }}
        components={{
          before: (
            <SideValue change={change} value={change.before} removed={change.beforeRemoved} />
          ),
          after,
        }}
      />
    </p>
  );
}

/** Props of {@link SideValue}. */
interface SideValueProps {
  /** The field change the value belongs to. */
  change: AccountChangeFieldData;
  /** The value on this side, `null` when absent or cleared. */
  value: string | null;
  /** Whether this side's value was cleared. */
  removed: boolean;
}

/** One side of a line: 已清除 when cleared, otherwise the value in screen words. */
function SideValue({ change, value, removed }: SideValueProps) {
  const { t } = useTranslation("admin");
  if (removed) return <ClearedValue />;
  if (value === null) return null;
  if (change.field === "role") return <>{t(`roles.${value}`)}</>;
  if (change.field === "status") return <>{t(`statuses.${value}`)}</>;
  return <>{value}</>;
}

/** A cleared name or Email: a real text node in secondary text, no icon (ui-design §渲染規則). */
function ClearedValue() {
  const { t } = useTranslation("admin");
  return <span className="text-muted-foreground">{t("audit.removed")}</span>;
}
