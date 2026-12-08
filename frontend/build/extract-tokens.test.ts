// @vitest-environment node
//
// BASELINE_PATH holds the exact output of the plugin for the committed token
// source. A pull request that changes a token value on purpose updates that
// file in the same pull request; its diff is then the token change itself.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";

import { build } from "vite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_DATA_PALETTE_PATH,
  DEFAULT_TOKENS_PATH,
  extractCustomProperties,
  extractTokens,
  readDesignTokens,
  renderDesignTokens,
} from "./extract-tokens";

const REAL_TOKENS_PATH = fileURLToPath(
  new URL("../../design/system/tokens/tokens.css", import.meta.url),
);

const REAL_PALETTE_PATH = fileURLToPath(
  new URL("../../design/system/tokens/data-palette.css", import.meta.url),
);

const BASELINE_PATH = fileURLToPath(
  new URL("./fixtures/virtual-design-tokens.css", import.meta.url),
);

const SOURCE_PATHS = [
  fileURLToPath(new URL("../../design/system/tokens/tokens.css", import.meta.url)),
  fileURLToPath(new URL("../../design/system/tokens/data-palette.css", import.meta.url)),
];

const SAMPLE = `
@import url('https://fonts.googleapis.com/css2?family=Inter&display=swap');
/* a comment that mentions :root { --color-fake: #000000; } */
:root { --color-primary: #4F46E5; }
html[data-theme="dark"] { --color-primary: #818CF8; }
body { color: red; }
`;

/** Awaits a promise expected to reject and returns the rejection's message. */
async function rejectionMessage(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(Error);
  return error instanceof Error ? error.message : "";
}

/** Returns the declarations inside every block whose selector is `selector`. */
function blockBodies(css: string, selector: string): string[] {
  const bodies: string[] = [];
  let index = css.indexOf(`${selector} {`);
  while (index !== -1) {
    const open = css.indexOf("{", index);
    const close = css.indexOf("}", open);
    bodies.push(css.slice(open + 1, close));
    index = css.indexOf(`${selector} {`, close);
  }
  return bodies;
}

describe("extractCustomProperties", () => {
  it("keeps only the custom properties of the :root and dark blocks", () => {
    const result = extractCustomProperties(SAMPLE);

    expect(blockBodies(result, ":root").join("")).toContain("--color-primary: #4F46E5");
    expect(blockBodies(result, 'html[data-theme="dark"]').join("")).toContain(
      "--color-primary: #818CF8",
    );
    expect(result).not.toContain("body");
    expect(result).not.toContain("color: red");
    expect(result).not.toContain("@import");
    expect(result).not.toContain("fonts.googleapis.com");
    // Commented-out text is not a declaration.
    expect(result).not.toContain("--color-fake");
  });

  it("drops non-custom declarations inside a kept block", () => {
    const result = extractCustomProperties(":root { color: red; --space-sm: 8px; }");

    expect(result).toContain("--space-sm: 8px");
    expect(result).not.toContain("color: red");
  });

  it("keeps values that contain parentheses, commas and quotes intact", () => {
    const result = extractCustomProperties(
      ":root { --shadow-card: 0 4px 24px rgba(99, 102, 241, 0.10), 0 1px 4px rgba(0, 0, 0, 0.06); --font-sans: 'Inter', sans-serif; }",
    );

    expect(result).toContain(
      "--shadow-card: 0 4px 24px rgba(99, 102, 241, 0.10), 0 1px 4px rgba(0, 0, 0, 0.06);",
    );
    expect(result).toContain("--font-sans: 'Inter', sans-serif;");
  });

  it("keeps the light and the dark block of the real tokens.css, both defining --color-surface", async () => {
    const result = extractCustomProperties(await readDesignTokens(REAL_TOKENS_PATH));

    const light = blockBodies(result, ":root");
    const dark = blockBodies(result, 'html[data-theme="dark"]');
    expect(light.some((body) => body.includes("--color-surface:"))).toBe(true);
    expect(dark.some((body) => body.includes("--color-surface:"))).toBe(true);
  });

  it("defines --text-meta at 13px in the real tokens.css and keeps the neighbouring sizes", async () => {
    const result = extractCustomProperties(await readDesignTokens(REAL_TOKENS_PATH));

    const light = blockBodies(result, ":root");
    expect(light.some((body) => /--text-meta:\s*13px;/.test(body))).toBe(true);
    expect(light.some((body) => /--text-caption:\s*14px;/.test(body))).toBe(true);
    expect(light.some((body) => /--text-label:\s*12px;/.test(body))).toBe(true);
  });

  it("never wraps the result in a cascade layer (design D8 name collision)", async () => {
    const result = extractCustomProperties(await readDesignTokens(REAL_TOKENS_PATH));

    expect(result).not.toContain("@layer");
    expect(result).not.toContain("@import");
    expect(result).not.toMatch(/(^|\n)\s*(body|h1|h2|h3|code)\b/);
  });
});

describe("data palette extraction", () => {
  it("defaults to design/system/tokens/data-palette.css", () => {
    expect(DEFAULT_DATA_PALETTE_PATH).toBe(REAL_PALETTE_PATH);
  });

  it("defines the three role colours in both the :root and the dark block", async () => {
    const result = extractCustomProperties(await readDesignTokens(REAL_PALETTE_PATH));

    const light = blockBodies(result, ":root").join("");
    const dark = blockBodies(result, 'html[data-theme="dark"]').join("");
    for (const name of [
      "--data-role-emerald-bg",
      "--data-role-violet-bg",
      "--data-role-indigo-bg",
    ]) {
      expect(light).toContain(`${name}:`);
      expect(dark).toContain(`${name}:`);
    }
  });
});

describe("readDesignTokens", () => {
  it("throws an error naming design/system/tokens/tokens.css when the file is missing", async () => {
    const missing = "/no/such/place/design/system/tokens/tokens.css";

    await expect(readDesignTokens(missing)).rejects.toThrow(missing);
    await expect(readDesignTokens("/nowhere.css")).rejects.toThrow(
      "design/system/tokens/tokens.css",
    );
    const message = await rejectionMessage(readDesignTokens("/nowhere.css"));
    expect(message).not.toContain("design/prototype/assets/");
  });

  it("defaults to design/system/tokens/tokens.css", () => {
    expect(DEFAULT_TOKENS_PATH).toBe(REAL_TOKENS_PATH);
  });
});

describe("extractTokens plugin", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "extract-tokens-"));
    await writeFile(join(root, "index.js"), 'import "virtual:design-tokens.css";\n');
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function buildWith(tokensPath: string, dataPalettePath?: string): Promise<string> {
    // Default to an existing palette so tokens-only tests do not depend on it.
    let palettePath = dataPalettePath;
    if (palettePath === undefined) {
      palettePath = join(root, "data-palette.css");
      await writeFile(palettePath, ":root { --data-sample: #000000; }\n");
    }
    const output = await build({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [extractTokens({ tokensPath, dataPalettePath: palettePath })],
      build: {
        write: false,
        lib: { entry: join(root, "index.js"), formats: ["es"], fileName: "index" },
      },
    });
    const outputs = Array.isArray(output) ? output : [output];
    return outputs
      .flatMap((result) => ("output" in result ? result.output : []))
      .map((chunk) =>
        chunk.type === "asset" && typeof chunk.source === "string" ? chunk.source : "",
      )
      .join("\n");
  }

  it("serves the extracted tokens as virtual:design-tokens.css", async () => {
    const tokensPath = join(root, "tokens.css");
    await writeFile(tokensPath, SAMPLE);

    const css = await buildWith(tokensPath);

    expect(css).toMatch(/--color-primary:\s*#4f46e5/i);
    expect(css).toMatch(/--color-primary:\s*#818cf8/i);
    expect(css).not.toContain("color:red");
    expect(css).not.toContain("fonts.googleapis.com");
  });

  it("fails the build with the missing path when tokens.css does not exist", async () => {
    const missing = join(root, "design/system/tokens/tokens.css");

    await expect(buildWith(missing)).rejects.toThrow("design/system/tokens/tokens.css");
    const message = await rejectionMessage(buildWith(missing));
    expect(message).not.toContain("design/prototype/assets/");
  });

  it("serves the real tokens and data palette with every --data- declaration after the tokens.css ones", async () => {
    const css = await buildWith(REAL_TOKENS_PATH, REAL_PALETTE_PATH);

    for (const name of ["emerald", "violet", "indigo"]) {
      expect(css.match(new RegExp(`--data-role-${name}-bg:`, "g"))?.length).toBe(2);
    }
    const firstData = css.indexOf("--data-");
    expect(firstData).toBeGreaterThan(-1);
    expect(firstData).toBeGreaterThan(css.indexOf("--color-surface"));
    // Only references to tokens.css values (var(--color-...)) may follow it.
    expect(css.slice(firstData).match(/--color-[a-z0-9-]+\s*:/g)).toBeNull();
  });

  it("fails the build naming data-palette.css when that file does not exist", async () => {
    const tokensPath = join(root, "tokens.css");
    await writeFile(tokensPath, SAMPLE);
    const missing = join(root, "design/system/tokens/data-palette.css");

    await expect(buildWith(tokensPath, missing)).rejects.toThrow(
      "design/system/tokens/data-palette.css",
    );
    const message = await rejectionMessage(buildWith(tokensPath, missing));
    expect(message).not.toContain("design/prototype/assets/");
  });
});

/** Returns the top-level selectors (and statement at-rules) of `css`, comments removed. */
function topLevelPreludes(css: string): string[] {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const preludes: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < source.length; index += 1) {
    const char = source.charAt(index);
    if (char === ";" && depth === 0) {
      preludes.push(source.slice(start, index).trim());
      start = index + 1;
    } else if (char === "{") {
      if (depth === 0) preludes.push(source.slice(start, index).trim());
      depth += 1;
    } else if (char === "}") {
      depth = Math.max(0, depth - 1);
      if (depth === 0) start = index + 1;
    }
  }
  return preludes;
}

describe("token source", () => {
  it("renders virtual:design-tokens.css byte for byte equal to the committed baseline", async () => {
    const rendered = await renderDesignTokens(DEFAULT_TOKENS_PATH, DEFAULT_DATA_PALETTE_PATH);

    expect(rendered).toBe(await readFile(BASELINE_PATH, "utf8"));
  });

  it("holds only declarations: no @import and no selector but :root and the dark block", async () => {
    for (const path of SOURCE_PATHS) {
      const css = await readFile(path, "utf8");
      const preludes = topLevelPreludes(css);

      expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toContain("@import");
      expect(preludes.length).toBeGreaterThan(0);
      for (const prelude of preludes) {
        expect([":root", 'html[data-theme="dark"]']).toContain(prelude);
      }
    }
  });
});
