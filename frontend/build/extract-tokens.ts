/**
 * Vite plugin that serves only the custom properties of the design tokens
 * (design D8, clarification Q15).
 *
 * `design/system/tokens/tokens.css` is the single source of semantic colour,
 * type, radius and shadow values, and `design/system/tokens/data-palette.css`
 * (loaded after it) is the source of data colours. Both hold declarations
 * only; the prototype's entry stylesheets in `design/prototype/assets/` add
 * the web fonts and element rules on top, and this plugin never reads them.
 * It reads the two source files at dev and build time, keeps only the `--*`
 * declarations of the `:root` and `html[data-theme="dark"]` rules, and serves
 * them, tokens first, as the virtual module `virtual:design-tokens.css`.
 * Nothing is written to disk. Order matters: a data colour may reference a
 * `tokens.css` variable.
 *
 * The result is plain, unlayered CSS on purpose: Tailwind's theme variables
 * live in `@layer theme`, and unlayered declarations always win over layered
 * ones, so tokens.css keeps its values even where Tailwind uses the same
 * `--color-*` names (design D8 name collision).
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath, URL } from "node:url";

import type { Plugin } from "vite";

/** Repository-relative location of the token file, used in error messages. */
const TOKENS_SOURCE = "design/system/tokens/tokens.css";

/** Repository-relative location of the data palette, used in error messages. */
const DATA_PALETTE_SOURCE = "design/system/tokens/data-palette.css";

/** Absolute path of the token source tokens.css, resolved from this file. */
export const DEFAULT_TOKENS_PATH = fileURLToPath(
  new URL(`../../${TOKENS_SOURCE}`, import.meta.url),
);

/** Absolute path of the token source data-palette.css, resolved from this file. */
export const DEFAULT_DATA_PALETTE_PATH = fileURLToPath(
  new URL(`../../${DATA_PALETTE_SOURCE}`, import.meta.url),
);

const VIRTUAL_ID = "virtual:design-tokens.css";
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_ID}`;

/** Selectors whose custom properties are kept, compared after whitespace normalisation. */
const KEPT_SELECTORS = new Set([":root", 'html[data-theme="dark"]']);

/** Options for {@link extractTokens}. */
export interface ExtractTokensOptions {
  /** Absolute path of the token file; defaults to design/system/tokens/tokens.css. */
  tokensPath?: string;
  /** Absolute path of the data palette; defaults to design/system/tokens/data-palette.css. */
  dataPalettePath?: string;
}

/** Normalises a selector so `html[data-theme='dark']` and extra spaces still match. */
function normaliseSelector(selector: string): string {
  return selector.replace(/\s+/g, " ").replace(/'/g, '"').trim();
}

/** Splits a rule body into declarations on `;` outside parentheses and quotes. */
function splitDeclarations(body: string): string[] {
  const declarations: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let index = 0; index < body.length; index += 1) {
    const char = body.charAt(index);
    if (quote !== null) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth = Math.max(0, depth - 1);
    } else if (char === ";" && depth === 0) {
      declarations.push(body.slice(start, index));
      start = index + 1;
    }
  }
  declarations.push(body.slice(start));
  return declarations.map((declaration) => declaration.trim()).filter((d) => d.length > 0);
}

/**
 * Returns a stylesheet holding only the custom properties of the `:root` and
 * `html[data-theme="dark"]` rules of `css`, one block per source rule and in
 * source order. Comments, at-rules (including `@import`) and every other rule
 * are dropped.
 */
export function extractCustomProperties(css: string): string {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks: string[] = [];
  let depth = 0;
  let preludeStart = 0;
  let bodyStart = 0;
  let selector = "";
  for (let index = 0; index < source.length; index += 1) {
    const char = source.charAt(index);
    if (char === ";" && depth === 0) {
      // A statement at-rule such as `@import url(...);`.
      preludeStart = index + 1;
    } else if (char === "{") {
      if (depth === 0) {
        selector = normaliseSelector(source.slice(preludeStart, index));
        bodyStart = index + 1;
      }
      depth += 1;
    } else if (char === "}") {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        if (KEPT_SELECTORS.has(selector)) {
          const properties = splitDeclarations(source.slice(bodyStart, index)).filter(
            (declaration) => declaration.startsWith("--"),
          );
          if (properties.length > 0) {
            const lines = properties.map((declaration) => `  ${declaration};`).join("\n");
            blocks.push(`${selector} {\n${lines}\n}`);
          }
        }
        preludeStart = index + 1;
      }
    }
  }
  return `${blocks.join("\n\n")}\n`;
}

/**
 * Reads the token file. A missing file throws an error naming both the path
 * that was tried and the expected repository location, so the build fails
 * loudly instead of shipping an unstyled app.
 */
export async function readDesignTokens(path: string): Promise<string> {
  return readSource(path, TOKENS_SOURCE, "colours, type and spacing");
}

/** Reads the data palette; a missing file fails the build the same way. */
export async function readDataPalette(path: string): Promise<string> {
  return readSource(path, DATA_PALETTE_SOURCE, "data colours");
}

async function readSource(path: string, source: string, what: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error: unknown) {
    throw new Error(
      `Design tokens not found at ${path}. The frontend reads its ${what} from ${source}; make sure that file is present (a Docker build context must include design/system/tokens/).`,
      { cause: error },
    );
  }
}

/**
 * Returns the content of `virtual:design-tokens.css`: the custom properties of
 * the token file followed by those of the data palette.
 */
export async function renderDesignTokens(
  tokensPath: string,
  dataPalettePath: string,
): Promise<string> {
  const tokens = extractCustomProperties(await readDesignTokens(tokensPath));
  const palette = extractCustomProperties(await readDataPalette(dataPalettePath));
  return `${tokens}\n${palette}`;
}

/** Vite plugin serving `virtual:design-tokens.css` (see the module comment). */
export function extractTokens(options: ExtractTokensOptions = {}): Plugin {
  const tokensPath = options.tokensPath ?? DEFAULT_TOKENS_PATH;
  const dataPalettePath = options.dataPalettePath ?? DEFAULT_DATA_PALETTE_PATH;
  return {
    name: "label-suite:extract-tokens",
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_VIRTUAL_ID : null;
    },
    async load(id) {
      if (id !== RESOLVED_VIRTUAL_ID) return null;
      // Reload in dev when the token source changes.
      this.addWatchFile(tokensPath);
      this.addWatchFile(dataPalettePath);
      return renderDesignTokens(tokensPath, dataPalettePath);
    },
  };
}
