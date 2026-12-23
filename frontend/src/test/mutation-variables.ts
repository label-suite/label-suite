/** What the mutation cache still holds of the requests sent; only tests import it. */
import type { QueryClient } from "@tanstack/react-query";

/** The variables (files, passwords) every kept mutation still has. */
export function heldVariables(client: QueryClient): unknown[] {
  return client
    .getMutationCache()
    .getAll()
    .map((mutation) => mutation.state.variables)
    .filter((variables) => variables !== undefined);
}
