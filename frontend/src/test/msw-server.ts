/**
 * The MSW server shared by every test (design D11, clarification Q6).
 *
 * The defaults are Orval's generated handlers, which match `*\/api/v1/health`
 * from any origin and answer with faker data. They are only a floor that
 * proves a request was intercepted: tests add the fixed fixtures from
 * envelope-fixtures.ts with `server.use()`, which MSW matches first.
 *
 * One handler comes before that floor and survives `resetHandlers`: the
 * dashboard's entry-access read, answering both cells open. The generated
 * mock answers it with a random `success`, and the envelope check requires
 * `true`, so a test that does not script it would fail at random
 * (profile-permission-narrowing design D19).
 */
import { setupServer } from "msw/node";

import { getLabelSuiteAPIMock } from "@/api/generated/label-suite.msw";

import { dashboardEntryAccessHandler } from "./dashboard-fixtures";

export const server = setupServer(dashboardEntryAccessHandler(), ...getLabelSuiteAPIMock());
