/** Saves the current profile's text and optional avatar together and keeps failed drafts editable. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type SubmitEvent, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { isApiError, isAuthError } from "@/api/api-error";
import {
  getGetCurrentProfileQueryKey,
  getGetCurrentSessionQueryKey,
  updateCurrentProfile,
  updateCurrentProfileAvatar,
} from "@/api/generated/label-suite";
import type { ProfileData, ProfileUpdateRequest } from "@/api/generated/label-suite.schemas";

import type { AccountName, Notify } from "./notice";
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
  fields: ProfileUpdateRequest;
  avatar: File | null | undefined;
  signal: AbortSignal;
}

function saveProfile({ fields, avatar, signal }: ProfileWrite) {
  if (avatar === undefined) return updateCurrentProfile(fields, undefined, signal);
  return updateCurrentProfileAvatar(
    avatar === null
      ? { ...fields, avatarAction: "remove" }
      : { ...fields, avatarAction: "replace", avatar },
    undefined,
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
  return { avatar, invalidAvatar, changeAvatar, setAvatar, setInvalidAvatar };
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
    errors,
    serverErrors,
    nameRef,
    contactRef,
    setName,
    setContact,
    setServerErrors,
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
  const mutation = useMutation({ mutationFn: saveProfile });
  const draft = useAvatarDraft();
  const fields = useProfileFields(profile);
  const { name, contact } = fields;
  const [unavailable, setUnavailable] = useState(false);
  const sending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      sending.current?.abort();
    },
    [],
  );
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current || draft.invalidAvatar || !account.isCurrent()) return;
    if (!fields.validate()) return;
    const operation = new AbortController();
    sending.current = operation;
    setUnavailable(false);
    mutation.mutate(
      {
        fields: { name: name.trim(), contactInfo: contact },
        avatar: draft.avatar,
        signal: operation.signal,
      },
      {
        onSuccess: (result) => {
          if (operation.signal.aborted || !account.isCurrent()) return;
          queryClient.setQueryData(getGetCurrentProfileQueryKey(), result);
          account.updateSession(result.data);
          void queryClient.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
          fields.setName(result.data.name);
          fields.setContact(result.data.contactInfo);
          draft.setAvatar(undefined);
          notify({ variant: "success", message: t("info.saved") });
        },
        onError: (error) => {
          if (
            operation.signal.aborted ||
            !account.isCurrent() ||
            (isApiError(error) && error.kind === "aborted")
          )
            return;
          if (
            isApiError(error) &&
            (error.status === 413 || error.fieldErrors?.some((field) => field.field === "avatar"))
          ) {
            draft.setInvalidAvatar(true);
            return;
          }
          if (applyFieldErrors(error, fields)) return;
          if (isAuthError(error)) {
            void queryClient.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
          }
          setUnavailable(true);
        },
        onSettled: () => {
          sending.current = null;
        },
      },
    );
  };

  return {
    ...draft,
    ...fields,
    unavailable,
    submitting: mutation.isPending,
    submit,
  };
}
