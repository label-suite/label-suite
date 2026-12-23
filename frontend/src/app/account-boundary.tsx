import { Fragment, useEffect, useState, type ReactNode } from "react";

import { PageBackdrop, useCachedSessionState } from "@/features/auth";
import { onAccountChange } from "@/lib/account-change";

/** Props of {@link AccountBoundary}. */
export interface AccountBoundaryProps {
  /** What is drawn for the signed-in account. */
  children: ReactNode;
}

/**
 * Everything drawn for a signed-in account, the shell included, starts anew
 * for another one (dataset-classify design D17): no open form, dialog, menu
 * or focus of the previous account survives, whichever page it is on. From
 * the moment the change is known until the new account is, only the page
 * background is drawn. It sits under RequireAuthRoute, so the public pages
 * and the link landings, which change the account themselves, stay mounted.
 */
export function AccountBoundary({ children }: AccountBoundaryProps) {
  const session = useCachedSessionState();
  const accountId = session?.kind === "signedIn" ? session.user.id : null;
  const [left, setLeft] = useState<string | null>(null);

  useEffect(
    () =>
      onAccountChange(() => {
        setLeft(accountId);
      }),
    [accountId],
  );

  if (accountId !== null && left === accountId) return <PageBackdrop />;
  return <Fragment key={accountId}>{children}</Fragment>;
}
