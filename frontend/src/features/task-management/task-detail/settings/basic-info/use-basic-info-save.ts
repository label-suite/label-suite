/**
 * The basics section's 「儲存」 (task-settings-edit design D11; ui-design §影響確認,
 * §儲存與建立; clarification Q4, P1): check the fields, ask the impact question
 * first when the three choices or the files changed, then send the stored
 * revision, with the files when they changed. An unconfirmed impact asks again
 * with the new numbers; a `400` lands under the fields it names.
 *
 * A save whose result is lost is never sent again by itself: what is stored is
 * read and compared, and so it is before the next press sends anything
 * (save-outcome.ts). What is under way is kept with the edit, since a long
 * upload goes on while the page shows another workspace tab. A save belongs to
 * its account and session: once that is over nothing it learns is shown.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { TaskSettingsDetailData } from "@/api/generated/label-suite.schemas";

import { sessionSignal } from "@/lib/session-signal";

import type { RevealedFile } from "../../../dataset-classification/dataset-classification";
import { impactDialog, needsImpactCheck, type ImpactDialog } from "../impact-plan";
import { useSettingsContext } from "../settings-context";
import {
  getSettingsEdit,
  updateSettingsEdit,
  type BasicsSending,
  type SettingsEdit,
} from "../settings-edit-store";
import { useSectionSave } from "../use-section-save";
import {
  useSaveTaskSettings,
  type SaveFailure,
  type SaveFieldError,
  type SaveResult,
} from "../use-task-settings";
import {
  checkBasicInfo,
  firstError,
  focusBasicField,
  placeServerErrors,
  type BasicErrors,
  type BasicField,
} from "./basic-info-form";
import {
  basicsRequest,
  datasetImpactBody,
  datasetUpdateFields,
  refusalContext,
  type BasicsRequest,
} from "./basic-info-request";
import { decideLostSave } from "./save-outcome";
import { useBasicInfoRequests, type SentSave } from "./use-basic-info-requests";
import { useLeaveBasics } from "./use-leave-basics";

type BasicEdit = Extract<SettingsEdit, { section: "basic" }>;

/** True when an earlier save of this edit got no answer, so it may still be under way. */
function wasUnanswered(edit: SettingsEdit | null): boolean {
  return edit?.section === "basic" && edit.lost?.unanswered === true;
}

/** The save's state and actions. */
export interface BasicInfoSave {
  /** The new file 「儲存」 stopped at; null before it did. */
  reveal: RevealedFile | null;
  /** Clears the messages of the fields being edited. */
  clearErrors: (...fields: BasicField[]) => void;
  /** The impact question open now, or null. */
  impact: ImpactDialog | null;
  /** 「儲存」. */
  save: (edit: BasicEdit) => void;
  /** 「取消」 in the impact question. */
  cancelImpact: () => void;
  /** 「儲存並重設」 or 「儲存」 in the impact question. */
  confirmImpact: (edit: BasicEdit) => void;
}

/** Changes the edit a save started from; nothing once that edit is gone. */
function usePatch(): (edit: BasicEdit, change: Partial<BasicEdit>) => void {
  const { editKey } = useSettingsContext();
  return (edit, change) => {
    updateSettingsEdit(editKey, (current) =>
      current.section === "basic" && current.base === edit.base
        ? { ...current, ...change }
        : current,
    );
  };
}

/** What a finished save does: the notice, with both counts when the platform's differs. */
function useFinish(): (edit: BasicEdit, sent: SentSave, detail: TaskSettingsDetailData) => void {
  const { t, i18n } = useTranslation("taskNew");
  const apply = useSectionSave("basic");
  return ({ draft }, { sources }, detail) => {
    const format = new Intl.NumberFormat(i18n.language);
    const shown = draft.data.dataset.profile?.total ?? 0;
    const stored = detail.totalItemCount;
    const differs = sources !== null && stored !== null && stored !== shown;
    const note = differs
      ? t("create.recordsDiffer", { n: format.format(stored), m: format.format(shown) })
      : null;
    apply({ ok: true, data: detail }, note);
  };
}

/**
 * Finds out what became of a save whose result was lost, and shows it; true
 * when nothing changed, so the caller may send again.
 */
function useLostSave() {
  const { task, editKey } = useSettingsContext();
  const requests = useBasicInfoRequests(task.id);
  const leave = useLeaveBasics();
  const patch = usePatch();
  const finish = useFinish();
  const queryClient = useQueryClient();

  return async (edit: BasicEdit, sent: SentSave, answered: boolean): Promise<boolean> => {
    const session = sessionSignal(queryClient);
    const unansweredBefore = wasUnanswered(getSettingsEdit(editKey));
    const { reread, detail } = await requests.reread(sent);
    if (session.aborted) return false;
    const decision = decideLostSave({ answered, unansweredBefore }, reread);
    switch (decision) {
      case "saved":
        if (detail !== null) finish(edit, sent, detail);
        break;
      case "failed":
      case "conflict":
        patch(edit, { outcome: decision });
        break;
      case "unknown":
      case "unreadable":
        patch(edit, {
          outcome: decision,
          lost: { sent, unanswered: !answered || unansweredBefore },
        });
        break;
      case "datasetDenied":
        leave.datasetDenied(reread.kind === "datasetDenied" && reread.canView);
        break;
      default:
        leave[decision]();
    }
    return reread.kind === "read" && !reread.revisionChanged;
  };
}

/** Shows what the platform clearly refused under the fields it names. */
function useRefusal() {
  const { t } = useTranslation(["taskNew", "taskDetail"]);
  const { options, editKey } = useSettingsContext();
  const patch = usePatch();
  return (edit: BasicEdit, request: BasicsRequest, items: readonly SaveFieldError[]) => {
    const context = refusalContext(edit.draft, request, options);
    const { errors, outcome, revertTitle } = placeServerErrors(items, context, t);
    patch(edit, { errors, outcome });
    if (revertTitle) {
      updateSettingsEdit(editKey, (current) => {
        if (current.section !== "basic" || current.base !== edit.base) return current;
        const data = { ...current.draft.data, listTitle: { field: null, stale: true } };
        return { ...current, draft: { ...current.draft, data } };
      });
    }
    const first = firstError(errors);
    // The fields take the focus only once the form is no longer held by the save.
    if (first !== null)
      window.setTimeout(() => {
        focusBasicField(first);
      });
  };
}

/** What a failed check or save does, once its result is known; `resetUnconfirmed` is the caller's. */
function useFailure() {
  const { task } = useSettingsContext();
  const requests = useBasicInfoRequests(task.id);
  const apply = useSectionSave("basic");
  const leave = useLeaveBasics();
  const patch = usePatch();
  const refuse = useRefusal();
  const findOut = useLostSave();
  const queryClient = useQueryClient();

  /** A `403` or `404` on a request that needs the dataset's rights as well. */
  const denied = async (edit: BasicEdit) => {
    const session = sessionSignal(queryClient);
    const access = await requests.readAccess();
    if (session.aborted) return;
    if (access === "accessLoss") leave.accessLoss();
    else if (access === "unreadable") {
      patch(edit, { outcome: wasUnanswered(edit) ? "unreadable" : "failed" });
    } else leave.datasetDenied(access.canView);
  };

  return async (edit: BasicEdit, request: BasicsRequest, failure: SaveFailure, sentIt: boolean) => {
    const { sent, parts } = request;
    const unanswered = wasUnanswered(edit);
    if (failure.lost !== undefined) {
      if (sentIt) await findOut(edit, sent, failure.lost === "platform");
      // A check writes nothing, but an earlier save may still be under way.
      else patch(edit, { outcome: unanswered ? "unknown" : "failed" });
    } else if (failure.kind === "invalid") refuse(edit, request, failure.errors);
    else if (failure.kind === "conflict" && edit.lost != null) {
      if (await findOut(edit, edit.lost.sent, false)) patch(edit, { outcome: "conflict" });
    } else if (failure.kind === "notDraft" && unanswered) leave.notDraft();
    else if (failure.kind === "accessLoss" && parts !== null) await denied(edit);
    else if (failure.kind === "tooLarge" && parts !== null) {
      refuse(edit, request, [{ field: "datasetFiles", code: "total_too_large" }]);
    } else apply({ ok: false, failure });
  };
}

/** Checks and sends, holding the form meanwhile; `ask` opens the impact question. */
function useSending(ask: (dialog: ImpactDialog) => void) {
  const { task } = useSettingsContext();
  const saves = useSaveTaskSettings(task.id);
  const requests = useBasicInfoRequests(task.id);
  const patch = usePatch();
  const finish = useFinish();
  const fail = useFailure();
  const findOut = useLostSave();

  /** Holds the form while `run` is out. */
  const during = async <T>(edit: BasicEdit, sending: BasicsSending, run: () => Promise<T>) => {
    patch(edit, { sending });
    try {
      return await run();
    } finally {
      patch(edit, { sending: null });
    }
  };

  const check = (edit: BasicEdit) =>
    during(edit, "check", async () => {
      const request = basicsRequest(edit.draft, edit.revision);
      const { sent, parts } = request;
      const result = await (parts === null
        ? saves.checkImpact({ revision: sent.revision, ...sent.fields })
        : requests.checkDatasetImpact(datasetImpactBody(edit.draft, sent)));
      if (result.ok) ask(impactDialog(result.data));
      else await fail(edit, request, result.failure, false);
    });

  const send = async (edit: BasicEdit, acknowledgeResets: boolean) => {
    const request = basicsRequest(edit.draft, edit.revision);
    const { sent, parts } = request;
    const unconfirmed = await during(edit, parts === null ? "save" : "upload", async () => {
      const result: SaveResult<TaskSettingsDetailData> = await (parts === null
        ? saves.saveBasicInfo({ revision: sent.revision, ...sent.fields, acknowledgeResets })
        : requests.saveDataset(sent.revision, datasetUpdateFields(edit.draft, sent, parts), {
            datasetFiles: parts.files,
            reviewEvidence: parts.evidence,
          }));
      if (result.ok) finish(edit, sent, result.data);
      else if (result.failure.kind === "resetUnconfirmed") return true;
      else await fail(edit, request, result.failure, true);
      return false;
    });
    if (unconfirmed) await check(edit);
  };

  const start = async (edit: BasicEdit) => {
    const { lost } = edit;
    if (lost != null) {
      if (!(await during(edit, "check", () => findOut(edit, lost.sent, false)))) return;
      patch(edit, { outcome: null });
    }
    const files = basicsRequest(edit.draft, edit.revision).parts !== null;
    await (files || needsImpactCheck(edit.base, edit.draft) ? check(edit) : send(edit, false));
  };

  return { start, send };
}

/** The basics section's save. */
export function useBasicInfoSave(): BasicInfoSave {
  const { options, editKey } = useSettingsContext();
  const patch = usePatch();
  const [reveal, setReveal] = useState<RevealedFile | null>(null);
  const [impact, setImpact] = useState<ImpactDialog | null>(null);
  const { start, send } = useSending(setImpact);

  return {
    reveal,
    clearErrors: (...fields) => {
      updateSettingsEdit(editKey, (current) => {
        if (current.section !== "basic") return current;
        if (fields.every((field) => current.errors?.[field] === undefined)) return current;
        const errors: BasicErrors = { ...current.errors };
        for (const field of fields) errors[field] = undefined;
        return { ...current, errors };
      });
    },
    impact,
    save: (edit) => {
      const errors = checkBasicInfo(edit.draft, options);
      const first = firstError(errors);
      patch(edit, { errors, outcome: first === null ? null : edit.outcome });
      if (first === null) {
        void start(edit);
        return;
      }
      const stopped = errors[first];
      if (stopped !== undefined && "fileId" in stopped) {
        // The focus follows once that file is shown.
        setReveal((last) => ({ fileId: stopped.fileId, n: (last?.n ?? 0) + 1 }));
      } else focusBasicField(first);
    },
    cancelImpact: () => {
      setImpact(null);
    },
    confirmImpact: (edit) => {
      setImpact(null);
      void send(edit, true);
    },
  };
}
