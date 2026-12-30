/**
 * What a decision that stands changes in what was read (final-exceptions
 * ui-design §資料來源). It goes through the cache and not through the page that
 * sent it: that one may be gone, and another one may show the list by now.
 */
import type { QueryClient } from "@tanstack/react-query";

import type { ApiResponse } from "@/api/mutator";
import type {
  ExceptionItemContentData,
  ExceptionItemDataPage,
} from "@/api/generated/label-suite.schemas";

import { dropAnnotationListReads } from "../../annotation-list/annotation-list-cache";
import { frameKey, queueKey, type WorkspaceScope } from "../annotation-workspace-cache";
import type { ExceptionAction } from "./exception-outcome";
import type { ExceptionFrameAnswer } from "./exception-reads";

/** A key without its language and what comes after it. */
const everyLanguage = (key: readonly unknown[]) => key.slice(0, 5);

/** Reads the frame and the left column again, where a page shows them. */
export function rereadExceptions(client: QueryClient, scope: WorkspaceScope): void {
  for (const queryKey of [everyLanguage(frameKey(scope, "")), everyLanguage(queueKey(scope, ""))])
    void client.refetchQueries({ queryKey, type: "active" });
}

/**
 * Takes what he settled out of the left column at once, in every language: with
 * an answer of his own that is everything of its output type in the unit. What is
 * being read may be older than the decision, so it is given up; {@link
 * rereadExceptions} reads it again.
 *
 * @param client The app's query cache.
 * @param scope The task, the role and the stage.
 * @param content What he settled.
 * @param action What he decided.
 * @param pendingCount How many are left, as the platform says.
 */
export async function dropSettled(
  client: QueryClient,
  scope: WorkspaceScope,
  content: ExceptionItemContentData,
  action: ExceptionAction | null,
  pendingCount: number,
): Promise<void> {
  const queue = everyLanguage(queueKey(scope, ""));
  const frames = everyLanguage(frameKey(scope, ""));
  // Giving up puts back what was there before the read began, so it comes first.
  await Promise.all([
    client.cancelQueries({ queryKey: queue }),
    client.cancelQueries({ queryKey: frames }),
  ]);
  const { exceptionId, unitId, items, openItem } = content;
  const type = items[openItem]?.outputType;
  client.setQueriesData<ApiResponse<{ data: ExceptionItemDataPage }>>(
    { queryKey: queue },
    (page) => {
      if (page === undefined) return undefined;
      const left = page.data.items.filter((row) =>
        action === "custom"
          ? row.unitId !== unitId || row.outputType !== type
          : row.exceptionId !== exceptionId,
      );
      return { ...page, data: { ...page.data, items: left, total: pendingCount } };
    },
  );
  client.setQueriesData<ExceptionFrameAnswer>({ queryKey: frames }, (answered) =>
    answered === undefined ? undefined : { frame: { ...answered.frame, pendingCount } },
  );
  // The unit may be settled now, and a reviewer's list of the task says so.
  dropAnnotationListReads(client, scope.taskId);
}
