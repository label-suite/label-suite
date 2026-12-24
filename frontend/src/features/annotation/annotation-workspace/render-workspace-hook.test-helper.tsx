/**
 * Draws what the workspace's hook decides as plain text, for the tests beside
 * it: the page's own parts are tested on their own, so nothing here depends on
 * how they look. The router reports where it is and how it got there.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, render, screen, within, type RenderResult } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from "react-router";

import { createQueryClient } from "@/app/query-client";
import { ANNOTATION_WORKSPACE_PATH } from "@/lib/annotation-address";

import { useAnnotationWorkspace } from "./use-annotation-workspace";

/** What a test gets back. */
export interface RenderedWorkspaceHook extends RenderResult {
  /** The query cache the hook uses. */
  client: QueryClient;
  /** The query of the address now. */
  search: () => URLSearchParams;
  /** The last navigation's type. */
  navigation: () => string;
  /** Goes to an address from outside the page, by replacing. */
  goTo: (url: string) => void;
}

/* eslint-disable react-refresh/only-export-components -- a test helper is never refreshed */
function Probe() {
  const model = useAnnotationWorkspace();
  const { screen: shown } = model;
  if (shown.kind === "failed") {
    return (
      <p>
        整頁失敗
        <button type="button" aria-busy={shown.retrying} onClick={shown.retry}>
          重試整頁
        </button>
      </p>
    );
  }
  if (shown.kind !== "open") return <p data-testid="screen">{shown.kind}</p>;
  const { question, queue } = shown;
  return (
    <div>
      <p data-testid="screen">open</p>
      <p data-testid="place">{`${String(shown.position)} / ${String(shown.itemCount)}`}</p>
      <p data-testid="submitted">{shown.submittedCount}</p>
      <p data-testid="guideline">{shown.guidelineText}</p>
      <button
        type="button"
        disabled={shown.previous === null}
        onClick={() => {
          shown.step(-1);
        }}
      >
        上一筆
      </button>
      <button
        type="button"
        disabled={shown.next === null}
        onClick={() => {
          shown.step(1);
        }}
      >
        下一筆
      </button>
      <section aria-label="題目">
        {question.kind === "ready"
          ? question.reading.data.fields.map((field) => field.text).join("|")
          : null}
        {question.kind !== "ready" ? question.kind : null}
        {question.kind === "failed" ? (
          <button type="button" aria-busy={question.retrying} onClick={question.retry}>
            重試題目
          </button>
        ) : null}
      </section>
      <section aria-label="左欄">
        {queue.kind === "rows" ? (
          <ol>
            {queue.rows.map((row) => (
              <li key={row.datasetItemId}>
                <button
                  type="button"
                  aria-current={row.datasetItemId === shown.sample}
                  onClick={() => {
                    shown.pick(row.datasetItemId);
                  }}
                >
                  {`${String(row.position)}:${row.summary ?? ""}`}
                </button>
              </li>
            ))}
          </ol>
        ) : (
          queue.kind
        )}
        {queue.kind === "rows" ? (
          <>
            <button
              type="button"
              onClick={() => {
                queue.reach("before");
              }}
            >
              往上補
            </button>
            <button
              type="button"
              onClick={() => {
                queue.reach("after");
              }}
            >
              往下補
            </button>
          </>
        ) : null}
        {queue.kind === "failed" ? (
          <button type="button" aria-busy={queue.retrying} onClick={queue.retry}>
            重試左欄
          </button>
        ) : null}
      </section>
    </div>
  );
}

/** Renders the hook at `url`. */
export function renderWorkspaceHook(
  url: string,
  client: QueryClient = createQueryClient(),
): RenderedWorkspaceHook {
  let search = "";
  let navigation = "";
  let navigate: (to: string) => void = () => undefined;

  function LocationProbe() {
    search = useLocation().search;
    navigation = useNavigationType();
    const routerNavigate = useNavigate();
    navigate = (to) => {
      void routerNavigate(to, { replace: true });
    };
    return null;
  }

  const [, query = ""] = url.split("?");
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        useTransitions={false}
        initialEntries={[{ pathname: ANNOTATION_WORKSPACE_PATH, search: `?${query}` }]}
      >
        <LocationProbe />
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    ...result,
    client,
    search: () => new URLSearchParams(search),
    navigation: () => navigation,
    goTo: (to) => {
      act(() => {
        navigate(to);
      });
    },
  };
}

/** The question as the probe draws it. */
export function question(): HTMLElement {
  return screen.getByRole("region", { name: "題目" });
}

/** The left column as the probe draws it. */
export function column(): HTMLElement {
  return screen.getByRole("region", { name: "左欄" });
}

/** The left column's rows, `position:summary`. */
export function rows(): string[] {
  return within(column())
    .queryAllByRole("listitem")
    .map((item) => item.textContent);
}
