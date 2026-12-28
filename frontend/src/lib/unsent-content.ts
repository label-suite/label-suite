/**
 * What the forms on the page hold and nobody has sent yet (dataset-classify
 * design D17): the one place that is asked when another account is signed in,
 * to know whether something was lost. A form that lives only as long as its
 * page reports here; what outlives the page (New Task, a task's settings)
 * marks its workspace tab instead. Reporting asks nobody anything on leaving.
 */
import { useEffect, useMemo, useRef } from "react";

/** One form's content. */
interface Held {
  /** It is on its way to the platform, so it is not lost. */
  sent: boolean;
}

const held = new Set<Held>();

/** Whether a form on the page holds something that was not sent. */
export function hasUnsentContent(): boolean {
  return [...held].some(({ sent }) => !sent);
}

/** What a form tells about its request; both are for the request's own options and callbacks. */
export interface UnsentContent {
  /** The request has left; one held back never calls it (`ApiFetchOptions.onSent`). */
  onSent: () => void;
  /** The request is over: what is still in the form counts again. */
  onSettled: () => void;
}

/** Reports the calling form's content while `unsent` is true and the form is on the page. */
export function useUnsentContent(unsent: boolean): UnsentContent {
  const content = useRef<Held>({ sent: false });

  useEffect(() => {
    if (!unsent) return;
    const mine = content.current;
    held.add(mine);
    return () => {
      held.delete(mine);
    };
  }, [unsent]);

  return useMemo(
    () => ({
      onSent: () => {
        content.current.sent = true;
      },
      onSettled: () => {
        content.current.sent = false;
      },
    }),
    [],
  );
}
