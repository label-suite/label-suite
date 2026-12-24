/** The workspace's own hook with the instructions' files around it, for the tests of the files. */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { expect, vi, type Mock } from "vitest";

import type { GuidelineFileData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { GuidelineFileList } from "./guideline-file-list";
import { GuidelineLayer } from "./guideline-layer";
import { useAnnotationWorkspace } from "./use-annotation-workspace";
import type { OpenGuidelines } from "./workspace-model";
import type { NotifyWorkspace, WorkspaceNotice } from "./workspace-notice";
import {
  workspaceBackend,
  workspaceUrl,
  type WorkspaceBackend,
} from "./workspace-fixtures.test-helper";

/* eslint-disable react-refresh/only-export-components -- a test helper is never refreshed */
export const PDF: GuidelineFileData = {
  index: 0,
  fileName: "guide.pdf",
  mediaType: "application/pdf",
};
export const PICTURE: GuidelineFileData = {
  index: 1,
  fileName: "a.png",
  mediaType: "image/png",
};
export const MARKDOWN: GuidelineFileData = {
  index: 2,
  fileName: "b.md",
  mediaType: "text/markdown",
};
export const PAGE: GuidelineFileData = {
  index: 3,
  fileName: "page.html",
  mediaType: "application/octet-stream",
};

/** The sentence of a file that cannot be opened. */
export const FAILED = (name: string) => `無法開啟「${name}」。標記可以照常進行。`;

/** A part of the page that a test puts beside the list. */
export type Beside = (guidelines: OpenGuidelines) => ReactNode;

function Workspace({
  notify,
  onStarted,
  beside,
}: {
  notify: NotifyWorkspace;
  onStarted: () => void;
  beside: Beside | null;
}) {
  const { screen: shown } = useAnnotationWorkspace({ tabId: "tab-1", notify });
  const { search } = useLocation();
  if (shown.kind !== "open") return <p data-testid="screen">{shown.kind}</p>;
  const { guidelines } = shown;
  return (
    <GuidelineLayer guidelines={guidelines} notify={notify} onStarted={onStarted}>
      <p data-testid="screen">open</p>
      <p data-testid="address">{search}</p>
      <GuidelineFileList files={guidelines.files} />
      <button
        type="button"
        onClick={() => {
          shown.step(1);
        }}
      >
        下一筆
      </button>
      {beside?.(guidelines)}
    </GuidelineLayer>
  );
}

/** A share of three items whose instructions have these files. */
export function backendWith(...files: GuidelineFileData[]): WorkspaceBackend {
  const backend = workspaceBackend(3);
  backend.guidelineFiles = files;
  server.use(...backend.handlers);
  return backend;
}

/** What {@link openWorkspace} gives a test. */
export interface OpenedWorkspace {
  client: QueryClient;
  /** Takes the notices. */
  notify: Mock<(notice: WorkspaceNotice) => void>;
  /** Called when the window he had to read first has gone. */
  onStarted: Mock<() => void>;
  /** Puts something else beside the list. */
  show: (beside: Beside | null) => void;
  /** Waits until nothing is read any more. */
  quiet: () => Promise<void>;
  unmount: () => void;
}

/** Opens the first item and waits for the workspace. */
export async function openWorkspace(beside: Beside | null = null): Promise<OpenedWorkspace> {
  const client = createQueryClient();
  const notify = vi.fn<(notice: WorkspaceNotice) => void>();
  const onStarted = vi.fn<() => void>();
  const [, query = ""] = workspaceUrl(1).split("?");
  const tree = (now: Beside | null) => (
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[{ pathname: "/annotation/annotation-workspace", search: `?${query}` }]}
      >
        <Workspace notify={notify} onStarted={onStarted} beside={now} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree(beside));
  await waitFor(() => {
    expect(screen.getByTestId("screen")).toHaveTextContent("open");
  });
  return {
    client,
    notify,
    onStarted,
    unmount: view.unmount,
    show: (now) => {
      view.rerender(tree(now));
    },
    quiet: async () => {
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      await waitFor(() => {
        expect(client.isFetching()).toBe(0);
      });
    },
  };
}

/** Presses the row of a file. */
export const press = (name: string) =>
  userEvent.click(screen.getByRole("button", { name: `${name} 預覽` }));
