/**
 * What happens when the backend refuses a page: a `403 PERMISSION_DENIED`, or
 * a `401` the HTTP boundary could not recover. A `403 CSRF_FAILED` is not a
 * loss of access and never reaches here. The caller reports only those
 * refusals; the hook drops the cached reads the page names, asks the session
 * again through the page's own `recheck`, and exposes the answer as
 * {@link AccessOutcome}. It never throws: a recheck that fails is `failed`.
 */
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

/** Picks, by query key, the cached reads a page drops once access is lost. */
export type QueryKeyPicker = (queryKey: QueryKey) => boolean;

/** Where the recheck stands. */
export type AccessOutcome = "idle" | "checking" | "allowed" | "denied" | "failed";

/** Options of {@link useAccessLoss}. */
export interface AccessLossOptions {
  /** The cached reads to drop once access is lost. */
  clears: QueryKeyPicker;
  /**
   * Asks the session again. Resolves true when the person may still use the
   * page, false when refused; a thrown error is a failed recheck.
   */
  recheck: () => Promise<boolean>;
  /**
   * Opens the next `report` for another recheck after `allowed` or `failed`.
   * Never after `denied`. Off by default: one recheck only.
   */
  rearm?: boolean;
}

/** Whether the page has lost access, and the way to report it. */
export interface AccessLoss {
  /** Access was reported lost: read nothing more and show no protected data. */
  lost: boolean;
  /** The recheck answered that the person may still use the page. */
  stillAllowed: boolean;
  /** Where the recheck stands. */
  outcome: AccessOutcome;
  /** Reports the loss: drops the named caches and starts the recheck. */
  report: () => void;
  /** Back to `idle` with `lost` false; rechecks that started earlier are discarded. */
  reset: () => void;
}

/** Tracks a lost access for one page. */
export function useAccessLoss({ clears, recheck, rearm = false }: AccessLossOptions): AccessLoss {
  const client = useQueryClient();
  const [lost, setLost] = useState(false);
  const [outcome, setOutcome] = useState<AccessOutcome>("idle");
  const armed = useRef(true);
  const generation = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const report = useCallback(() => {
    setLost(true);
    client.removeQueries({ predicate: ({ queryKey }) => clears(queryKey) });
    if (!armed.current) return;
    armed.current = false;
    generation.current += 1;
    const mine = generation.current;
    setOutcome("checking");
    const settle = (next: AccessOutcome) => {
      if (!mounted.current || generation.current !== mine) return;
      armed.current = rearm && next !== "denied";
      setOutcome(next);
    };
    new Promise<boolean>((resolve) => {
      resolve(recheck());
    }).then(
      (still) => {
        settle(still ? "allowed" : "denied");
      },
      () => {
        settle("failed");
      },
    );
  }, [client, clears, recheck, rearm]);

  const reset = useCallback(() => {
    generation.current += 1;
    armed.current = true;
    setLost(false);
    setOutcome("idle");
  }, []);

  return { lost, stillAllowed: outcome === "allowed", outcome, report, reset };
}
