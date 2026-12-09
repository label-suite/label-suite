import { useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { BlockedScreen } from "@/components/blocked-screen";
import type { RoleMatrixData } from "@/api/generated/label-suite.schemas";
import type { SheetSide } from "@/components/ui/sheet";
import { DASHBOARD_HREF } from "@/lib/route-paths";

import type { Notify } from "../notice";
import { DiscardChangesDialog } from "./discard-changes-dialog";
import { MatrixSkeleton } from "./matrix-skeleton";
import { MatrixToolbar } from "./matrix-toolbar";
import { MobileRoleMatrix, type MobileSelection } from "./mobile-role-matrix";
import { PermissionMatrixTable, type PermissionMatrixTableProps } from "./permission-matrix-table";
import { RoleAuditLogSheet } from "./role-audit-log-sheet";
import { RoleSettingsBanners } from "./role-settings-banners";
import { useMatrixDraft, type MatrixDraft } from "./use-matrix-draft";
import { useMatrixSave, type MatrixSave } from "./use-matrix-save";
import { useRoleMatrix, type MatrixRetry, type RoleMatrixState } from "./use-role-matrix";

/** Props of {@link RoleSettingsView}. */
export interface RoleSettingsViewProps {
  /** The page header and the admin tabs, drawn under the page's banners. */
  header: ReactNode;
  /** Shows a toast in the shell. */
  notify: Notify;
  /** Asks the session again; resolves true when the person is still a system administrator. */
  recheck: () => Promise<boolean>;
  /** Which edge the change history panel comes from: right from 768px, bottom below. */
  sheetSide: SheetSide;
  /** The table from 768px, the phone segments below. */
  layout: "table" | "segments";
}

/**
 * The role settings page below the shell (role-settings ui-design §元件樹
 * RoleSettingsView, §畫面狀態, §互動與表單): the page's banners, then the
 * header the page hands in, then the matrix section. Refused for lack of
 * access while still a system administrator, the whole section becomes the
 * shared denied screen and the banners go (clarification Q22, design D16);
 * the header and the tabs stay. Leaving the page is never held up and no
 * `beforeunload` is set (clarification Q1): the draft goes with the page. The
 * page passes in what belongs to other features: the toast, the session
 * recheck and the viewport.
 */
export function RoleSettingsView(props: RoleSettingsViewProps) {
  const { header, notify, recheck, sheetSide, layout } = props;
  const matrix = useRoleMatrix({ notify, recheck });
  const { state } = matrix;
  const saved = state.status === "ready" ? state.matrix : null;
  const draft = useMatrixDraft(saved);
  const saver = useMatrixSave({
    notify,
    matrix: saved,
    draft,
    onAccessLost: matrix.reportAccessLost,
    onStoredInvalid: matrix.markStoredInvalid,
  });
  const editing = draft.mode === "edit" && saved !== null;
  const conflict: MatrixRetry | null =
    editing && draft.conflict
      ? {
          retry: () => {
            void matrix.reload().then((latest) => {
              if (latest !== null) draft.reload(latest);
            });
          },
          retrying: matrix.reading,
        }
      : null;

  return (
    <>
      {state.status === "denied" ? null : (
        <RoleSettingsBanners state={state} unsaved={editing && draft.isDirty} conflict={conflict} />
      )}
      {header}
      {state.status === "denied" ? (
        <DeniedScreen />
      ) : (
        <MatrixSection
          state={state}
          draft={draft}
          saver={saver}
          sheetSide={sheetSide}
          layout={layout}
          onAccessLost={matrix.reportAccessLost}
        />
      )}
    </>
  );
}

/** The denied screen in place of the matrix section, with the page's own words (Q22). */
function DeniedScreen() {
  const { t } = useTranslation("admin");
  return (
    <BlockedScreen
      kind="denied"
      title={t("roleSettings.denied.title")}
      description={t("roleSettings.denied.description")}
      backTo={DASHBOARD_HREF}
      backLabel={t("roleSettings.denied.back")}
      headingLevel={2}
    />
  );
}

/** Props of {@link MatrixSection}. */
interface MatrixSectionProps {
  /** The matrix's state, never denied here. */
  state: RoleMatrixState;
  /** The mode and the draft. */
  draft: MatrixDraft;
  /** Saving the draft. */
  saver: MatrixSave;
  /** Which edge the change history comes from. */
  sheetSide: SheetSide;
  /** The table from 768px, the phone segments below. */
  layout: RoleSettingsViewProps["layout"];
  /** Reports a refusal for lack of access. */
  onAccessLost: () => void;
}

/** The title, the actions, the matrix in its current state, and the cancel confirmation. */
function MatrixSection(props: MatrixSectionProps) {
  const { state, draft, saver, sheetSide, layout, onAccessLost } = props;
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const historyRef = useRef<HTMLButtonElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const failed = state.status === "loadError" || state.status === "storedInvalid";
  const matrix = state.status === "ready" ? state.matrix : null;
  const editing = draft.mode === "edit" && matrix !== null;

  return (
    <section className="flex flex-col gap-(--space-lg)">
      <MatrixToolbar
        titleId={titleId}
        hideDescription={failed}
        mode={editing ? "edit" : "view"}
        canEdit={matrix !== null}
        saving={saver.saving}
        canSave={!draft.conflict}
        cancelRef={cancelRef}
        historyRef={historyRef}
        onEdit={draft.enterEdit}
        onCancel={() => {
          if (draft.isDirty) setConfirming(true);
          else draft.discard();
        }}
        onSave={saver.save}
        onHistory={() => {
          setHistoryOpen(true);
        }}
      />
      {state.status === "loading" ? <MatrixSkeleton layout={layout} /> : null}
      {matrix !== null && draft.values !== null ? (
        <MatrixBody
          layout={layout}
          titleId={titleId}
          matrix={matrix}
          values={draft.values}
          editable={editing && !saver.saving}
          invalid={draft.invalid}
          onChange={draft.setCell}
        />
      ) : null}
      {confirming ? (
        <DiscardChangesDialog
          returnFocus={cancelRef.current}
          onKeep={() => {
            setConfirming(false);
          }}
          onDiscard={() => {
            setConfirming(false);
            draft.discard();
          }}
        />
      ) : null}
      {historyOpen ? (
        <RoleAuditLogSheet
          side={sheetSide}
          returnFocus={historyRef.current}
          onClose={() => {
            setHistoryOpen(false);
          }}
          onAccessLost={() => {
            setHistoryOpen(false);
            onAccessLost();
          }}
        />
      ) : null}
    </section>
  );
}

/** Props of {@link MatrixBody}. */
interface MatrixBodyProps extends Omit<PermissionMatrixTableProps, "matrix" | "titleId"> {
  /** The id of the visible matrix heading that names the table. */
  titleId: string;
  /** The saved matrix. */
  matrix: RoleMatrixData;
  /** The table from 768px, the phone segments below. */
  layout: RoleSettingsViewProps["layout"];
}

/**
 * The loaded matrix as the table or as the phone segments, both over the same
 * draft (design D10). The phone's layer and role stay while the page is open,
 * starting on 系統角色 › 平台成員, and never go into the URL.
 */
function MatrixBody({ layout, titleId, ...props }: MatrixBodyProps) {
  const [selection, setSelection] = useState<MobileSelection>({ layer: "system", role: "user" });

  if (layout === "table") return <PermissionMatrixTable {...props} titleId={titleId} />;
  return <MobileRoleMatrix {...props} selection={selection} onSelect={setSelection} />;
}
