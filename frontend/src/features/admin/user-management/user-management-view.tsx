import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { getListUsersQueryKey } from "@/api/generated/label-suite";
import type { ManagedUserData } from "@/api/generated/label-suite.schemas";
import { ListPagination } from "@/components/list-pagination";
import type { SheetSide } from "@/components/ui/sheet";
import { useSortFocus, type SortRead } from "@/lib/use-sort-focus";

import { AuditLogSheet } from "../audit-log/audit-log-sheet";
import type { Notify } from "../notice";
import { useAccessLoss, type AccessLoss, type QueryKeyPicker } from "../use-access-loss";
import { DeleteUserDialog } from "./delete-user-dialog";
import { DisableUserDialog } from "./disable-user-dialog";
import { retryButton } from "./list-focus";
import { useDeleteFocus, type DeleteFocus } from "./use-delete-focus";
import { useUserActions, type LiveUser, type UserActions } from "./use-user-actions";
import { useUserList, type UserListState } from "./use-user-list";
import {
  useUserListParams,
  type UserListParams,
  type UserListParamsControl,
} from "./use-user-list-params";
import { UserFormDialog } from "./user-form-dialog";
import { UserListFilteredEmpty } from "./user-list-filtered-empty";
import { UserListLoadError } from "./user-list-load-error";
import { UserListSorting } from "./user-list-sorting";
import { UserListToolbar } from "./user-list-toolbar";
import type { RowHandlers } from "./user-row-actions";
import { UserTable } from "./user-table";
import { UserSkeletonFooter } from "./user-table-skeleton";

/** The suffix every listAccountChanges key starts with, after the user id. */
const ACCOUNT_CHANGES_SUFFIX = "/account-changes";

/** The account lists and every account's change history (user-management design D11). */
const userManagementReads: QueryKeyPicker = ([root]) =>
  root === getListUsersQueryKey()[0] ||
  (typeof root === "string" && root.endsWith(ACCOUNT_CHANGES_SUFFIX));

/** Which dialog or panel is open, and for whom. */
type OverlayKind =
  | { kind: "create" }
  | { kind: "edit"; user: LiveUser }
  | { kind: "disable"; user: LiveUser }
  | { kind: "delete"; user: LiveUser; index: number }
  | { kind: "history"; user: ManagedUserData };

/** The open overlay and the button that opened it, where focus returns. */
type Overlay = OverlayKind & { returnFocus: HTMLElement | null };

/** The focused element when an overlay opens: the button that opened it. */
function openedFrom(): HTMLElement | null {
  return document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

/**
 * Forgets a refusal once the conditions change, so the new ones are read: the
 * page stays on screen, and after a recheck the platform did not answer it
 * would otherwise show the skeleton for good (list-page-stays-mounted
 * specs/user-management). A refusal that still holds is reported again.
 */
function useReadAgainOnChange(params: UserListParams, access: AccessLoss): void {
  const conditions = JSON.stringify(params);
  const forget = useEffectEvent(() => {
    if (access.lost) access.reset();
  });
  useEffect(() => {
    forget();
  }, [conditions]);
}

/** What {@link useOverlay} gives the view. */
interface OverlayControl {
  /** The open dialog or panel, or null. */
  overlay: Overlay | null;
  /** Opens one, and remembers the button it was opened from. */
  open: (next: OverlayKind) => void;
  /** Closes the open one. */
  close: () => void;
  /** What the row buttons do: open one, or write at once. */
  handlers: RowHandlers;
}

/** Which dialog or panel is open, and what the buttons of a row do. */
function useOverlay(list: UserListState, actions: UserActions): OverlayControl {
  const [overlay, setOverlayState] = useState<Overlay | null>(null);
  const open = (next: OverlayKind) => {
    setOverlayState({ ...next, returnFocus: openedFrom() });
  };
  const close = useCallback(() => {
    setOverlayState(null);
  }, []);
  const handlers: RowHandlers = {
    onEdit: (user) => {
      open({ kind: "edit", user });
    },
    onHistory: (user) => {
      open({ kind: "history", user });
    },
    onResend: (user) => void actions.resend(user),
    onDisable: (user) => {
      open({ kind: "disable", user });
    },
    onEnable: (user) => void actions.enable(user),
    onDelete: (user) => {
      const rows = list.status === "ready" ? list.users : [];
      open({ kind: "delete", user, index: rows.findIndex((row) => row.id === user.id) });
    },
  };
  return { overlay, open, close, handlers };
}

/** The list's read as far as the focus after a change of order is concerned. */
function sortRead(list: UserListState): SortRead {
  if (list.status === "error") return "failed";
  return list.status === "loading" || list.busy ? "reading" : "done";
}

/** Props of {@link UserManagementView}. */
export interface UserManagementViewProps {
  /** Shows a toast in the shell. */
  notify: Notify;
  /** The signed-in admin's account id, to tell their own row apart. */
  currentUserId: string;
  /** Forgets this browser's session after the backend signed this device out. */
  onSignedOut: () => void;
  /** Which edge the change history panel comes from. */
  sheetSide: SheetSide;
}

/**
 * Everything under the page's tabs (user-management ui-design §元件樹): the
 * toolbar, the account list in its four states with the pagination, and the
 * dialogs (add, edit, disable, delete) and the change history panel, none of
 * which go into the URL; after a delete, focus is handed on once the list is
 * read again (account-deletion ui-design §互動與表單). The
 * page passes in what belongs to other features: the toast, the signed-in
 * account and forgetting the session.
 */
export function UserManagementView(props: UserManagementViewProps) {
  const control = useUserListParams();
  const access = useAccessLoss({ clears: userManagementReads });
  useReadAgainOnChange(control.params, access);
  const { setPage } = control;
  const list = useUserList({
    params: control.params,
    enabled: !access.lost,
    onAccessLost: access.report,
    onPageChange: setPage,
  });
  const actions = useUserActions({
    notify: props.notify,
    onSignedOut: props.onSignedOut,
    onAccessLost: access.report,
    onCreated: useCallback(() => {
      setPage(1);
    }, [setPage]),
  });
  const deleteFocus = useDeleteFocus(list);
  const watchSort = useSortFocus(sortRead(list), control.params.sort, retryButton);
  const searchRef = useRef<HTMLInputElement>(null);
  // Both 「清除篩選」 go away once pressed; the search box is there throughout.
  const clearFilters = () => {
    control.clearFilters();
    searchRef.current?.focus();
  };
  const { overlay, open, close, handlers } = useOverlay(list, actions);

  return (
    <>
      <UserListSorting
        sort={control.params.sort}
        onSort={(sort) => {
          watchSort(sort);
          control.setSort(sort);
        }}
      >
        <UserListToolbar
          text={control.text}
          role={control.params.role}
          status={control.params.status}
          onTextChange={control.setText}
          composition={control.composition}
          onRoleChange={control.setRole}
          onStatusChange={control.setStatus}
          showClear={control.hasFilters}
          onClear={clearFilters}
          searchRef={searchRef}
          onAdd={() => {
            open({ kind: "create" });
          }}
        />
        <UserListArea
          list={list}
          control={control}
          actions={actions}
          handlers={handlers}
          onClear={clearFilters}
        />
      </UserListSorting>
      <UserOverlays
        overlay={overlay}
        actions={actions}
        onClose={close}
        onAccessLost={access.report}
        deleteFocus={deleteFocus}
        {...props}
      />
    </>
  );
}

/** Props of {@link UserListArea}. */
interface UserListAreaProps {
  /** The list's state. */
  list: UserListState;
  /** The URL parameters and their setters. */
  control: UserListParamsControl;
  /** The writes and the busy row. */
  actions: UserActions;
  /** What the row buttons do. */
  handlers: RowHandlers;
  /** 「清除篩選」 was pressed. */
  onClear: () => void;
}

/** The list in its four states: skeleton, error banner, filtered empty, or table with pagination. */
function UserListArea({ list, control, actions, handlers, onClear }: UserListAreaProps) {
  const { t } = useTranslation("admin");
  const card = "overflow-hidden rounded-lg border border-border bg-card";

  if (list.status === "error") {
    return <UserListLoadError traceId={list.traceId} onRetry={list.retry} />;
  }
  if (list.status === "ready" && list.users.length === 0) {
    return (
      <div className={card}>
        <p role="status" className="sr-only">
          {t("table.count", { total: 0 })}
        </p>
        <UserListFilteredEmpty onClear={onClear} />
      </div>
    );
  }
  // One table for the skeleton and the rows, so a head that was just pressed keeps the focus.
  const ready = list.status === "ready" ? list : null;
  return (
    <div className={card} aria-busy={ready === null ? true : undefined}>
      <p role="status" className="sr-only">
        {ready === null ? t("state.loading") : t("table.count", { total: ready.total })}
      </p>
      <UserTable
        users={ready?.users ?? null}
        busy={ready?.busy ?? true}
        pending={actions.pending}
        {...handlers}
      />
      {ready === null ? (
        <UserSkeletonFooter />
      ) : (
        <ListPagination
          total={ready.total}
          page={control.page}
          pageCount={ready.pageCount}
          limit={control.params.limit}
          onPageChange={control.setPage}
          onLimitChange={control.setLimit}
          labels={{
            navigation: t("pagination.label"),
            previous: t("pagination.previous"),
            next: t("pagination.next"),
            pageSize: t("pagination.pageSize"),
          }}
          formatInfo={({ total, page, pageCount }) =>
            t("pagination.info", { total, page, pages: pageCount })
          }
          formatPageSizeOption={(size) => t("pagination.pageSizeOption", { size })}
        />
      )}
    </div>
  );
}

/** Props of {@link UserOverlays}. */
interface UserOverlaysProps extends UserManagementViewProps {
  /** The open dialog or panel, or null. */
  overlay: Overlay | null;
  /** The writes. */
  actions: UserActions;
  /** Closes the open dialog or panel. */
  onClose: () => void;
  /** Reports a lost access. */
  onAccessLost: () => void;
  /** Hands focus on once the list is read again after a delete. */
  deleteFocus: DeleteFocus;
}

/** The open dialog or panel, mounted only while open so each opening starts fresh. */
function UserOverlays({ overlay, actions, onClose, deleteFocus, ...props }: UserOverlaysProps) {
  if (overlay === null) return null;
  switch (overlay.kind) {
    case "create":
      return (
        <UserFormDialog
          onSubmit={actions.create}
          onClose={onClose}
          notify={props.notify}
          returnFocus={overlay.returnFocus}
        />
      );
    case "edit":
      return (
        <UserFormDialog
          user={overlay.user}
          onSubmit={(values) => actions.edit(overlay.user, values)}
          onClose={onClose}
          notify={props.notify}
          returnFocus={overlay.returnFocus}
        />
      );
    case "disable":
      return (
        <DisableUserDialog
          user={overlay.user}
          self={overlay.user.id === props.currentUserId}
          onConfirm={() => actions.disable(overlay.user)}
          onClose={onClose}
          returnFocus={overlay.returnFocus}
        />
      );
    case "delete": {
      const { user, index } = overlay;
      return (
        <DeleteUserDialog
          user={user}
          onConfirm={async () => {
            const outcome = await actions.delete(user);
            if (outcome === "close") deleteFocus.arm(user.id, index);
            return outcome;
          }}
          onClose={onClose}
          returnFocus={overlay.returnFocus}
        />
      );
    }
    case "history":
      return (
        <AuditLogSheet
          target={overlay.user}
          side={props.sheetSide}
          onClose={onClose}
          onAccessLost={props.onAccessLost}
          returnFocus={overlay.returnFocus}
        />
      );
  }
}
