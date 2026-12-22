/**
 * The look of headings and dialogs is written in one place each
 * (prototype-headings-dialog design D4): a page picks `font-heading`,
 * `heading-card` or an option of the shared component, and never writes the
 * typeface itself. Sources are read as text, as in token-aliases.test.ts.
 */
import { describe, expect, it } from "vitest";

/** Raw source of every file under `frontend/src`, keyed by its root-relative path. */
const sources = import.meta.glob<string>("/src/**/*.{ts,tsx,css}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Test files name the things they forbid, so they are left out of every scan. */
const TEST_FILE = /\.test(?:-helper)?\.tsx?$/;

/** The mapping layer and the two brand marks, which are part of the logo and not headings. */
const MAY_NAME_THE_SERIF_TOKEN = [
  "/src/components/app-shell/brand-bar.tsx",
  "/src/features/auth/auth-layout.tsx",
  "/src/styles/theme.css",
];

/** Every non-test file that names the `--font-serif-display` token. */
function filesNamingTheSerifToken(files: Readonly<Record<string, string>>): string[] {
  return Object.entries(files)
    .filter(([path, source]) => !TEST_FILE.test(path) && source.includes("--font-serif-display"))
    .map(([path]) => path)
    .sort();
}

describe("the heading typeface is chosen in one place", () => {
  it("names a file that writes the token itself, and leaves tests out", () => {
    const files = {
      "/src/features/a/header.tsx": '<h1 className="font-(family-name:--font-serif-display)" />',
      "/src/features/a/header.test.tsx": '"--font-serif-display"',
      "/src/features/b/header.tsx": '<h1 className="font-heading" />',
    };
    expect(filesNamingTheSerifToken(files)).toEqual(["/src/features/a/header.tsx"]);
  });

  it("finds the token only in the mapping layer and the two brand marks", () => {
    expect(filesNamingTheSerifToken(sources)).toEqual(MAY_NAME_THE_SERIF_TOKEN);
  });
});
