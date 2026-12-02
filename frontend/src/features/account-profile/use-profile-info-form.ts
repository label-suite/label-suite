/**
 * The profile section's form (spec account-profile 「儲存姓名與聯絡方式」「姓名與
 * 聯絡方式不合規則時不送出」「平台沒有回應時顯示可重試的說明」; ui-design.md
 * §資料來源, §狀態管理). Fields are checked only on submit and each field's
 * sentence clears when it is typed in. A save sends once at a time; on success
 * the profile cache takes the answer and the session is asked again so the
 * sidebar shows the new name without a reload; every failure keeps the typed
 * values and shows one sentence that can be retried.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type SubmitEvent, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { isAuthError } from "@/api/api-error";
import {
  getGetCurrentProfileQueryKey,
  getGetCurrentSessionQueryKey,
  useUpdateCurrentProfile,
} from "@/api/generated/label-suite";
import type { ProfileData } from "@/api/generated/label-suite.schemas";

import type { Notify } from "./notice";
import { checkProfileInfo, type ProfileInfoErrors } from "./profile-info-rules";

/** What the section draws and wires up. */
export interface ProfileInfoForm {
  /** The name as typed. */
  name: string;
  /** The contact as typed. */
  contact: string;
  /** Each field's sentence, if any. */
  errors: ProfileInfoErrors;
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

/**
 * Holds the section's fields and sends them.
 *
 * @param profile The stored profile the fields start from.
 * @param notify Shows the success toast.
 */
export function useProfileInfoForm(profile: ProfileData, notify: Notify): ProfileInfoForm {
  const { t } = useTranslation("profile");
  const queryClient = useQueryClient();
  const mutation = useUpdateCurrentProfile();
  const [name, setName] = useState(profile.name);
  const [contact, setContact] = useState(profile.contactInfo);
  const [errors, setErrors] = useState<ProfileInfoErrors>({});
  const [unavailable, setUnavailable] = useState(false);
  const sending = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const contactRef = useRef<HTMLInputElement>(null);

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current) return;
    const found = checkProfileInfo(name, contact);
    setErrors(found);
    if (found.name !== undefined) {
      nameRef.current?.focus();
      return;
    }
    if (found.contact !== undefined) {
      contactRef.current?.focus();
      return;
    }
    sending.current = true;
    setUnavailable(false);
    mutation.mutate(
      { data: { name: name.trim(), contactInfo: contact } },
      {
        onSuccess: (result) => {
          queryClient.setQueryData(getGetCurrentProfileQueryKey(), result);
          void queryClient.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
          setName(result.data.name);
          setContact(result.data.contactInfo);
          notify({ variant: "success", message: t("info.saved") });
        },
        onError: (error) => {
          if (isAuthError(error)) {
            void queryClient.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
          }
          setUnavailable(true);
        },
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  };

  return {
    name,
    contact,
    errors,
    unavailable,
    submitting: mutation.isPending,
    nameRef,
    contactRef,
    changeName: (value) => {
      setName(value);
      setErrors((current) => ({ ...current, name: undefined }));
    },
    changeContact: (value) => {
      setContact(value);
      setErrors((current) => ({ ...current, contact: undefined }));
    },
    submit,
  };
}
