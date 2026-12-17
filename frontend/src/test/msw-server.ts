/**
 * The MSW server shared by every test (design D11, clarification Q6).
 *
 * The defaults are Orval's generated handlers, which match `*\/api/v1/health`
 * from any origin and answer with faker data. They are only a floor that
 * proves a request was intercepted: tests add the fixed fixtures from
 * envelope-fixtures.ts with `server.use()`, which MSW matches first.
 *
 * Two handlers come before that floor and survive `resetHandlers`. The first is the
 * dashboard's entry-access read, answering both cells open. The generated
 * mock answers it with a random `success`, and the envelope check requires
 * `true`, so a test that does not script it would fail at random
 * (profile-permission-narrowing design D19). The task-role summary has the
 * same kind of floor, answering no task role, so the sidebar and the
 * dashboard of a test that does not script it are never random.
 */
import { setupServer } from "msw/node";

import { getLabelSuiteAPIMock } from "@/api/generated/label-suite.msw";

import { dashboardEntryAccessHandler } from "./dashboard-fixtures";
import { taskRoleSummaryHandler } from "./task-role-fixtures";

export const server = setupServer(
  dashboardEntryAccessHandler(),
  taskRoleSummaryHandler(),
  ...getLabelSuiteAPIMock(),
);
