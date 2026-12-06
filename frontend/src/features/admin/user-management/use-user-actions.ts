/**
 * The page's writes (user-management ui-design §資料來源, §互動與表單,
 * §提示文字): create, edit, disable, enable, resend and delete
 * (account-deletion ui-design §資料來源), each followed by the
 * toast of §提示文字 and the invalidations of §資料來源. A refusal goes
 * through {@link reactToError}. When the backend says this device was signed
 * out (the admin changed their own Email or disabled themselves), the page
 * forgets the session and the guard takes it to sign-in, with no toast.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  getListAccountChangesQueryKey,
  getListUsersQueryKey,
  useCreatePasswordSetupMail,
  useCreateUser,
  useDeleteUser,
  useUpdateAccountStatus,
  useUpdateUser,
} from "@/api/generated/label-suite";
import type { ManagedUserData, UserCreateRequest } from "@/api/generated/label-suite.schemas";

import type { Notify } from "../notice";
import {
  createdNotice,
  deletedNotice,
  resentNotice,
  statusNotice,
  updatedNotice,
} from "./user-action-notices";
import { reactToError, type Translate, type UserOperation } from "./user-error-notice";

/**
 * An account that is not deleted. The contract gives it a name and an Email
 * (account-deletion api-contract §共用的回應形狀); only such an account gets the
 * edit, disable, enable and resend buttons and their dialogs.
 */
export interface LiveUser extends ManagedUserData {
  /** The account's name. */
  name: string;
  /** The account's Email. */
  email: string;
}

/** Narrows a row to a {@link LiveUser}, or null for a deleted account. */
export function asLiveUser(user: ManagedUserData): LiveUser | null {
  const { name, email } = user;
  if (user.status === "deleted" || name === null || email === null) return null;
  return { ...user, name, email };
}

/** How a dialog should end after its write: closed, or kept open with what was typed. */
export type ActionOutcome = "close" | "keep";

/** Which row action is in flight, so only that row is locked. */
export interface PendingRow {
  /** The account the action is for. */
  userId: string;
  /** The action. */
  operation: UserOperation;
}

/** Options of {@link useUserActions}. */
export interface UserActionsOptions {
  /** Shows a toast in the shell. */
  notify: Notify;
  /** Forgets this browser's session; the guard then goes to sign-in. */
  onSignedOut: () => void;
  /** Reports that the session can no longer use this page. */
  onAccessLost: () => void;
  /** Called after an account was created, to go back to the first page. */
  onCreated: () => void;
}

/** The writes and which row is busy. */
export interface UserActions {
  /** Creates an account from the form values. */
  create: (values: UserCreateRequest) => Promise<ActionOutcome>;
  /** Saves the form values over `user`. */
  edit: (user: LiveUser, values: UserCreateRequest) => Promise<ActionOutcome>;
  /** Disables `user` after the confirmation. */
  disable: (user: LiveUser) => Promise<ActionOutcome>;
  /** Enables `user`. */
  enable: (user: LiveUser) => Promise<ActionOutcome>;
  /** Resends the set-password mail to `user`. */
  resend: (user: LiveUser) => Promise<ActionOutcome>;
  /** Deletes the deactivated `user` after the confirmation. */
  delete: (user: LiveUser) => Promise<ActionOutcome>;
  /** The row action in flight, or null. */
  pending: PendingRow | null;
}

/** What every write needs after it answers. */
interface WriteKit {
  /** Translates `admin` keys. */
  t: Translate;
  /** Reads the list again, and `userId`'s history when given. */
  refresh: (userId?: string) => void;
  /** Reads the list and every account's history again: a deleted account may be another's actor. */
  refreshAll: () => void;
  /** Handles a refusal; returns whether the dialog closes. */
  fail: (error: unknown, operation: UserOperation, email?: string) => ActionOutcome;
}

function useWriteKit({ notify, onAccessLost }: UserActionsOptions): WriteKit {
  const { t: translate } = useTranslation("admin");
  const t = useCallback<Translate>((key, values) => translate(key, { ...values }), [translate]);
  const client = useQueryClient();
  const refresh = useCallback(
    (userId?: string) => {
      void client.invalidateQueries({ queryKey: getListUsersQueryKey() });
      if (userId !== undefined) {
        void client.invalidateQueries({ queryKey: getListAccountChangesQueryKey(userId) });
      }
    },
    [client],
  );
  const refreshAll = useCallback(() => {
    void client.invalidateQueries({ queryKey: getListUsersQueryKey() });
    void client.invalidateQueries({ predicate: (query) => isAccountChangesKey(query.queryKey) });
  }, [client]);
  const fail = useCallback(
    (error: unknown, operation: UserOperation, email?: string): ActionOutcome => {
      const reaction = reactToError(error, operation, t, email);
      if (reaction.accessLost) onAccessLost();
      if (reaction.refreshList) refresh();
      if (reaction.notice !== null) notify(reaction.notice);
      return reaction.keepForm ? "keep" : "close";
    },
    [t, onAccessLost, refresh, notify],
  );
  return { t, refresh, refreshAll, fail };
}

/** The generated listAccountChanges path around its account id, read once from the generated key. */
const [HISTORY_PATH_START = "", HISTORY_PATH_END = ""] =
  getListAccountChangesQueryKey("\u0000")[0].split("\u0000");

/** Whether a query key is one of listAccountChanges's, of any account and page. */
function isAccountChangesKey(key: readonly unknown[]): boolean {
  const [path] = key;
  return (
    typeof path === "string" &&
    path.length > HISTORY_PATH_START.length + HISTORY_PATH_END.length &&
    path.startsWith(HISTORY_PATH_START) &&
    path.endsWith(HISTORY_PATH_END)
  );
}

/** Creating and editing, from the form dialog. */
function useFormWrites(options: UserActionsOptions, kit: WriteKit) {
  const { notify, onSignedOut, onCreated } = options;
  const { t, refresh, fail } = kit;
  const createUser = useCreateUser();
  const updateUser = useUpdateUser();

  const create = useCallback(
    async (values: UserCreateRequest): Promise<ActionOutcome> => {
      try {
        const { data } = await createUser.mutateAsync({ data: values });
        refresh();
        onCreated();
        notify(createdNotice(data.setupMail, t));
        return "close";
      } catch (error: unknown) {
        return fail(error, "create", values.email);
      }
    },
    [createUser, refresh, onCreated, notify, t, fail],
  );

  const edit = useCallback(
    async (user: LiveUser, values: UserCreateRequest): Promise<ActionOutcome> => {
      try {
        const { data } = await updateUser.mutateAsync({ userId: user.id, data: values });
        if (data.thisDeviceSignedOut) {
          onSignedOut();
          return "close";
        }
        refresh(user.id);
        // Decided from the saved account, not the list row, which may be out of date.
        const saved = data.user;
        const inviteEmailChanged =
          saved.passwordSetupPending && saved.status === "active" && saved.email !== user.email;
        notify(updatedNotice(inviteEmailChanged, t));
        return "close";
      } catch (error: unknown) {
        return fail(error, "edit", values.email);
      }
    },
    [updateUser, onSignedOut, refresh, notify, t, fail],
  );

  return { create, edit };
}

/** Disabling, enabling and resending, from the list rows. */
function useRowWrites(options: UserActionsOptions, kit: WriteKit) {
  const { notify, onSignedOut } = options;
  const { t, refresh, fail } = kit;
  const [pending, setPending] = useState<PendingRow | null>(null);
  const updateStatus = useUpdateAccountStatus();
  const resendMail = useCreatePasswordSetupMail();

  const changeStatus = useCallback(
    async (user: LiveUser, operation: "disable" | "enable"): Promise<ActionOutcome> => {
      setPending({ userId: user.id, operation });
      try {
        const status = operation === "disable" ? "inactive" : "active";
        const { data } = await updateStatus.mutateAsync({ userId: user.id, data: { status } });
        if (data.thisDeviceSignedOut) {
          onSignedOut();
          return "close";
        }
        refresh(user.id);
        notify(statusNotice(operation, user.name, t));
        return "close";
      } catch (error: unknown) {
        return fail(error, operation);
      } finally {
        setPending(null);
      }
    },
    [updateStatus, onSignedOut, refresh, notify, t, fail],
  );

  const resend = useCallback(
    async (user: LiveUser): Promise<ActionOutcome> => {
      setPending({ userId: user.id, operation: "resend" });
      try {
        const { data } = await resendMail.mutateAsync({ userId: user.id, data: {} });
        refresh(user.id);
        notify(resentNotice(data.setupMail, user.email, t));
        return "close";
      } catch (error: unknown) {
        return fail(error, "resend");
      } finally {
        setPending(null);
      }
    },
    [resendMail, refresh, notify, t, fail],
  );

  return { changeStatus, resend, pending, setPending };
}

/** Deleting, from the delete confirmation; the row stays locked while it is in flight. */
function useDeleteWrite(
  options: UserActionsOptions,
  kit: WriteKit,
  setPending: (pending: PendingRow | null) => void,
) {
  const { notify } = options;
  const { t, refreshAll, fail } = kit;
  const deleteUser = useDeleteUser();

  return useCallback(
    async (user: LiveUser): Promise<ActionOutcome> => {
      setPending({ userId: user.id, operation: "delete" });
      try {
        await deleteUser.mutateAsync({ userId: user.id });
        refreshAll();
        notify(deletedNotice(t));
        return "close";
      } catch (error: unknown) {
        return fail(error, "delete");
      } finally {
        setPending(null);
      }
    },
    [deleteUser, setPending, refreshAll, notify, t, fail],
  );
}

/** The page's writes, wired to the toast, the caches and the session. */
export function useUserActions(options: UserActionsOptions): UserActions {
  const kit = useWriteKit(options);
  const { create, edit } = useFormWrites(options, kit);
  const { changeStatus, resend, pending, setPending } = useRowWrites(options, kit);
  const remove = useDeleteWrite(options, kit, setPending);
  const disable = useCallback((user: LiveUser) => changeStatus(user, "disable"), [changeStatus]);
  const enable = useCallback((user: LiveUser) => changeStatus(user, "enable"), [changeStatus]);
  return { create, edit, disable, enable, resend, delete: remove, pending };
}
