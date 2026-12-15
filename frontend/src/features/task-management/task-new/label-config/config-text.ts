/**
 * Parsing the settings editor's text (design D1; system-design §前端要遵守的技術約束
 * 第 5 條). Both formats go through the `yaml` package: YAML with the core
 * schema, JSON with the JSON schema and then `JSON.parse` to make sure it is
 * JSON. No custom tag and no YAML 1.1 tag is resolved, a repeated key is an
 * error, and at most 100 aliases are expanded. Every error carries the line
 * and column (from 1) of where it starts; the editor words it (Q8).
 * `config-document.ts` re-exports this module's API.
 */
import { LineCounter, Parser, parseDocument, visit, type Document, type YAMLError } from "yaml";

/** The two text formats of the settings editor. */
export type ConfigFormat = "yaml" | "json";

/** What kind of syntax error the text has; the editor words each one. */
export type SyntaxErrorKind = "syntax" | "duplicate_key" | "alias" | "tag";

/** Where the text stops being valid, from line 1 and column 1. */
export interface ConfigSyntaxError {
  /** The line, from 1. */
  line: number;
  /** The column, from 1. */
  col: number;
  /** What is wrong. */
  kind: SyntaxErrorKind;
}

/** The parsed value, or the first syntax error. */
export type ParsedConfig = { value: unknown } | { syntaxError: ConfigSyntaxError };

const MAX_ALIAS_COUNT = 100;

/** CST token types that plain JSON never has. */
const NOT_JSON = new Set([
  "single-quoted-scalar",
  "block-scalar",
  "block-map",
  "block-seq",
  "comment",
  "anchor",
  "alias",
  "tag",
  "directive",
  "doc-start",
  "doc-end",
]);

const QUOTED = new Set(["double-quoted-scalar", "single-quoted-scalar"]);

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Every CST token (an object with a `type` and an `offset`), depth first. */
function* tokens(node: unknown): Generator<Readonly<Record<string, unknown>> & { offset: number }> {
  if (Array.isArray(node)) {
    for (const child of node) yield* tokens(child);
    return;
  }
  if (!isRecord(node)) return;
  const offset = node.offset;
  if (typeof node.type === "string" && typeof offset === "number") yield { ...node, offset };
  for (const value of Object.values(node)) {
    if (typeof value === "object") yield* tokens(value);
  }
}

function cst(text: string) {
  return Array.from(new Parser().parse(text));
}

/** A quoted scalar that runs to the end of the text without its closing quote. */
function unclosedQuote(text: string): number | null {
  for (const token of tokens(cst(text))) {
    if (!QUOTED.has(String(token.type)) || typeof token.source !== "string") continue;
    const quote = token.source[0] ?? "";
    const escaped = quote === '"' && /(^|[^\\])(\\\\)*\\"$/.test(token.source.slice(1));
    if (token.source.length < 2 || !token.source.endsWith(quote) || escaped) return token.offset;
  }
  return null;
}

/** A flow item that is only a comma, i.e. a trailing comma; else a map item without a value. */
function flowItemProblem(token: Readonly<Record<string, unknown>>): number | null {
  if (token.type !== "flow-collection" || !Array.isArray(token.items)) return null;
  for (const item of token.items) {
    if (!isRecord(item)) continue;
    if (item.key === undefined && item.value === undefined) {
      const comma = [...tokens(item.start)].find((part) => part.type === "comma");
      if (comma !== undefined) return comma.offset;
    }
  }
  return null;
}

/** The offset of the first thing plain JSON does not allow; 0 when none is found. */
function firstNotJson(text: string): number {
  const offsets: number[] = [];
  for (const token of tokens(cst(text))) {
    if (NOT_JSON.has(String(token.type))) offsets.push(token.offset);
    const comma = flowItemProblem(token);
    if (comma !== null) offsets.push(comma);
  }
  return offsets.length === 0 ? 0 : Math.min(...offsets);
}

function kindOf(error: YAMLError, text: string): SyntaxErrorKind {
  if (error.code === "DUPLICATE_KEY") return "duplicate_key";
  if (error.code === "BAD_ALIAS") return "alias";
  // An unresolved explicit tag starts with "!"; an unresolved JSON plain scalar does not.
  if (error.code === "TAG_RESOLVE_FAILED" && text[error.pos[0]] === "!") return "tag";
  return "syntax";
}

function errorAt(counter: LineCounter, offset: number, kind: SyntaxErrorKind): ParsedConfig {
  const { line, col } = counter.linePos(offset);
  return { syntaxError: { line, col, kind } };
}

function firstAlias(doc: Document): number {
  let offset = 0;
  visit(doc, {
    Alias(_key, node) {
      offset = node.range?.[0] ?? 0;
      return visit.BREAK;
    },
  });
  return offset;
}

/** The value of a parsed document, or an alias error when it expands too many. */
function toValue(doc: Document, counter: LineCounter): ParsedConfig {
  try {
    return { value: doc.toJS({ maxAliasCount: MAX_ALIAS_COUNT }) };
  } catch (error) {
    if (error instanceof ReferenceError) return errorAt(counter, firstAlias(doc), "alias");
    throw error;
  }
}

/**
 * Parses the editor's text in one format.
 *
 * @param text the text as typed or uploaded
 * @param format which format the editor shows
 * @returns the plain value, not yet checked; or the first syntax error with
 *   its line and column. An unclosed quote is reported where the quote opens.
 */
export function parseConfigText(text: string, format: ConfigFormat): ParsedConfig {
  const counter = new LineCounter();
  const doc = parseDocument(text, {
    schema: format === "json" ? "json" : "core",
    uniqueKeys: true,
    customTags: [],
    resolveKnownTags: false,
    prettyErrors: true,
    lineCounter: counter,
  });
  const error = doc.errors[0] ?? doc.warnings[0];
  if (error !== undefined) {
    const quote = error.code === "MISSING_CHAR" ? unclosedQuote(text) : null;
    return errorAt(counter, quote ?? error.pos[0], kindOf(error, text));
  }
  const parsed = toValue(doc, counter);
  if (format === "yaml" || !("value" in parsed)) return parsed;
  try {
    JSON.parse(text);
  } catch {
    return errorAt(counter, firstNotJson(text), "syntax");
  }
  return parsed;
}
