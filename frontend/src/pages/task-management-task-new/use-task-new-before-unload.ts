import { useEffect } from "react";

/**
 * Lets the browser ask before F5 or closing the browser tab while New Task
 * has unsaved work and no creation has succeeded (ui-design §進入、離開與返回;
 * clarification Q4). The words are the browser's own; nothing is registered
 * otherwise, so an untouched page reloads without a question.
 *
 * @param armed Whether the page differs from a blank step one and no creation succeeded.
 */
export function useTaskNewBeforeUnload(armed: boolean): void {
  useEffect(() => {
    if (!armed) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => {
      window.removeEventListener("beforeunload", ask);
    };
  }, [armed]);
}
