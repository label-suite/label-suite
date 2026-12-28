/**
 * Renders the task list view for the tests beside it: a fresh query cache (the
 * app's own defaults), a router at `url` that reports where it is, and a
 * one-toast host shaped like the shell's (a new notice replaces the old). Each
 * test supplies the MSW handlers; the page layer (tab marks, the blocked
 * screen) is exercised in src/app/task-list-page.*.test.tsx.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render, type RenderResult } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from "react-router";

import { createQueryClient } from "@/app/query-client";
import { Toast, ToastProvider, ToastViewport, type ToastNotice } from "@/components/ui/toast";

import { TaskListView } from "./task-list-view";
import { useTaskList } from "./use-task-list";

/** The task list's own path. */
export const LIST_PATH = "/task-management/task-list";

/** What a test gets back. */
export interface RenderedTaskList extends RenderResult {
  /** The query cache the view uses. */
  client: QueryClient;
  /** The current path and query string. */
  location: () => string;
  /** The last navigation's type. */
  navigation: () => string;
  /** The router state of the current location. */
  state: () => unknown;
  /** Moves the router from outside the view; wrap it in `act`. */
  navigate: (to: string) => void;
  /** Every notice the view asked for, in order. */
  notices: ToastNotice[];
}

/** Options of {@link renderTaskList}. */
export interface RenderTaskListOptions {
  /** Where the router starts; the list's own path by default. */
  url?: string;
  /** Router state of the first location. */
  state?: unknown;
  /** The tab was opened by this arrival. */
  fresh?: boolean;
  /** The tab last stopped on the blocked screen; a function answers for each drawing. */
  blocked?: boolean | (() => boolean);
  /** The query cache; a new one by default. */
  client?: QueryClient;
}

/** Renders the view with a toast host, and records the URL and the notices. */
export function renderTaskList(options: RenderTaskListOptions = {}): RenderedTaskList {
  const client = options.client ?? createQueryClient();
  const notices: ToastNotice[] = [];
  let location = "";
  let navigation = "";
  let state: unknown = null;
  let navigate: (to: string) => void = () => undefined;

  function LocationProbe() {
    const current = useLocation();
    location = `${current.pathname}${current.search}`;
    state = current.state;
    navigation = useNavigationType();
    const routerNavigate = useNavigate();
    navigate = (to) => {
      void routerNavigate(to);
    };
    return null;
  }

  function Host() {
    const { blocked = false } = options;
    const [shown, setShown] = useState<(ToastNotice & { key: number }) | null>(null);
    const model = useTaskList({
      owner: "owner-1",
      fresh: options.fresh ?? false,
      blocked: typeof blocked === "function" ? blocked() : blocked,
    });
    const notify = (notice: ToastNotice) => {
      notices.push(notice);
      setShown((previous) => ({ ...notice, key: (previous?.key ?? 0) + 1 }));
    };
    return (
      <ToastProvider>
        {model.status === "denied" ? (
          <p>access denied</p>
        ) : (
          <TaskListView model={model} notify={notify} />
        )}
        {shown === null ? null : (
          <Toast
            key={shown.key}
            variant={shown.variant}
            message={shown.message}
            onOpenChange={(open) => {
              if (!open) setShown(null);
            }}
          />
        )}
        <ToastViewport />
      </ToastProvider>
    );
  }

  const [pathname = LIST_PATH, query] = (options.url ?? LIST_PATH).split("?");
  const entry = { pathname, search: query === undefined ? "" : `?${query}`, state: options.state };
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter useTransitions={false} initialEntries={[entry]}>
        <LocationProbe />
        <Host />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    ...result,
    client,
    location: () => location,
    navigation: () => navigation,
    state: () => state,
    navigate: (to) => {
      navigate(to);
    },
    notices,
  };
}
