/**
 * What to make of a save whose result did not arrive (ui-design §儲存與建立 第 7
 * 條; system-design §結果不明時怎麼判斷): the stored state is read again and
 * compared with what was sent. A revision takes effect at most once, so its
 * change and the sources are enough to tell; nothing is sent again here.
 */
import type {
  TaskBasicInfoDraft,
  TaskDatasetContentData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";

import { sameValue } from "../settings-edit-store";

/** How the save's result was lost. */
export interface LostSave {
  /** The platform itself answered, with an error of its own: this request is over. */
  answered: boolean;
  /** An earlier save of the same edit got no answer, so it may still be under way. */
  unansweredBefore: boolean;
}

/** What reading again found. */
export type Reread =
  | {
      kind: "read";
      /** The revision is no longer the one sent. */
      revisionChanged: boolean;
      /** What is stored is what was sent. */
      matches: boolean;
    }
  | { kind: "notDraft" }
  | { kind: "accessLoss" }
  /** The settings can be read, the dataset no more. */
  | { kind: "datasetDenied"; canView: boolean }
  /** Reading again failed too. */
  | { kind: "unreadable" };

/** The row of the ui-design's table: what happened, or that nobody knows. */
export type LostSaveDecision =
  | "saved"
  | "failed"
  | "unknown"
  | "conflict"
  | "notDraft"
  | "accessLoss"
  | "datasetDenied"
  | "unreadable";

/** Decides which row it is. Only `failed` may say that nothing took effect. */
export function decideLostSave(
  { answered, unansweredBefore }: LostSave,
  reread: Reread,
): LostSaveDecision {
  if (reread.kind !== "read") return reread.kind;
  if (reread.revisionChanged) return reread.matches ? "saved" : "conflict";
  return answered && !unansweredBefore ? "failed" : "unknown";
}

/** The files a save sent, and the version they follow. */
export interface SentSources {
  /** The version bound when the edit started; null for none. */
  versionNo: number | null;
  /** The kept files and then the new ones. */
  files: readonly { name: string; size: number }[];
}

/** True when the bound version is the one this save would make. */
export function sourcesMatch(sent: SentSources, stored: TaskDatasetContentData | null): boolean {
  if (stored === null || stored.versionNo !== (sent.versionNo ?? 0) + 1) return false;
  return sameValue(
    stored.sources.map(({ name, byteSize }) => ({ name, size: byteSize })),
    sent.files.map(({ name, size }) => ({ name, size })),
  );
}

/** True when the stored basics are the ones sent; the platform keeps no unused column. */
export function sameBasics(
  sent: Omit<TaskBasicInfoDraft, "revision">,
  stored: TaskSettingsDetailData,
): boolean {
  const roles = Object.entries(sent.fieldRoles).filter(([, role]) => role !== "unused");
  return (
    sent.name === stored.name &&
    sent.inputType === stored.inputType &&
    sent.listTitle === stored.listTitle &&
    sameValue([...sent.categories].sort(), [...stored.categories].sort()) &&
    sameValue([...sent.outputTypes].sort(), [...stored.outputTypes].sort()) &&
    sameValue(Object.fromEntries(roles), { ...stored.fieldRoles }) &&
    sameValue(sent.threadFields, stored.threadFields)
  );
}
