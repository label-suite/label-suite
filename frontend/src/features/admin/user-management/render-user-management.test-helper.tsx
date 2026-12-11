/**
 * Renders the user management view for the tests beside it: a fresh query
 * cache (the app's own defaults), a router at `url` that reports where it is
 * and can be moved from outside,
 * and a one-toast host shaped like the shell's (a new notice replaces the
 * old, and its trace id is drawn in the toast's trace slot), so a test reads
 * the toast the way a person would.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render, type RenderResult } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { vi, type Mock } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { TraceIdLine } from "@/components/trace-id-line";
import { Toast, ToastProvider, ToastViewport } from "@/components/ui/toast";
import { SAMPLE_ADMIN } from "@/test/session-fixtures";

import type { AdminNotice, Notify } from "../notice";
import { UserManagementView } from "./user-management-view";

/** What a test gets back. */
export interface RenderedView extends RenderResult {
  /** The query cache the view uses. */
  client: QueryClient;
  /** The current path and query string. */
  location: () => string;
  /** Moves the router to `to` from outside the view, as going back would; wrap it in `act`. */
  navigate: (to: string) => void;
  /** Every notice the view asked for, in order. */
  notices: AdminNotice[];
  /** Called when the view forgets the session. */
  onSignedOut: Mock<() => void>;
}

/** Options of {@link renderUserManagement}. */
export interface RenderOptions {
  /** Where the router starts; the page's own path by default. */
  url?: string;
  /** The signed-in admin's id; SAMPLE_ADMIN's by default. */
  currentUserId?: string;
  /** Which edge the history panel comes from. */
  sheetSide?: "right" | "bottom";
}

/** Renders the view with a toast host, and records the URL and the notices. */
export function renderUserManagement(options: RenderOptions = {}): RenderedView {
  const client = createQueryClient();
  const notices: AdminNotice[] = [];
  const onSignedOut = vi.fn<() => void>();
  let location = "";
  let navigate: (to: string) => void = () => undefined;

  function LocationProbe() {
    const current = useLocation();
    location = `${current.pathname}${current.search}`;
    const routerNavigate = useNavigate();
    navigate = (to) => {
      void routerNavigate(to);
    };
    return null;
  }

  function Host() {
    const [shown, setShown] = useState<(AdminNotice & { key: number }) | null>(null);
    const notify: Notify = (notice) => {
      notices.push(notice);
      setShown((previous) => ({ ...notice, key: (previous?.key ?? 0) + 1 }));
    };
    return (
      <ToastProvider>
        <UserManagementView
          notify={notify}
          currentUserId={options.currentUserId ?? SAMPLE_ADMIN.id}
          onSignedOut={onSignedOut}
          sheetSide={options.sheetSide ?? "right"}
        />
        {shown === null ? null : (
          <Toast
            key={shown.key}
            variant={shown.variant}
            message={shown.message}
            description={shown.description}
            trace={<TraceIdLine traceId={shown.traceId ?? null} />}
            onOpenChange={(open) => {
              if (!open) setShown(null);
            }}
          />
        )}
        <ToastViewport />
      </ToastProvider>
    );
  }

  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        useTransitions={false}
        initialEntries={[options.url ?? "/admin/user-management"]}
      >
        <LocationProbe />
        <Host />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    ...result,
    client,
    location: () => location,
    navigate: (to) => {
      navigate(to);
    },
    notices,
    onSignedOut,
  };
}
