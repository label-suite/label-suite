import { Fragment, useEffect, useState, type ReactNode } from "react";

import { PageBackdrop, useCachedSessionState } from "@/features/auth";

import { onLeavePages } from "./account-change";

/** Props of {@link AccountBoundary}. */
export interface AccountBoundaryProps {
  /** What is drawn for the signed-in account. */
  children: ReactNode;
}

/** The account drawn for, and how many times another one took over. */
interface Drawn {
  accountId: string | null;
  turn: number;
}

/**
 * Everything drawn for a signed-in account, the shell included, starts anew
 * for another one (dataset-classify design D17): no open form, dialog, menu
 * or focus of the previous account survives, whichever page it is on. From
 * the moment the change is known until the new account is, only the page
 * background is drawn. It sits under RequireAuthRoute, so the public pages
 * and the link landings, which change the account themselves, stay mounted.
 *
 * Only one known account after another starts anew. The first answer, the
 * same account again and nobody signed in leave everything mounted.
 */
export function AccountBoundary({ children }: AccountBoundaryProps) {
  const session = useCachedSessionState();
  const accountId = session?.kind === "signedIn" ? session.user.id : null;
  const [left, setLeft] = useState<string | null>(null);
  const [drawn, setDrawn] = useState<Drawn>({ accountId, turn: 0 });

  // Told while drawing, so the previous pages are never drawn for the new account.
  if (accountId !== null && accountId !== drawn.accountId) {
    setDrawn({ accountId, turn: drawn.accountId === null ? drawn.turn : drawn.turn + 1 });
  }

  useEffect(
    () =>
      onLeavePages(() => {
        setLeft(accountId);
      }),
    [accountId],
  );

  if (accountId !== null && left === accountId) return <PageBackdrop />;
  return <Fragment key={drawn.turn}>{children}</Fragment>;
}
