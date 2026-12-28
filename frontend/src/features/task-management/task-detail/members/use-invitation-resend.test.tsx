/**
 * Sending invitations again (spec task-invitations 「重寄邀請的畫面」; design D6;
 * ui-design §按下「重寄邀請」): each row waits for its own answer, a row that is
 * out sends nothing more, and focus moves only when nobody took it elsewhere.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { endSession } from "@/lib/session-signal";

import { memberRow } from "./member-fixtures.test-helper";
import { memberRowIds } from "./member-row-access";
import { useInvitationResend } from "./use-invitation-resend";
import type { MemberActionResult } from "./use-member-actions";
import { useMemberReport } from "./use-member-report";

const FIRST = memberRow({ kind: "invitation", status: "invited", name: null, email: "a@e.org" });
const SECOND = memberRow({ kind: "invitation", status: "invited", name: null, email: "b@e.org" });
const HEADING = "list-title";

const CHANGED: MemberActionResult = {
  ok: false,
  outcome: {
    place: "toast",
    key: "members.notices.changed",
    variant: "warning",
    refresh: true,
  },
};

/** The hook over answers the test gives, one per invitation, in any order. */
function setup() {
  const answers = new Map<string, (result: MemberActionResult) => void>();
  const resend = vi.fn(
    (id: string) =>
      new Promise<MemberActionResult>((resolve) => {
        answers.set(id, resolve);
      }),
  );
  const notify = vi.fn();
  const client = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  const { result } = renderHook(
    () => {
      const startReport = useMemberReport({ notify, onAccessLoss: vi.fn() });
      return useInvitationResend({ resend, startReport, headingId: HEADING });
    },
    { wrapper },
  );
  const press = (row: typeof FIRST) => {
    act(() => {
      result.current.onResend(row);
    });
  };
  const answer = async (row: typeof FIRST, given: MemberActionResult) => {
    await act(async () => {
      answers.get(row.id)?.(given);
      await Promise.resolve();
    });
  };
  return { result, resend, notify, press, answer, client };
}

/** The list's title and one button outside React, to watch where focus goes. */
function page(buttonId: string): { heading: HTMLElement; button: HTMLElement } {
  const heading = document.createElement("h2");
  heading.id = HEADING;
  heading.tabIndex = -1;
  const button = document.createElement("button");
  button.id = buttonId;
  document.body.append(heading, button);
  return { heading, button };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("useInvitationResend", () => {
  it("keeps each row waiting until its own answer", async () => {
    const { result, press, answer, notify } = setup();

    press(FIRST);
    press(SECOND);
    expect([...result.current.resending]).toEqual([FIRST.id, SECOND.id]);

    await answer(SECOND, { ok: true });
    expect([...result.current.resending]).toEqual([FIRST.id]);
    expect(notify).toHaveBeenCalledExactlyOnceWith({
      variant: "success",
      message: "邀請已重寄，先前的連結已失效",
      placement: "bottom-end",
    });

    await answer(FIRST, { ok: true });
    expect([...result.current.resending]).toEqual([]);
  });

  it("sends a row that is out only once, two presses in the same turn included", async () => {
    const { result, resend, press, answer } = setup();

    act(() => {
      result.current.onResend(FIRST);
      result.current.onResend(FIRST);
    });
    press(FIRST);
    expect(resend).toHaveBeenCalledExactlyOnceWith(FIRST.id);

    await answer(FIRST, { ok: true });
    press(FIRST);
    expect(resend).toHaveBeenCalledTimes(2);
  });

  it("puts focus on the list's title when the status had changed", async () => {
    const { press, answer } = setup();
    const { heading, button } = page(memberRowIds(FIRST.id).resend);
    button.focus();

    press(FIRST);
    await answer(FIRST, CHANGED);

    expect(heading).toHaveFocus();
  });

  it("leaves focus alone when the person went on to something else", async () => {
    const { press, answer } = setup();
    const { button } = page("something-else");

    press(FIRST);
    button.focus();
    await answer(FIRST, CHANGED);

    expect(button).toHaveFocus();
  });

  it("tells nobody about an answer that comes after the sign-in ended", async () => {
    const { result, press, answer, notify, client } = setup();

    press(FIRST);
    act(() => {
      endSession(client);
    });
    await answer(FIRST, { ok: true });

    expect(notify).not.toHaveBeenCalled();
    expect([...result.current.resending]).toEqual([]);
  });
});
