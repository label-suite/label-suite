/**
 * Renders the role settings view for the tests beside it: a fresh query cache
 * (the app's own defaults), a router whose dashboard route draws a marker, a
 * one-toast host shaped like the shell's (a new notice replaces the old, the
 * trace id is drawn in the toast's trace slot), and a session recheck that
 * asks the mocked getCurrentSession, as the page does through features/auth.
 * The page's header and tabs are passed in the same way the page passes them.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render, type RenderResult } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

import { getCurrentSession } from "@/api/generated/label-suite";
import { createQueryClient } from "@/app/query-client";
import { TraceIdLine } from "@/components/trace-id-line";
import { Toast, ToastProvider, ToastViewport } from "@/components/ui/toast";

import { AdminTabs } from "../admin-tabs";
import type { AdminNotice, Notify } from "../notice";
import { RoleSettingsHeader } from "./role-settings-header";
import { RoleSettingsView, type RoleSettingsViewProps } from "./role-settings-view";

/** What a test gets back. */
export interface RenderedRoleSettings extends RenderResult {
  /** The query cache the view uses. */
  client: QueryClient;
  /** The current path. */
  location: () => string;
  /** Every notice the view asked for, in order. */
  notices: AdminNotice[];
  /** Switches the layout, as the window crossing 768px does; wrap it in `act`. */
  setLayout: (layout: RoleSettingsViewProps["layout"]) => void;
}

/** Options of {@link renderRoleSettings}. */
export type RenderRoleSettingsOptions = Partial<
  Pick<RoleSettingsViewProps, "sheetSide" | "layout">
>;

/** The session recheck the page does, against the mocked backend. */
async function recheck(): Promise<boolean> {
  try {
    const response = await getCurrentSession();
    return response.data.user.role === "super_admin";
  } catch {
    return false;
  }
}

/** Renders the view at /admin/role-settings with a toast host, recording the URL and the notices. */
export function renderRoleSettings(options: RenderRoleSettingsOptions = {}): RenderedRoleSettings {
  const client = createQueryClient();
  const notices: AdminNotice[] = [];
  let location = "";
  let setLayout: (layout: RoleSettingsViewProps["layout"]) => void = () => undefined;

  function LocationProbe() {
    location = useLocation().pathname;
    return null;
  }

  function Host() {
    const [shown, setShown] = useState<(AdminNotice & { key: number }) | null>(null);
    const [layout, changeLayout] = useState(options.layout ?? "table");
    setLayout = changeLayout;
    const notify: Notify = (notice) => {
      notices.push(notice);
      setShown((previous) => ({ ...notice, key: (previous?.key ?? 0) + 1 }));
    };
    return (
      <ToastProvider>
        <RoleSettingsView
          header={
            <>
              <RoleSettingsHeader />
              <AdminTabs current="roleSettings" />
            </>
          }
          notify={notify}
          recheck={recheck}
          sheetSide={options.sheetSide ?? "right"}
          layout={layout}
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
      <MemoryRouter useTransitions={false} initialEntries={["/admin/role-settings"]}>
        <LocationProbe />
        <Routes>
          <Route path="/admin/role-settings" element={<Host />} />
          <Route path="/dashboard/dashboard" element={<p>Dashboard page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    ...result,
    client,
    location: () => location,
    notices,
    setLayout: (layout) => {
      setLayout(layout);
    },
  };
}
