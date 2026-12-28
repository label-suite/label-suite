/**
 * The member actions' reads again (ui-design §資料來源; design D11, D13): each
 * mutation's invalidation list, the refusals sorted by code, and the impact
 * check that writes nothing.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { TASK_ID } from "../task-detail-fixtures.test-helper";
import {
  envelope,
  impactData,
  memberError,
  memberRow,
  memberUrl,
} from "./member-fixtures.test-helper";
import { useMemberActions } from "./use-member-actions";

const ID = "0f6c2d1a-0000-4000-8000-000000000123";
const OVERVIEW = `/api/v1/tasks/${TASK_ID}/task-member-overview`;
const SEARCH = `/api/v1/tasks/${TASK_ID}/task-member-search`;
const ROSTER = `/api/v1/tasks/${TASK_ID}/task-review-roster`;
const SETTINGS = `/api/v1/tasks/${TASK_ID}/task-settings-detail`;
const ROLES = "/api/v1/task-role-summary";
const PUBLISHING = `/api/v1/tasks/${TASK_ID}/task-overview`;
const TASK = `/api/v1/tasks/${TASK_ID}`;

function setup() {
  const client = createQueryClient();
  const spy = vi.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  const { result } = renderHook(() => useMemberActions(TASK_ID), { wrapper });
  const invalidated = () =>
    spy.mock.calls.map(([filters]) => {
      const key = filters?.queryKey;
      return Array.isArray(key) ? String(key[0]) : "";
    });
  return { actions: result.current, invalidated };
}

const OK = () => HttpResponse.json(envelope(memberRow()), { status: 201 });

describe("useMemberActions", () => {
  it("add invalidates the list, the search, the roster, the settings, the overview, the roles and the task", async () => {
    server.use(http.post(memberUrl("task-memberships"), OK));
    const { actions, invalidated } = setup();

    expect(await actions.add("u1", "annotator")).toEqual({ ok: true });
    expect(invalidated().sort()).toEqual(
      [OVERVIEW, SEARCH, ROSTER, SETTINGS, PUBLISHING, ROLES, TASK].sort(),
    );
  });

  it("invite invalidates the list, the roles and the task", async () => {
    server.use(http.post(memberUrl("task-member-invitations"), OK));
    const { actions, invalidated } = setup();

    expect(await actions.invite("new@example.com", "reviewer")).toEqual({ ok: true });
    expect(invalidated().sort()).toEqual([OVERVIEW, ROLES, TASK].sort());
  });

  it("a status change invalidates the list, the roster, the settings, the overview, the roles and the task", async () => {
    server.use(
      http.put(memberUrl(`task-membership-statuses/${ID}`), () =>
        HttpResponse.json(envelope(memberRow())),
      ),
    );
    const { actions, invalidated } = setup();

    expect(await actions.setStatus(ID, "disabled")).toEqual({ ok: true });
    expect(invalidated().sort()).toEqual(
      [OVERVIEW, ROSTER, SETTINGS, PUBLISHING, ROLES, TASK].sort(),
    );
  });

  it("removing a membership invalidates like a status change", async () => {
    server.use(
      http.delete(
        memberUrl(`task-memberships/${ID}`),
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    const { actions, invalidated } = setup();

    expect(await actions.remove({ kind: "membership", id: ID })).toEqual({ ok: true });
    expect(invalidated().sort()).toEqual(
      [OVERVIEW, ROSTER, SETTINGS, PUBLISHING, ROLES, TASK].sort(),
    );
  });

  it("withdrawing an invitation uses its own endpoint and only the list, roles and task", async () => {
    server.use(
      http.delete(
        memberUrl(`task-member-invitations/${ID}`),
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    const { actions, invalidated } = setup();

    expect(await actions.remove({ kind: "invitation", id: ID })).toEqual({ ok: true });
    expect(invalidated().sort()).toEqual([OVERVIEW, ROLES, TASK].sort());
  });

  it("sending an invitation again invalidates the list, the roles and the task", async () => {
    const sent = vi.fn();
    server.use(
      http.post(
        memberUrl(`task-member-invitations/${ID}/task-member-invitation-mails`),
        async ({ request }) => {
          sent(await request.text());
          return OK();
        },
      ),
    );
    const { actions, invalidated } = setup();

    expect(await actions.resend(ID)).toEqual({ ok: true });
    expect(sent).toHaveBeenCalledExactlyOnceWith("");
    expect(invalidated().sort()).toEqual([OVERVIEW, ROLES, TASK].sort());
  });

  it("a refusal that changed the list reads the list and search again, not the roles", async () => {
    server.use(
      http.post(memberUrl("task-memberships"), () => memberError(409, "TASK_MEMBER_DUPLICATE")),
    );
    const { actions, invalidated } = setup();

    const result = await actions.add("u1", "annotator");

    expect(result).toEqual({
      ok: false,
      outcome: {
        place: "toast",
        key: "members.notices.duplicate",
        variant: "warning",
        refresh: true,
      },
    });
    expect(invalidated().sort()).toEqual([OVERVIEW, SEARCH].sort());
  });

  it("a refusal that changed nothing reads nothing again", async () => {
    server.use(
      http.post(memberUrl("task-member-invitations"), () =>
        memberError(503, "TASK_MEMBER_INVITATION_NOT_SENT"),
      ),
    );
    const { actions, invalidated } = setup();

    const result = await actions.invite("new@example.com", "reviewer");

    expect(result.ok).toBe(false);
    expect(invalidated()).toEqual([]);
  });

  it("checks the impact without invalidating anything", async () => {
    server.use(
      http.get(memberUrl(`task-membership-impacts/${ID}`), () =>
        HttpResponse.json(envelope(impactData({ annotatorShortfall: true }))),
      ),
    );
    const { actions, invalidated } = setup();

    expect(await actions.checkImpact(ID)).toEqual({
      ok: true,
      impact: impactData({ annotatorShortfall: true }),
    });
    expect(invalidated()).toEqual([]);
  });

  it("words a failed impact check with its own sentence", async () => {
    server.use(
      http.get(memberUrl(`task-membership-impacts/${ID}`), () =>
        memberError(500, "INTERNAL_ERROR"),
      ),
    );
    const { actions } = setup();

    const result = await actions.checkImpact(ID);

    expect(result.ok ? null : result.outcome.key).toBe("members.notices.impactFailed");
  });
});
