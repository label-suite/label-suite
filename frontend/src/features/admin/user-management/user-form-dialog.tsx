import { useRef, useState, type SyntheticEvent } from "react";
import { Save } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { UserCreateRequest } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { closeEvents, useLockedSubmit } from "@/lib/use-locked-submit";

import type { Notify } from "../notice";
import type { ActionOutcome, LiveUser } from "./use-user-actions";
import { UserFormFields } from "./user-form-fields";
import { toUserRequest, type UserFormValues } from "./user-form-rules";

/** Props of {@link UserFormDialog}. */
export interface UserFormDialogProps {
  /** The account to edit (never a deleted one); without it the dialog adds a new account. */
  user?: LiveUser;
  /** Sends the checked values; resolves with whether the dialog closes. */
  onSubmit: (values: UserCreateRequest) => Promise<ActionOutcome>;
  /** Closes the dialog. */
  onClose: () => void;
  /** Shows a toast (the form check's sentence). */
  notify: Notify;
  /** Where focus goes when it closes: the button that opened it. */
  returnFocus: HTMLElement | null;
}

/**
 * 「新增使用者」 and 「編輯使用者」 (user-management ui-design §元件樹
 * UserFormDialog, §互動與表單; spec 06-01 §新增帳號, §編輯帳號): name, Email and
 * system role, never an account status (S20) or any task role (S17). The
 * check runs on 「儲存」 only (UXC-04); a failed check sends nothing, keeps
 * what was typed and shows FM-03. While sending, every way out is locked
 * (UXC-06); a refused write keeps the dialog and puts focus back on 「儲存」.
 * Esc, the close button and a click on the mask otherwise close it and drop
 * what was typed.
 */
export function UserFormDialog({
  user,
  onSubmit,
  onClose,
  notify,
  returnFocus,
}: UserFormDialogProps) {
  const { t } = useTranslation("admin");
  const adding = user === undefined;
  const nameRef = useRef<HTMLInputElement>(null);
  const { submitting, submitRef, run } = useLockedSubmit(onClose);
  const [values, setValues] = useState<UserFormValues>(
    user === undefined
      ? { name: "", email: "", role: "" }
      : { name: user.name, email: user.email, role: user.role },
  );

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const request = toUserRequest(values);
    if (request === null) {
      notify({ variant: "error", message: t("form.invalid") });
      return;
    }
    void run(() => onSubmit(request));
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
    >
      <DialogContent
        closeLabel={t("form.close")}
        className="gap-0 sm:max-w-130"
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          // Focus starts on the first field, not on the close button (ui-design §互動與表單).
          event.preventDefault();
          nameRef.current?.focus();
        }}
        {...closeEvents({ submitting, onClose, returnFocus, maskCloses: true })}
      >
        <DialogHeader className="mb-(--space-lg)">
          <DialogTitle>{t(adding ? "form.addTitle" : "form.editTitle")}</DialogTitle>
        </DialogHeader>
        <form noValidate onSubmit={submit} className="flex flex-col gap-(--space-md)">
          <UserFormFields adding={adding} values={values} onChange={setValues} nameRef={nameRef} />
          <DialogFooter className="mt-(--space-sm) border-t border-border pt-(--space-lg)">
            <Button type="button" variant="ghost" disabled={submitting} onClick={onClose}>
              {t("form.cancel")}
            </Button>
            <Button ref={submitRef} type="submit" variant="cta" loading={submitting}>
              <Save aria-hidden="true" />
              {t("form.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
