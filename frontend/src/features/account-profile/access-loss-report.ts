/**
 * How a refused write reaches the page (profile-permission-narrowing design D7,
 * D14). The page owns the access recheck, so a form that is refused with
 * `401` or `403 PERMISSION_DENIED` only tells the page; it keeps no sentence of
 * its own for it. The default does nothing, for a section drawn on its own.
 */
import { createContext, useContext } from "react";

const AccessLossContext = createContext<() => void>(() => undefined);

/** Gives the sections below it the page's way to report a refused write. */
export const AccessLossProvider = AccessLossContext.Provider;

/** The page's way to report a refused write; call it once per refusal. */
export function useReportAccessLoss(): () => void {
  return useContext(AccessLossContext);
}
