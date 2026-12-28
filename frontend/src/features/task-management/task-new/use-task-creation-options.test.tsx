/**
 * Reading the creation options (task-new-basics design D10; ui-design §資料來源):
 * read again on every mount, keyed by language with the previous names kept
 * until the new ones arrive, and a lost permission told apart from a failure.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { SESSION_REFRESH_URL, sessionCreatedResponse } from "@/test/session-fixtures";

import {
  OPTIONS_EN,
  OPTIONS_ZH,
  optionsBody,
  optionsErrorResponse,
  optionsHandler,
  requestLanguage,
} from "./task-new-fixtures.test-helper";
import { useTaskCreationOptions } from "./use-task-creation-options";

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

function mount(client: QueryClient) {
  return renderHook(() => useTaskCreationOptions(), { wrapper: wrapperFor(client) });
}

describe("useTaskCreationOptions", () => {
  it("loads first, then gives the options", async () => {
    server.use(optionsHandler());
    const { result } = mount(createQueryClient());

    expect(result.current.status).toBe("loading");
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    expect(result.current.options).toEqual(OPTIONS_ZH);
  });

  it("sends a request on every mount, even with the options cached", async () => {
    const handler = optionsHandler();
    server.use(handler);
    const client = createQueryClient();

    const first = mount(client);
    await waitFor(() => {
      expect(first.result.current.status).toBe("ready");
    });
    first.unmount();
    const second = mount(client);

    expect(second.result.current.status).toBe("ready");
    await waitFor(() => {
      expect(handler.count()).toBe(2);
    });
  });

  it("reports a 403 PERMISSION_DENIED as denied, not as a failure", async () => {
    server.use(optionsHandler(() => optionsErrorResponse("PERMISSION_DENIED", 403)));
    const { result } = mount(createQueryClient());

    await waitFor(() => {
      expect(result.current.status).toBe("denied");
    });
  });

  describe("a 401 while the sign-in is still good", () => {
    const refused = () => optionsErrorResponse("AUTH_REQUIRED", 401);

    it("is a failed read that can be retried, not a lost permission", async () => {
      server.use(
        http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse()),
        optionsHandler(refused),
      );
      const { result } = mount(createQueryClient());
      await waitFor(() => {
        expect(result.current.status).toBe("error");
      });

      server.use(optionsHandler());
      act(() => {
        result.current.retry();
      });

      await waitFor(() => {
        expect(result.current.status).toBe("ready");
      });
    });

    it("keeps the options already shown", async () => {
      const handler = optionsHandler((_, n) =>
        n === 1 ? HttpResponse.json(optionsBody(OPTIONS_ZH)) : refused(),
      );
      server.use(
        http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse()),
        handler,
      );
      const { result } = mount(createQueryClient());
      await waitFor(() => {
        expect(result.current.status).toBe("ready");
      });

      act(() => {
        result.current.retry();
      });
      await waitFor(() => {
        // Once more after the renewal, and answered.
        expect(handler.count()).toBe(3);
        expect(result.current.settled).toBe(true);
      });

      expect(result.current.status).toBe("ready");
      expect(result.current.options).toEqual(OPTIONS_ZH);
    });
  });

  it("reports a 503 as an error and reads again on retry", async () => {
    server.use(
      optionsHandler((request, n) =>
        n === 1
          ? optionsErrorResponse("DATABASE_UNAVAILABLE", 503)
          : HttpResponse.json(
              optionsBody(requestLanguage(request) === "en" ? OPTIONS_EN : OPTIONS_ZH),
            ),
      ),
    );
    const { result } = mount(createQueryClient());
    await waitFor(() => {
      expect(result.current.status).toBe("error");
    });

    act(() => {
      result.current.retry();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
  });

  it("keeps showing the content when a later mount fails to read", async () => {
    server.use(
      optionsHandler((_request, n) =>
        n === 1
          ? HttpResponse.json(optionsBody(OPTIONS_ZH))
          : optionsErrorResponse("DATABASE_UNAVAILABLE", 503),
      ),
    );
    const client = createQueryClient();
    const first = mount(client);
    await waitFor(() => {
      expect(first.result.current.status).toBe("ready");
    });
    first.unmount();

    const second = mount(client);
    await waitFor(() => {
      expect(second.result.current.settled).toBe(true);
    });
    expect(second.result.current.status).toBe("ready");
  });

  it("keeps the old names while the new language is read, then switches", async () => {
    server.use(
      optionsHandler(async (request) => {
        if (requestLanguage(request) === "en") {
          await delay(50);
          return HttpResponse.json(optionsBody(OPTIONS_EN));
        }
        return HttpResponse.json(optionsBody(OPTIONS_ZH));
      }),
    );
    const { result } = mount(createQueryClient());
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });

    await act(async () => {
      await changeInterfaceLanguage("en");
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.options?.categories[0]?.name).toBe("分類");
    await waitFor(() => {
      expect(result.current.options?.categories[0]?.name).toBe("Classification");
    });
  });
});
