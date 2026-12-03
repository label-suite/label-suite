/**
 * Test helper: the profile section and the two Email change states switched
 * the way ProfilePage switches them (ui-design.md §元件樹; design decision 12),
 * fed by the real profile query and the page's useEmailChange hook. Only the
 * Email change tests reach this file, through email-change.test-helper.tsx; it
 * never reaches the bundle.
 */
import { useState } from "react";

import { useGetCurrentProfile } from "@/api/generated/label-suite";
import { SPEC_MEMBER } from "@/test/session-fixtures";

import { profileQueryKey } from "../profile-query";
import { EmailChangeView } from "./email-change-view";
import { EmailSentView } from "./email-sent-view";
import type { ProfileNotice } from "../notice";
import { ProfileInfoSection } from "../profile-info-section";
import { useEmailChange } from "./use-email-change";

/** Props of {@link EmailChangeTestPage}. */
export interface EmailChangeTestPageProps {
  /** Receives every toast the page asks for. */
  onNotice: (notice: ProfileNotice) => void;
}

/** The three screens of the profile page that the Email change touches. */
export function EmailChangeTestPage({ onNotice }: EmailChangeTestPageProps) {
  const profile = useGetCurrentProfile(
    { "X-Expected-Account-Id": SPEC_MEMBER.id },
    {
      query: { queryKey: profileQueryKey(SPEC_MEMBER.id), staleTime: Number.POSITIVE_INFINITY },
    },
  );
  const [notify] = useState(() => onNotice);
  const data = profile.data?.data;
  const emailChange = useEmailChange(SPEC_MEMBER.id, data, notify);
  if (data === undefined) return null;
  if (emailChange.view === "emailChange") {
    return <EmailChangeView hasPassword={data.hasPassword} emailChange={emailChange} />;
  }
  if (emailChange.view === "emailSent") {
    return <EmailSentView canResend={data.emailChangeAvailable} emailChange={emailChange} />;
  }
  return (
    <ProfileInfoSection
      profile={data}
      account={{
        id: SPEC_MEMBER.id,
        name: data.name,
        email: "",
        isCurrent: () => true,
        updateSession: () => undefined,
      }}
      notify={notify}
      emailChange={emailChange}
    />
  );
}
