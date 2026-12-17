import { useTranslation } from "react-i18next";

import type { TaskSettingsDetailData } from "@/api/generated/label-suite.schemas";
import { Badge } from "@/components/ui/badge";
import { formatLocalDateTime } from "@/lib/date";

import { SettingsRow, SettingsRows } from "../basic-info/basic-info-view";
import { samplingWasReset } from "./sampling-form";

/** Below this many records per round the IAA is only descriptive (spec 03-03 §抽樣設定 第 6 條). */
const SMALL_SAMPLE = 5;

/** Props of {@link SamplingResetTag}. */
export interface SamplingResetTagProps {
  /** True while a basics save reset the sample count and no sampling save followed. */
  shown: boolean;
}

/** 「已重設為預設值」 beside the sample count (approved screen 5; ui-design W9). */
export function SamplingResetTag({ shown }: SamplingResetTagProps) {
  const { t } = useTranslation("taskDetail");
  if (!shown) return null;
  return (
    <Badge variant="warning" data-testid="sampling-reset-tag">
      {t("settings.sampling.reset")}
    </Badge>
  );
}

/** Props of {@link SamplingView}. */
export interface SamplingViewProps {
  /** The stored settings. */
  detail: TaskSettingsDetailData;
}

/**
 * The sampling section's view (ui-design §元件樹 SamplingView; spec
 * task-settings 「抽樣設定的檢視」): four rows — the sample count with its
 * small-sample advice and reset tag, the minimum annotators, isolation, and
 * its last change or 「尚無異動」 (W11). No metric list or threshold (E1).
 */
export function SamplingView({ detail }: SamplingViewProps) {
  const { t } = useTranslation("taskDetail");
  const { sampling } = detail;
  const isolation = (on: boolean) =>
    t(on ? "settings.sampling.isolated" : "settings.sampling.notIsolated");
  const change = sampling.isolationLastChange;
  const actor =
    change === null
      ? ""
      : (change.changedBy.name ??
        t("settings.basic.deletedUser", { code: change.changedBy.deletedCode ?? "" }));

  return (
    <SettingsRows>
      <SettingsRow label={t("settings.sampling.rows.samplingValue")} required>
        <span className="inline-flex flex-wrap items-center gap-(--space-sm)">
          {t("settings.sampling.samplingValue", { n: sampling.samplingValue })}
          <SamplingResetTag shown={samplingWasReset(detail)} />
        </span>
        {sampling.samplingValue < SMALL_SAMPLE ? (
          <span
            data-testid="sampling-small-sample-note"
            className="mt-(--space-xs) block text-(length:--text-label) text-muted-foreground"
          >
            {t("settings.sampling.smallSample")}
          </span>
        ) : null}
      </SettingsRow>
      <SettingsRow label={t("settings.sampling.rows.minAnnotators")}>
        {sampling.minAnnotators}
      </SettingsRow>
      <SettingsRow label={t("settings.sampling.rows.isolation")}>
        {isolation(sampling.isolationEnabled)}
      </SettingsRow>
      <SettingsRow label={t("settings.sampling.rows.isolationChange")}>
        {change === null ? (
          t("settings.sampling.noChange")
        ) : (
          <>
            <span className="block">
              {t("settings.sampling.lastChange", {
                actor,
                time: formatLocalDateTime(change.changedAt),
              })}
            </span>
            <span className="block">
              {t("settings.sampling.changeValues", {
                before: isolation(change.before),
                after: isolation(change.after),
              })}
            </span>
          </>
        )}
      </SettingsRow>
    </SettingsRows>
  );
}
