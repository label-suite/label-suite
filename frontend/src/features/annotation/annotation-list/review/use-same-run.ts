/**
 * Keeps what a reviewer sees of one round (reviewer-list-summary design D12;
 * ui-design §兩個回應不是同一次執行). Each read has a moment of its own, and a
 * round may be published, or the task go back to draft, in between. What is of
 * another run than the summary is not drawn; once nothing is being read any more
 * everything is read once again, and when that does not help it is a failure.
 */
import { useEffect, useState } from "react";

/** What {@link useSameRun} compares. */
export interface RunComparison {
  /** Which task and stage; another one starts over. */
  scope: string;
  /** The run of the summary; undefined while it is not known. */
  runId: string | null | undefined;
  /** The runs of everything else that was read. */
  others: readonly (string | null)[];
  /** One of the reads is under way. */
  isReading: boolean;
  /** Reads all of it again. */
  reread: () => void;
}

/**
 * How far the matter has come: nothing was wrong, everything is being read again
 * because of it, or that did not help.
 */
type Phase = "fresh" | "rereading" | "failed";

/**
 * Compares the runs, and reads again once when they differ.
 *
 * @returns Whether they still differed after that. It stays so until a reading
 *   that ends with one run, so that 「重試」 keeps its place while it works.
 */
export function useSameRun({ scope, runId, others, isReading, reread }: RunComparison): boolean {
  const [known, setKnown] = useState<{ scope: string; phase: Phase }>({ scope, phase: "fresh" });
  const phase = known.scope === scope ? known.phase : "fresh";
  const differs = runId !== undefined && others.some((other) => other !== runId);
  const isSettled = runId !== undefined && !isReading;

  useEffect(() => {
    if (!isSettled) return;
    if (!differs) {
      if (phase !== "fresh") setKnown({ scope, phase: "fresh" });
    } else if (phase === "fresh") {
      setKnown({ scope, phase: "rereading" });
      reread();
    } else if (phase === "rereading") {
      setKnown({ scope, phase: "failed" });
    }
  }, [isSettled, differs, phase, scope, reread]);

  return phase === "failed" && (differs || isReading);
}
