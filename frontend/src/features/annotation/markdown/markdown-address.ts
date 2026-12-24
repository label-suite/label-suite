/**
 * Where an address in guidelines leads (spec 04-02 §說明檔案的三種預覽 第 6 條;
 * annotation-workspace-instructions ui-design §Markdown 的排版). The one judge for
 * links and pictures. It judges the address the browser would really open, so
 * blanks, letter case and backslashes hide nothing, and it names what it takes:
 * whatever it does not know is refused.
 */

/** What an address is; `href` is the complete one, as the browser reads it. */
export type MarkdownAddress =
  | { kind: "ownSite"; href: string }
  | { kind: "otherSite"; href: string }
  | { kind: "mail"; href: string }
  /** A heading of the same file, by the anchor heading-anchors.ts gives it. */
  | { kind: "heading"; anchor: string }
  | { kind: "refused" };

const REFUSED: MarkdownAddress = { kind: "refused" };

/** The address without what the browser drops: control characters and blanks around it, line breaks in it. */
function strip(address: string): string {
  return address.replace(/^[\0-\x20]+|[\0-\x20]+$/g, "").replace(/[\t\n\r]/g, "");
}

/** The protocols an address may have. */
const PROTOCOLS: ReadonlySet<string> = new Set(["https:", "http:", "mailto:"]);

/**
 * Whether the address names another protocol behind blanks and control
 * characters. The parser writes those with percent signs, which would make a
 * page of this site out of ` java\nscript:`.
 */
function hidesProtocol(address: string, page: string): boolean {
  const bare = address.replace(/%(?:[01][\da-f]|20)/gi, "");
  return URL.canParse(bare, page) && !PROTOCOLS.has(new URL(bare, page).protocol);
}

/** Undoes the percent signs; an address that cannot be undone stays as it is. */
function decode(anchor: string): string {
  try {
    return decodeURIComponent(anchor);
  } catch {
    return anchor;
  }
}

/**
 * Judges one address.
 *
 * @param address The address as the file has it.
 * @param page The address of the page it is shown on.
 */
export function readAddress(address: string, page: string): MarkdownAddress {
  const stripped = strip(address);
  // An empty one would open this very page again.
  if (stripped === "" || !URL.canParse(stripped, page)) return REFUSED;
  if (stripped.startsWith("#")) return { kind: "heading", anchor: decode(stripped.slice(1)) };
  const { protocol, origin, href } = new URL(stripped, page);
  // The protocol first: a blob: address has the origin of the site that made it.
  if (protocol === "mailto:") return { kind: "mail", href };
  if (!PROTOCOLS.has(protocol) || hidesProtocol(stripped, page)) return REFUSED;
  return { kind: origin === new URL(page).origin ? "ownSite" : "otherSite", href };
}
