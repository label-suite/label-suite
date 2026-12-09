/**
 * N3 gate (design D4): the return type of apiFetch must flow through the
 * Orval-generated client unchanged, so every generated hook hands callers
 * `{ data, meta }` and fails with ApiError. If Orval annotated the generated
 * request function with its own return type, ApiResponse<T> would be lost.
 */
import { describe, expect, expectTypeOf, it } from "vitest";

import type { ApiError } from "./api-error";
import {
  createEmailChange,
  createEmailChangeResend,
  createEmailChangeVerification,
  getCurrentProfileAvatar,
  getHealth,
  updateCurrentProfileAvatar,
  useGetHealth,
} from "./generated/label-suite";
import type {
  DashboardEntryAccessData,
  EmailChangeRequest,
  EmailChangeVerificationRequest,
  HealthData,
  PendingEmailChangeData,
  PendingEmailChangeDataResponse,
  ProfileData,
  SessionUserData,
} from "./generated/label-suite.schemas";
import generatedClientSource from "./generated/label-suite.ts?raw";
import type { ResponseMeta } from "./mutator";

/**
 * Calling the hook from a wrapper lets TypeScript infer TData from the hook's
 * defaults. `ReturnType<typeof useGetHealth>` would substitute `unknown` for
 * the generic instead (clarification Q20). The wrapper is named like a hook so
 * the rules-of-hooks lint accepts the call; it is only inspected, never run.
 */
const useHealthQuery = () => useGetHealth();

describe("generated profile avatar types", () => {
  it("requires a nullable avatar URL on both views of the signed-in account", () => {
    expectTypeOf<Pick<ProfileData, "avatarUrl">>().toEqualTypeOf<{ avatarUrl: string | null }>();
    expectTypeOf<Pick<SessionUserData, "avatarUrl">>().toEqualTypeOf<{
      avatarUrl: string | null;
    }>();
  });

  it("returns binary data on download and the profile with metadata on upload", () => {
    expectTypeOf(getCurrentProfileAvatar).returns.resolves.toEqualTypeOf<Blob>();
    expectTypeOf(updateCurrentProfileAvatar).returns.resolves.toEqualTypeOf<{
      data: ProfileData;
      meta: ResponseMeta;
    }>();
  });
});

describe("generated dashboard entry access type", () => {
  it("requires the two booleans and nothing else", () => {
    expectTypeOf<DashboardEntryAccessData>().toEqualTypeOf<{
      canCreateTask: boolean;
      canViewTaskList: boolean;
    }>();
  });
});

describe("generated profile permission flag", () => {
  it("requires a boolean canEdit on the profile", () => {
    expectTypeOf<Pick<ProfileData, "canEdit">>().toEqualTypeOf<{ canEdit: boolean }>();
  });
});

describe("generated health client", () => {
  it("exposes the health payload together with the response meta", () => {
    expectTypeOf(useHealthQuery)
      .returns.toHaveProperty("data")
      .toEqualTypeOf<{ data: HealthData; meta: ResponseMeta } | undefined>();
  });

  it("reports failures as ApiError", () => {
    expectTypeOf(useHealthQuery).returns.toHaveProperty("error").toEqualTypeOf<ApiError | null>();
  });

  it("returns what apiFetch returns from the request function", () => {
    expectTypeOf(getHealth).returns.resolves.toEqualTypeOf<{
      data: HealthData;
      meta: ResponseMeta;
    }>();
  });

  it("leaves the request function without an Orval return type annotation", () => {
    const declaration = /export const getHealth = (?:async\s*)?\(([^)]*)\)\s*(:[^=]*)?=>/.exec(
      generatedClientSource,
    );

    expect(declaration, "getHealth declaration not found in the generated client").not.toBeNull();
    expect(declaration?.[2]).toBeUndefined();
  });
});

describe("generated Email change types (email-change api-contract)", () => {
  it("gives PendingEmailChangeData exactly the new Email and the cooldown seconds", () => {
    expectTypeOf<PendingEmailChangeData>().toEqualTypeOf<{
      email: string;
      resendAvailableInSeconds: number;
    }>();
    expectTypeOf<PendingEmailChangeDataResponse>()
      .toHaveProperty("data")
      .toEqualTypeOf<PendingEmailChangeData>();
  });

  it("makes the profile's two new fields required, the pending change nullable", () => {
    expectTypeOf<Pick<ProfileData, "emailChangeAvailable" | "pendingEmailChange">>().toEqualTypeOf<{
      emailChangeAvailable: boolean;
      pendingEmailChange: PendingEmailChangeData | null;
    }>();
  });

  it("makes the profile's canEdit a required, non-null boolean", () => {
    expectTypeOf<Pick<ProfileData, "canEdit">>().toEqualTypeOf<{ canEdit: boolean }>();
  });

  it("takes the new Email with an optional current password, and only the token to verify", () => {
    expectTypeOf<EmailChangeRequest>().toEqualTypeOf<{
      newEmail: string;
      currentPassword?: string | null;
    }>();
    expectTypeOf<EmailChangeVerificationRequest>().toEqualTypeOf<{ token: string }>();
  });

  it("returns the pending change with the meta from submit and resend, nothing from verify", () => {
    expectTypeOf(createEmailChange).returns.resolves.toEqualTypeOf<{
      data: PendingEmailChangeData;
      meta: ResponseMeta;
    }>();
    expectTypeOf(createEmailChangeResend).returns.resolves.toEqualTypeOf<{
      data: PendingEmailChangeData;
      meta: ResponseMeta;
    }>();
    expectTypeOf(createEmailChangeVerification).returns.resolves.toBeVoid();
  });
});
