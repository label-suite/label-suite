/**
 * What a shell may hold that would take a self-started deployment to somebody
 * else's service (#1549, #1553). playwright.config.ts and scripts/qa/ refuse to
 * start with any of it, each in its own words; this is the one place that says
 * what it is.
 *
 * - DATABASE_URL wins over SQLITE_PATH, and the migrations run on that database
 *   before the backend refuses to start with it.
 * - The backend reads names in any case, so `redis_url` could win over the
 *   REDIS_URL it is given.
 */

/**
 * The names of those variables; a caller prints them and never a value, which
 * may hold a password.
 *
 * @param servers The processes to start, with what each is given.
 * @param env The caller's environment.
 */
export function inheritedServiceNames(
  servers: readonly { env: Readonly<Record<string, string>> }[],
  env: Readonly<Record<string, string | undefined>> = process.env,
): string[] {
  const given = new Set(servers.flatMap((server) => Object.keys(server.env)));
  return Object.keys(env).filter((name) => {
    const upper = name.toUpperCase();
    return upper === "DATABASE_URL" || (name !== upper && given.has(upper));
  });
}
