import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { ProfileData } from "@/api/generated/label-suite.schemas";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { characterCount } from "@/lib/password-policy";

import { AvatarSlot } from "./avatar-slot";
import { EmailRow } from "./email-change/email-row";
import { FieldMessage } from "./field-message";
import type { AccountName, Notify } from "./notice";
import { PendingEmailChangeNotice } from "./email-change/pending-email-change-notice";
import { ProfileSectionCard } from "./profile-section-card";
import { ReadOnlyField, ReadOnlyList } from "./read-only-field";
import { SubmitButton } from "./submit-button";
import type { EmailChangeController } from "./email-change/use-email-change";
import { useProfileInfoForm, type ProfileInfoForm } from "./use-profile-info-form";
import { useSavedAvatar } from "./use-saved-avatar";

/** Props of {@link ProfileInfoSection}. */
export interface ProfileInfoSectionProps {
  /** The stored profile the fields start from. */
  profile: ProfileData;
  /** The signed-in account, for the avatar initials. */
  account: AccountName;
  /** Shows a toast in the shell. */
  notify: Notify;
  /** The page's Email change: 「變更」, the pending notice and its resend. */
  emailChange: EmailChangeController;
  /** The editing cell is closed: plain values only, no form (ui-design §畫面狀態 鎖住的樣子). */
  locked?: boolean;
}

/** Props of {@link EmailField}. */
interface EmailFieldProps {
  /** The stored profile: the masked Email, the deployment's switch and any pending change. */
  profile: ProfileData;
  /** The page's Email change. */
  emailChange: EmailChangeController;
  /** The editing cell is closed: the masked value only. */
  locked?: boolean;
}

/** The Email row and, under it, any pending Email change (ui-design.md §版面與控制項對照 區塊三). */
function EmailField({ profile, emailChange, locked = false }: EmailFieldProps) {
  return (
    <div className={locked ? "contents" : "flex flex-col gap-(--space-sm)"}>
      <EmailRow
        maskedEmail={profile.maskedEmail}
        available={profile.emailChangeAvailable}
        onOpen={emailChange.open}
        buttonRef={emailChange.changeButtonRef}
        locked={locked}
      />
      {profile.pendingEmailChange === null ? null : (
        <PendingEmailChangeNotice
          email={profile.pendingEmailChange.email}
          canResend={profile.emailChangeAvailable}
          resend={emailChange.resend}
          locked={locked}
        />
      )}
    </div>
  );
}

function AvatarEditor({
  account,
  form,
  avatarUrl,
}: {
  account: AccountName;
  form: ProfileInfoForm;
  avatarUrl: ProfileData["avatarUrl"];
}) {
  const saved = useSavedAvatar(account.id, form.avatar === undefined ? avatarUrl : null);
  return (
    <AvatarSlot
      account={account}
      image={form.avatar === undefined ? saved : (form.avatar ?? undefined)}
      removable={form.avatar === undefined ? Boolean(avatarUrl) : form.avatar !== null}
      disabled={form.submitting}
      invalid={form.invalidAvatar}
      onChange={form.changeAvatar}
    />
  );
}

/**
 * The profile section while the editing cell is closed (ui-design.md §畫面狀態
 * 鎖住的樣子): the avatar as a picture and the name, contact and masked Email as
 * plain text. No field, no button, no section description, no pending notice.
 */
function LockedProfileInfo({ profile, account, emailChange }: ProfileInfoSectionProps) {
  const { t } = useTranslation("profile");
  const saved = useSavedAvatar(account.id, profile.avatarUrl);

  return (
    <ProfileSectionCard id="profile-section" title={t("info.title")}>
      <div className="flex flex-col gap-(--space-md)">
        <AvatarSlot
          locked
          account={account}
          image={saved}
          removable={false}
          disabled={false}
          invalid={false}
          onChange={() => undefined}
        />
        <ReadOnlyList>
          <ReadOnlyField label={t("info.name")} value={profile.name} />
          <ReadOnlyField label={t("info.contact")} value={profile.contactInfo} />
          <EmailField profile={profile} emailChange={emailChange} locked />
        </ReadOnlyList>
      </div>
    </ProfileSectionCard>
  );
}

/**
 * The profile section (ui-design.md §元件樹 ProfileInfoSection): the avatar
 * position, the required name, the contact with its live count, the masked
 * read-only Email with 「變更」 and, under it, any pending Email change, then
 * Save. Nothing here changes a role, a status or another account (spec
 * account-profile 「沒有改自己角色、停用自己或動別人帳號的操作」).
 */
export function ProfileInfoSection(props: ProfileInfoSectionProps) {
  return props.locked ? <LockedProfileInfo {...props} /> : <EditableProfileInfo {...props} />;
}

/** The editable profile section: the form and its draft. */
function EditableProfileInfo({ profile, account, notify, emailChange }: ProfileInfoSectionProps) {
  const { t } = useTranslation("profile");
  const form = useProfileInfoForm(profile, account, notify);
  const ids = { name: useId(), contact: useId(), hint: useId(), count: useId(), alert: useId() };
  const nameError = form.errors.name === undefined ? form.serverErrors.name : t(form.errors.name);
  const contactError =
    form.errors.contact === undefined ? form.serverErrors.contact : t(form.errors.contact);

  return (
    <ProfileSectionCard id="profile-section" title={t("info.title")} description={t("info.desc")}>
      <form noValidate onSubmit={form.submit} className="flex flex-col gap-(--space-md)">
        <AvatarEditor account={account} form={form} avatarUrl={profile.avatarUrl} />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.name}>
            {t("info.name")}
            <span aria-hidden="true" className="text-error">
              {" *"}
            </span>
          </Label>
          <Input
            ref={form.nameRef}
            id={ids.name}
            autoComplete="name"
            value={form.name}
            disabled={form.submitting}
            aria-required="true"
            aria-invalid={nameError === undefined ? undefined : true}
            aria-describedby={nameError === undefined ? undefined : `${ids.name}-error`}
            onChange={(event) => {
              form.changeName(event.target.value);
            }}
          />
          <FieldMessage id={`${ids.name}-error`} message={nameError} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.contact}>{t("info.contact")}</Label>
          <Input
            ref={form.contactRef}
            id={ids.contact}
            value={form.contact}
            disabled={form.submitting}
            aria-invalid={contactError === undefined ? undefined : true}
            aria-describedby={[
              ids.hint,
              ids.count,
              contactError === undefined ? "" : `${ids.contact}-error`,
            ]
              .filter(Boolean)
              .join(" ")}
            onChange={(event) => {
              form.changeContact(event.target.value);
            }}
          />
          <div className="flex justify-between gap-(--space-sm) text-(length:--text-label) text-muted-foreground">
            <span id={ids.hint}>{t("info.contactHint")}</span>
            <span id={ids.count} className="whitespace-nowrap">
              {t("info.contactCount", { count: characterCount(form.contact) })}
            </span>
          </div>
          <FieldMessage id={`${ids.contact}-error`} message={contactError} />
        </div>
        <EmailField profile={profile} emailChange={emailChange} />
        <FieldMessage
          id={ids.alert}
          message={form.unavailable ? t("error.unavailable") : undefined}
          traceId={form.traceId}
        />
        <div className="flex flex-col md:flex-row md:justify-end">
          <SubmitButton submitting={form.submitting} disabled={form.invalidAvatar}>
            {t("info.save")}
          </SubmitButton>
        </div>
      </form>
    </ProfileSectionCard>
  );
}
