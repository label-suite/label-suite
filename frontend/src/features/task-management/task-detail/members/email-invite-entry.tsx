import { useId, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import type { TaskMemberInvitationCreateTaskRole } from "@/api/generated/label-suite.schemas";
import { FieldError } from "@/components/field-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ToastNotice } from "@/components/ui/toast";
import { emailAccepted } from "@/lib/email-policy";

import { EntryCard, RoleSelect } from "./member-search-entry";
import type { MemberActions } from "./use-member-actions";

/** Props of {@link EmailInviteEntry}. */
export interface EmailInviteEntryProps {
  /** False when the deployment has no mail service (`invitationAvailable`). */
  available: boolean;
  /** The member actions. */
  actions: MemberActions;
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
  /** An action found the permission gone. */
  onAccessLoss: () => void;
}

/** The field's message: a language-file key and its role, or none. */
interface InviteError {
  /** The key under `taskDetail`. */
  key: string;
  /** The role the message names. */
  role: string;
}

/** The invite form's state and its 「寄送邀請」. */
interface InviteForm {
  /** The Email as typed. */
  email: string;
  /** Changes the Email; its message goes away. */
  setEmail: (email: string) => void;
  /** The role to invite as. */
  role: TaskMemberInvitationCreateTaskRole;
  /** Changes the role; a message named after the old role goes away. */
  setRole: (role: TaskMemberInvitationCreateTaskRole) => void;
  /** The field's message, or null. */
  error: InviteError | null;
  /** While the invitation is out. */
  sending: boolean;
  /** 「寄送邀請」. */
  send: () => void;
}

/** The invite form; a refusal for the field puts focus on `field`. */
function useInviteForm(
  { actions, notify, onAccessLoss }: Omit<EmailInviteEntryProps, "available">,
  field: RefObject<HTMLInputElement | null>,
): InviteForm {
  const { t } = useTranslation("taskDetail");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<TaskMemberInvitationCreateTaskRole>("annotator");
  const [error, setError] = useState<InviteError | null>(null);
  const [sending, setSending] = useState(false);
  const roleName = t(`taskRole.${role}`, { ns: "common" });

  const fail = (next: InviteError) => {
    setError(next);
    field.current?.focus();
  };

  const send = async () => {
    if (!emailAccepted(email)) {
      fail({ key: "members.invite.invalid", role: roleName });
      return;
    }
    setSending(true);
    const result = await actions.invite(email.trim(), role);
    setSending(false);
    if (result.ok) {
      setEmail("");
      setError(null);
      notify({
        variant: "success",
        message: t("members.notices.invited"),
        placement: "bottom-end",
      });
      return;
    }
    const { outcome } = result;
    if (outcome.place === "page") onAccessLoss();
    else if (outcome.place === "field") fail({ key: outcome.key, role: roleName });
    else notify({ variant: outcome.variant, message: t(outcome.key), placement: "bottom-end" });
  };

  return {
    email,
    setEmail: (next) => {
      setEmail(next);
      setError(null);
    },
    role,
    setRole: (next) => {
      setRole(next);
      setError(null);
    },
    error,
    sending,
    send: () => {
      void send();
    },
  };
}

/**
 * 「電子郵件邀請」 (ui-design §元件樹 EmailInviteEntry, §成員操作的狀態, W6; spec
 * task-invitations 「電子郵件邀請的畫面」): the Email field, then the role and
 * 「寄送邀請」. The shape is checked first and no request goes out when it
 * fails; the format, duplicate and not-sent messages go under the field,
 * which keeps what was typed and gets focus. While sending the field is read
 * only and the button takes no press. Without a mail service the three
 * controls are disabled with the reason below; search stays usable.
 */
export function EmailInviteEntry({ available, ...rest }: EmailInviteEntryProps) {
  const { t } = useTranslation("taskDetail");
  const fieldId = useId();
  const errorId = useId();
  const noteId = useId();
  const field = useRef<HTMLInputElement>(null);
  const { email, setEmail, role, setRole, error, sending, send } = useInviteForm(rest, field);
  const describedBy = [error === null ? null : errorId, available ? null : noteId]
    .filter((id) => id !== null)
    .join(" ");

  return (
    <EntryCard title={t("members.invite.title")} hint={t("members.invite.description")}>
      <Label htmlFor={fieldId} className="sr-only">
        {t("members.invite.label")}
      </Label>
      <Input
        ref={field}
        id={fieldId}
        type="email"
        value={email}
        placeholder={t("members.invite.placeholder")}
        disabled={!available}
        readOnly={sending}
        aria-invalid={error === null ? undefined : true}
        aria-describedby={describedBy === "" ? undefined : describedBy}
        onChange={(event) => {
          setEmail(event.target.value);
        }}
      />
      <div className="flex flex-col gap-(--space-sm) md:flex-row md:items-center">
        <RoleSelect
          value={role}
          disabled={!available || sending}
          describedBy={available ? undefined : noteId}
          onChange={setRole}
        />
        <Button
          type="button"
          size="xs"
          className="w-full md:w-auto"
          loading={sending}
          disabled={!available}
          aria-describedby={available ? undefined : noteId}
          onClick={send}
        >
          {t("members.invite.send")}
        </Button>
      </div>
      <FieldError id={errorId} testId="member-invite-error" show={error !== null}>
        {error === null ? "" : t(error.key, { role: error.role })}
      </FieldError>
      {available ? null : (
        <p
          id={noteId}
          data-testid="member-invite-no-mail"
          className="text-(length:--text-label) text-muted-foreground"
        >
          {t("members.invite.unavailable")}
        </p>
      )}
    </EntryCard>
  );
}
