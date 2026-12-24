/**
 * Sorting the account list (spec 06-01 §帳號列表; user-list-controls
 * specs/user-management). What is checked here is what the page asks for and
 * shows; the order itself is the backend's, and the stand-in does not sort.
 */
import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { server } from "@/test/msw-server";
import { CURRENT_SESSION_URL, SAMPLE_ADMIN, sessionBody } from "@/test/session-fixtures";
import { USERS_URL, managedUser, userPageBody } from "@/test/user-fixtures";

import { renderUserManagement } from "./render-user-management.test-helper";

const PATH = "/admin/user-management";

beforeEach(() => {
  server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SAMPLE_ADMIN))));
});

/**
 * Serves 45 accounts, the first of a page named by the order asked for;
 * `answer` may take its place. Returns every query, in order.
 */
function serve(
  answer: (n: number) => Response | Promise<Response> | undefined = () => undefined,
): URLSearchParams[] {
  const queries: URLSearchParams[] = [];
  server.use(
    http.get(USERS_URL, ({ request }) => {
      const query = new URL(request.url).searchParams;
      queries.push(query);
      const items = [managedUser({ name: query.get("sort") ?? "default" })];
      return answer(queries.length) ?? HttpResponse.json(userPageBody(items, { total: 45 }));
    }),
  );
  return queries;
}

describe("the order that is sent", () => {
  it.each([
    ["", null],
    ["?sort=name.desc", "name.desc"],
    ["?sort=email.asc", "email.asc"],
    ["?sort=created_at.asc", "created_at.asc"],
    ["?sort=role.asc", null],
  ])("for the URL %j: only a valid one that is not the default", async (query, sent) => {
    const queries = serve();
    renderUserManagement({ url: `${PATH}${query}` });

    expect(await screen.findByRole("cell", { name: sent ?? "default" })).toBeVisible();
    expect(queries.map((each) => each.get("sort"))).toEqual([sent]);
  });
});
