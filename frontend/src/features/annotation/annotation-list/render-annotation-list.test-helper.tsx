/**
 * Renders the annotation list view for the tests beside it: a fresh query
 * cache (the app's own defaults) and a router at `url` that reports where it
 * is. Each test supplies the MSW handlers; the page layer (tab marks, the
 * sidebar's role) is exercised in src/app/annotation-list-page.*.test.tsx.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render, type RenderResult } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from "react-router";

import { createQueryClient } from "@/app/query-client";
import type { ToastNotice } from "@/components/ui/toast";
import { clearListFocus } from "@/lib/list-focus";
import { server } from "@/test/msw-server";
import { afterEach, beforeEach } from "vitest";

import { workspaceNotify } from "../annotation-workspace/workspace-notice";
import { AnnotationListView } from "./annotation-list-view";
import { reviewSummaryDataHandler } from "./review/review-fixtures.test-helper";
import { useAnnotationList } from "./use-annotation-list";

/** The list's own path. */
export const LIST_PATH = "/annotation/annotation-list";

/** Shows a notice as the shell does, and gives back what closes that one. */
export type ShowToast = (notice: ToastNotice) => () => void;

/** What a test gets back. */
export interface RenderedAnnotationList extends RenderResult {
  /** The query cache the view uses. */
  client: QueryClient;
  /** The current path and query string. */
  location: () => string;
  /** The last navigation's type. */
  navigation: () => string;
  /** Moves the router from outside the view; wrap it in `act`. */
  navigate: (to: string | number) => void;
}

/** Options of {@link renderAnnotationList}. */
export interface RenderAnnotationListOptions {
  /** Where the router starts; the list's own path by default. */
  url?: string;
  /** The query cache; a new one by default. */
  client?: QueryClient;
  /** Hears every notice as the shell would be asked for it. */
  showToast?: ShowToast;
}

beforeEach(() => {
  // A reviewer's card always reads the summary; a test that looks at it brings its own.
  server.use(reviewSummaryDataHandler());
});

afterEach(() => {
  clearListFocus();
});

/** Renders the view and records the URL. */
export function renderAnnotationList(
  options: RenderAnnotationListOptions = {},
): RenderedAnnotationList {
  const client = options.client ?? createQueryClient();
  const notify = workspaceNotify(options.showToast ?? (() => () => undefined));
  let location = "";
  let navigation = "";
  let navigate: (to: string | number) => void = () => undefined;

  function LocationProbe() {
    const current = useLocation();
    location = `${current.pathname}${current.search}`;
    navigation = useNavigationType();
    const routerNavigate = useNavigate();
    navigate = (to) => {
      if (typeof to === "number") void routerNavigate(to);
      else void routerNavigate(to);
    };
    return null;
  }

  function Host() {
    return <AnnotationListView model={useAnnotationList()} notify={notify} />;
  }

  const [pathname = LIST_PATH, query] = (options.url ?? LIST_PATH).split("?");
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        useTransitions={false}
        initialEntries={[{ pathname, search: query === undefined ? "" : `?${query}` }]}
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
    navigation: () => navigation,
    navigate: (to) => {
      navigate(to);
    },
  };
}
