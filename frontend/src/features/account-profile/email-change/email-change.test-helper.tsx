/**
 * Test helper: renders the Email change screens (email-change-page.test-helper)
 * with the profile already read and a fresh cache. Only the Email change tests
 * import this file; it never reaches the bundle.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render } from "@testing-library/react";

import type { ProfileData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { SPEC_MEMBER } from "@/test/session-fixtures";

import { profileQueryKey } from "../profile-query";
import { EmailChangeTestPage } from "./email-change-page.test-helper";
import type { ProfileNotice } from "../notice";

/** What a rendered page records. */
export interface EmailChangePage {
  /** The cache the page reads the profile from. */
  client: QueryClient;
  /** Every toast the page asked for, in order. */
  notices: ProfileNotice[];
}

/** Renders the page with `profile` already read and a fresh cache. */
export function renderEmailChangePage(profile: ProfileData): EmailChangePage {
  const client = createQueryClient();
  const notices: ProfileNotice[] = [];
  client.setQueryData(profileQueryKey(SPEC_MEMBER.id), {
    data: profile,
    meta: { traceId: "t", timestamp: "x" },
  });
  render(
    <QueryClientProvider client={client}>
      <EmailChangeTestPage
        onNotice={(notice) => {
          notices.push(notice);
        }}
      />
    </QueryClientProvider>,
  );
  return { client, notices };
}
