/** Saves the current profile's text and optional avatar together and keeps failed drafts editable. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type SubmitEvent, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { isAccessLoss, isApiError, traceIdOf } from "@/api/api-error";
import {
  getGetCurrentSessionQueryKey,
  updateCurrentProfile,
  updateCurrentProfileAvatar,
} from "@/api/generated/label-suite";
import type { ProfileData, ProfileUpdateRequest } from "@/api/generated/label-suite.schemas";
import { sessionSignal } from "@/lib/session-signal";
import { useUnsentContent } from "@/lib/unsent-content";

import { useReportAccessLoss } from "./access-loss-report";
import type { AccountName, Notify } from "./notice";
import { profileQueryKey } from "./profile-query";
import { checkProfileInfo, type ProfileInfoErrors } from "./profile-info-rules";

/** What the section draws and wires up. */
export interface ProfileInfoForm {
  /** Undefined keeps the saved avatar; null stages removal. */
  avatar: File | null | undefined;
  /** File selection or server-side image validation failed. */
  invalidAvatar: boolean;
  /** Validate and stage a replacement or removal. */
  changeAvatar: (file: File | null) => void;
  /** The name as typed. */
  name: string;
  /** The contact as typed. */
  contact: string;
  /** Each field's sentence, if any. */
  errors: ProfileInfoErrors;
  /** Localized validation messages returned for individual text fields. */
  serverErrors: { name?: string; contact?: string };
  /** The platform did not answer the last save. */
  unavailable: boolean;
  /** The failed save's trace id under that sentence, or null. */
  traceId: string | null;
  /** A save is under way. */
  submitting: boolean;
  /** The name field, for focus. */
  nameRef: RefObject<HTMLInputElement | null>;
  /** The contact field, for focus. */
  contactRef: RefObject<HTMLInputElement | null>;
  /** Takes a new name and clears its sentence. */
  changeName: (value: string) => void;
  /** Takes a new contact and clears its sentence. */
  changeContact: (value: string) => void;
  /** Checks and sends. */
  submit: (event: SubmitEvent<HTMLFormElement>) => void;
}

interface ProfileWrite {
  owner: string;
  fields: ProfileUpdateRequest;
  avatar: File | null | undefined;
  signal: AbortSignal;
  /** Hears that the request has left. */
  onSent: () => void;
}

function isCurrentProfileWrite({ owner, signal }: ProfileWrite, account: AccountName) {
  return owner === account.id && !signal.aborted && account.isCurrent();
}

/** The save was aborted, or its account is no longer the signed-in one: its answer is not for the page. */
function isSuperseded(error: unknown, operation: AbortController, account: AccountName): boolean {
  return (
    operation.signal.aborted ||
    !account.isCurrent() ||
    (isApiError(error) && error.kind === "aborted")
  );
}

function saveProfile({ owner, fields, avatar, signal, onSent }: ProfileWrite) {
  const headers = { "X-Expected-Account-Id": owner };
  const options = { onSent };
  if (avatar === undefined) return updateCurrentProfile(fields, headers, options, signal);
  return updateCurrentProfileAvatar(
    avatar === null
      ? { ...fields, avatarAction: "remove" }
      : { ...fields, avatarAction: "replace", avatar },
    headers,
    options,
    signal,
  );
}

function useAvatarDraft() {
  const [avatar, setAvatar] = useState<File | null>();
  const [invalidAvatar, setInvalidAvatar] = useState(false);
  const changeAvatar = (file: File | null) => {
    const invalid =
      file !== null &&
      (!["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
        file.size > 5 * 1024 * 1024);
    setInvalidAvatar(invalid);
    if (!invalid) setAvatar(file);
  };
  const discard = () => {
    setAvatar(undefined);
    setInvalidAvatar(false);
  };
  return { avatar, invalidAvatar, changeAvatar, setAvatar, setInvalidAvatar, discard };
}

function useProfileFields(profile: ProfileData) {
  const [name, setName] = useState(profile.name);
  const [contact, setContact] = useState(profile.contactInfo);
  const [errors, setErrors] = useState<ProfileInfoErrors>({});
  const [serverErrors, setServerErrors] = useState<ProfileInfoForm["serverErrors"]>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const contactRef = useRef<HTMLInputElement>(null);

  return {
    name,
    contact,
    changed: name !== profile.name || contact !== profile.contactInfo,
    errors,
    serverErrors,
    nameRef,
    contactRef,
    setName,
    setContact,
    setServerErrors,
    reset: (stored: ProfileData) => {
      setName(stored.name);
      setContact(stored.contactInfo);
      setErrors({});
      setServerErrors({});
    },
    validate: () => {
      const found = checkProfileInfo(name, contact);
      setErrors(found);
      setServerErrors({});
      if (found.name !== undefined) nameRef.current?.focus();
      else if (found.contact !== undefined) contactRef.current?.focus();
      return !found.name && !found.contact;
    },
    changeName: (value: string) => {
      setName(value);
      setServerErrors((current) => ({ ...current, name: undefined }));
      setErrors((current) => ({ ...current, name: undefined }));
    },
    changeContact: (value: string) => {
      setContact(value);
      setServerErrors((current) => ({ ...current, contact: undefined }));
      setErrors((current) => ({ ...current, contact: undefined }));
    },
  };
}

function applyFieldErrors(error: unknown, fields: ReturnType<typeof useProfileFields>) {
  if (!isApiError(error) || !error.fieldErrors) return false;
  const name = error.fieldErrors.find((field) => field.field === "name")?.message;
  const contact = error.fieldErrors.find((field) => field.field === "contactInfo")?.message;
  if (!name && !contact) return false;
  fields.setServerErrors({ name, contact });
  (name ? fields.nameRef : fields.contactRef).current?.focus();
  return true;
}

/** The platform does not take the chosen avatar. */
function isAvatarRefused(error: unknown): boolean {
  return (
    isApiError(error) &&
    (error.status === 413 || error.fieldErrors?.some((field) => field.field === "avatar") === true)
  );
}

/** One save, aborted with its session: the same account may sign in again before it is answered. */
function operationOf(session: AbortSignal): AbortController {
  const operation = new AbortController();
  const abort = () => {
    operation.abort();
  };
  session.addEventListener("abort", abort, { once: true });
  return operation;
}

/**
 * Holds the section's fields and sends them.
 *
 * @param profile The stored profile the fields start from.
 * @param account Identifies the owner and updates the current session after a save.
 * @param notify Shows the success toast.
 */
export function useProfileInfoForm(
  profile: ProfileData,
  account: AccountName,
  notify: Notify,
): ProfileInfoForm {
  const { t } = useTranslation("profile");
  const queryClient = useQueryClient();
  const reportAccessLoss = useReportAccessLoss();
  const draft = useAvatarDraft();
  const fields = useProfileFields(profile);
  const { name, contact } = fields;
  const unsent = useUnsentContent(fields.changed || draft.avatar !== undefined);
  // The sentence and its trace id live in one value, so one never outlives the other.
  const [failure, setFailure] = useState<{ traceId: string | null } | null>(null);
  const sending = useRef<AbortController | null>(null);
  const mutation = useMutation({
    mutationFn: saveProfile,
    // Not kept once it is answered: the request holds the avatar's file.
    gcTime: 0,
    onSuccess: async (result, write) => {
      if (!isCurrentProfileWrite(write, account)) return;
      const queryKey = profileQueryKey(write.owner);
      // An in-flight read can still hold the profile from before this save.
      await queryClient.cancelQueries({ queryKey, exact: true });
      if (!isCurrentProfileWrite(write, account)) return;
      queryClient.setQueryData(queryKey, result);
      account.updateSession(result.data);
      void queryClient.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
      fields.setName(result.data.name);
      fields.setContact(result.data.contactInfo);
      draft.setAvatar(undefined);
      notify({ variant: "success", message: t("info.saved") });
    },
  });
  useEffect(() => () => sending.current?.abort(), []);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current || draft.invalidAvatar || !account.isCurrent()) return;
    if (!fields.validate()) return;
    const operation = operationOf(sessionSignal(queryClient));
    sending.current = operation;
    setFailure(null);
    mutation.mutate(
      {
        owner: account.id,
        fields: { name: name.trim(), contactInfo: contact },
        avatar: draft.avatar,
        signal: operation.signal,
        onSent: unsent.onSent,
      },
      {
        onError: (error) => {
          if (isSuperseded(error, operation, account)) return;
          if (isAvatarRefused(error)) {
            draft.setInvalidAvatar(true);
            return;
          }
          if (applyFieldErrors(error, fields)) return;
          if (isAccessLoss(error)) {
            // The page rechecks and swaps screens; the draft goes and no sentence is shown.
            fields.reset(profile);
            draft.discard();
            reportAccessLoss();
            return;
          }
          setFailure({ traceId: traceIdOf(error) });
        },
        onSettled: () => {
          sending.current = null;
          unsent.onSettled();
          mutation.reset();
        },
      },
    );
  };

  return {
    ...draft,
    ...fields,
    unavailable: failure !== null,
    traceId: failure?.traceId ?? null,
    submitting: mutation.isPending,
    submit,
  };
}
