/**
 * What of a Markdown file may be on the screen (spec 04-02 §說明檔案的三種預覽 第 5–8 條,
 * Q72; annotation-workspace-instructions design D8). The parser knows more than
 * the spec lists, so this rebuilds its tree from a list of what is allowed: an
 * element that is not named here leaves its text, and a property that is not
 * named here is gone.
 */
import type { ExtraProps, Options } from "react-markdown";

import { headingAnchors } from "./heading-anchors";
import { readAddress } from "./markdown-address";

type Element = NonNullable<ExtraProps["node"]>;
type Content = Element["children"][number];
type Properties = Element["properties"];
type Handlers = NonNullable<NonNullable<Options["remarkRehypeOptions"]>["handlers"]>;

/** Every element there may be; `p` with {@link VERBATIM} holds markup as text. */
export const ALLOWED_ELEMENTS = [
  ...["h1", "h2", "h3", "h4", "h5", "h6", "p", "br", "ul", "ol", "li", "strong", "em"],
  ...["code", "pre", "a", "img", "table", "thead", "tbody", "tr", "th", "td"],
];

/** The properties that say something the reader sees, beside those set here. */
const KEPT_PROPERTIES: Readonly<Record<string, string>> = { ol: "start", th: "align", td: "align" };

/** Marks a paragraph that is markup of the file, whose line breaks stay. */
export const VERBATIM = "data-verbatim";
/** The heading's level in the file, which its size goes by. */
export const DEPTH = "data-depth";
/** Marks a link whose words already say that it opens a new tab. */
export const TOLD = "data-told";

/** The smallest heading there is. */
const LOWEST_LEVEL = 6;

const text = (value: string): Content => ({ type: "text", value });

const element = (tagName: string, properties: Properties, children: Content[] = []): Element => ({
  type: "element",
  tagName,
  properties,
  children,
});

/** The blocks that hold other blocks; markup right inside them stands on its own. */
const BLOCKS: ReadonlySet<string> = new Set([
  "root",
  "blockquote",
  "listItem",
  "footnoteDefinition",
]);

/** Markup in the file becomes text at once, before anything could read it as markup. */
export const HANDLERS: Handlers = {
  html: (_state, node: { value: string }, parent?: { type: string }) =>
    parent !== undefined && BLOCKS.has(parent.type)
      ? element("p", { [VERBATIM]: "" }, [text(node.value)])
      : text(node.value),
};

/** What the tree needs to know of the place it is shown in. */
export interface TreeOptions {
  /** The address of the page. */
  page: string;
  /** What the ids of this document begin with, so that two on one page do not meet. */
  prefix: string;
  /** The level of the file's highest heading on the page. */
  topLevel: number;
  /** The words of a link to a picture that has none. */
  openPicture: string;
}

/** The words that stand for a picture; none when the file gives none. */
function altOf({ properties }: Element): string {
  return typeof properties.alt === "string" ? properties.alt : "";
}

/** The words of a heading; a picture's are its alternative text, wherever the picture is. */
function wordsOf(node: Content): string {
  if (node.type === "text") return node.value;
  if (node.type !== "element") return "";
  if (node.tagName === "img") return altOf(node);
  return node.children.map(wordsOf).join("");
}

/** Rebuilds one document. */
class Tree {
  private readonly options: TreeOptions;
  private readonly headings: { heading: Element; depth: number; words: string }[] = [];

  constructor(options: TreeOptions) {
    this.options = options;
  }

  build(children: readonly Content[]): Content[] {
    const built = this.all(children, false);
    this.nameHeadings();
    return built;
  }

  private all(nodes: readonly Content[], inLink: boolean): Content[] {
    return nodes.flatMap((node) => {
      if (node.type === "text") return [node];
      return node.type === "element" ? this.one(node, inLink) : [];
    });
  }

  private one(node: Element, inLink: boolean): Content[] {
    const { tagName, properties } = node;
    // What the parser adds to footnotes: a heading of its own and the way back.
    if (properties.id === "footnote-label" || "dataFootnoteBackref" in properties) return [];
    if (tagName === "input") return [text(properties.checked === true ? "[x]" : "[ ]")];
    if (tagName === "img") return this.picture(node, inLink);
    if (tagName === "a") return this.link(node, inLink);
    const children = this.all(node.children, inLink);
    if (!ALLOWED_ELEMENTS.includes(tagName)) return children;
    if (/^h[1-6]$/.test(tagName)) {
      const heading = element(tagName, {}, children);
      this.headings.push({ heading, depth: Number(tagName[1]), words: wordsOf(node) });
      return [heading];
    }
    const kept: Properties = {};
    for (const name of [KEPT_PROPERTIES[tagName], VERBATIM]) {
      if (name !== undefined && name in properties) kept[name] = properties[name];
    }
    return [element(tagName, kept, children)];
  }

  private link(node: Element, inLink: boolean): Content[] {
    const address = this.read(node.properties.href);
    if (inLink || "dataFootnoteRef" in node.properties || address.kind === "refused") {
      return this.all(node.children, inLink);
    }
    const href =
      address.kind === "heading"
        ? `#${this.options.prefix}${encodeURIComponent(address.anchor)}`
        : address.href;
    return [element("a", { href }, this.all(node.children, true))];
  }

  /** A picture of another site is not loaded: a link stands in its place. */
  private picture(node: Element, inLink: boolean): Content[] {
    const address = this.read(node.properties.src);
    const alt = altOf(node);
    if (address.kind === "ownSite") return [element("img", { src: address.href, alt })];
    if (address.kind !== "otherSite") return [text(alt)];
    const words = text(alt.trim() === "" ? this.options.openPicture : alt);
    if (inLink) return [words];
    const told: Properties = alt.trim() === "" ? { [TOLD]: "" } : {};
    return [element("a", { href: address.href, ...told }, [words])];
  }

  private read(address: Properties[string]) {
    return readAddress(typeof address === "string" ? address : "", this.options.page);
  }

  /** Gives every heading its anchor, and a level right below the heading it belongs to. */
  private nameHeadings(): void {
    const anchors = headingAnchors(this.headings.map(({ words }) => words));
    const above: number[] = [];
    this.headings.forEach(({ heading, depth }, index) => {
      while ((above.at(-1) ?? 0) >= depth) above.pop();
      const level = Math.min(this.options.topLevel + above.length, LOWEST_LEVEL);
      above.push(depth);
      heading.tagName = `h${String(level)}`;
      heading.properties = {
        id: `${this.options.prefix}${anchors[index] ?? ""}`,
        [DEPTH]: String(depth),
      };
    });
  }
}

/** The step that makes the parser's tree one that may be shown. */
export function allowedTree(options: TreeOptions) {
  return () =>
    (root: { children: Content[] }): void => {
      root.children = new Tree(options).build(root.children);
    };
}
