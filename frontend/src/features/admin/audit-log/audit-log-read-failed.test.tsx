/**
 * The failed-read banner shared by the two audit drawers (admin-review-refactors
 * design D-2): the admin area's sentence, the trace id line and 「重試」.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/api-error";

import { AuditLogReadFailed } from "./audit-log-read-failed";

describe("AuditLogReadFailed", () => {
  it("shows the unavailable sentence and the trace id of the error", () => {
    const error = new ApiError({ kind: "http", message: "boom", status: 500, traceId: "9c1d7e2a" });
    render(<AuditLogReadFailed error={error} onRetry={() => undefined} />);

    expect(screen.getByText("平台暫時沒有回應，請稍後再試。")).toBeInTheDocument();
    expect(screen.getByText(/追蹤碼/)).toBeInTheDocument();
    expect(screen.getByText("9c1d7e2a")).toBeInTheDocument();
  });

  it("shows no trace id line when the error carries none", () => {
    render(<AuditLogReadFailed error={new Error("x")} onRetry={() => undefined} />);

    expect(screen.getByText("平台暫時沒有回應，請稍後再試。")).toBeInTheDocument();
    expect(screen.queryByText(/追蹤碼/)).toBeNull();
  });

  it("calls onRetry when 重試 is pressed", async () => {
    const onRetry = vi.fn();
    render(<AuditLogReadFailed error={new Error("x")} onRetry={onRetry} />);

    await userEvent.click(screen.getByRole("button", { name: "重試" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
