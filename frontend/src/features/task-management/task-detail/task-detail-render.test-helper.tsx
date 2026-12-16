/**
 * Test helper: renders a task detail component inside a memory router, since
 * the breadcrumb and the blocked screens link with React Router. Only the
 * tests beside it import this file.
 */
import { render, type RenderResult } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";

/** Renders `ui` at `url` inside a memory router. */
export function renderInRouter(
  ui: ReactNode,
  url = "/task-management/task-detail?task_id=T",
): RenderResult {
  return render(
    <MemoryRouter useTransitions={false} initialEntries={[url]}>
      {ui}
    </MemoryRouter>,
  );
}
