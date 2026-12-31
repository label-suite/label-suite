/** The platform's calls about the units that wait for a project leader (leader-rulings api-contract). */
import type { QueryClient } from "@tanstack/react-query";

import { listLeaderRulings, updateLeaderRuling } from "@/api/generated/label-suite";
import type { ApiRange } from "@/lib/use-page-params";

import { NEVER_GIVEN_UP, guardedRead } from "../guarded-read";
import { readRulingUnit, type LeaderScope } from "./leader-reads";
import type { RulingPlatform } from "./send-leader-ruling";

/** Reads a page of the list for itself: it says which units there are, and nothing of an answer. */
export function listPage(client: QueryClient, { taskId, runType }: LeaderScope, range: ApiRange) {
  return guardedRead(client, NEVER_GIVEN_UP, (signal) =>
    listLeaderRulings(taskId, "project_leader", { runType, ...range }, undefined, signal),
  );
}

/** The platform, for one unit. */
export function platformOf(
  client: QueryClient,
  scope: LeaderScope,
  unitId: string,
): RulingPlatform {
  const { taskId, runType } = scope;
  return {
    send: (body) =>
      guardedRead(client, NEVER_GIVEN_UP, (signal) =>
        updateLeaderRuling(taskId, "project_leader", unitId, body, { runType }, undefined, signal),
      ),
    read: async () => {
      const { unit } = await readRulingUnit(client, scope, unitId, NEVER_GIVEN_UP);
      return { revision: unit.reviewRevision };
    },
    list: () => listPage(client, scope, { limit: 20, offset: 0 }),
  };
}
