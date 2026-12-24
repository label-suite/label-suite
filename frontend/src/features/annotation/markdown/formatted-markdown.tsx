import { memo, useId, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import Markdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";

import { cn } from "@/lib/utils";

import { ALLOWED_ELEMENTS, DEPTH, HANDLERS, TOLD, VERBATIM, allowedTree } from "./markdown-tree";

/** Props of {@link FormattedMarkdown}. */
export interface FormattedMarkdownProps {
  /** The Markdown as it was written. */
  text: string;
  /** The level of the file's highest heading on the page. */
  topLevel: 3 | 4;
}

/** What the formatter hands to the component of one element. */
type Given<Tag extends keyof React.JSX.IntrinsicElements> = ComponentProps<Tag> & ExtraProps;

/** The wide things scroll in a box of their own, also by the keyboard. */
const SCROLLS =
  "mb-(--space-sm) overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** Columns keep room for a few words and break none, so a table that is too wide scrolls. */
const CELL =
  "min-w-20 border border-border px-2 py-1 text-left align-top [overflow-wrap:break-word]";

/** The size goes by the level in the file; the element's own level by the page. */
function Heading({ node, children, id }: Given<"h3">): ReactNode {
  const Tag = (node?.tagName ?? "h3") as "h3";
  return (
    <Tag
      id={id}
      tabIndex={-1}
      className={cn(
        "mt-(--space-md) mb-(--space-sm) font-heading leading-[1.4] font-semibold outline-none focus:ring-2 focus:ring-ring",
        Number(node?.properties[DEPTH]) <= 2
          ? "text-(length:--text-body)"
          : "text-(length:--text-caption)",
      )}
    >
      {children}
    </Tag>
  );
}

/** Goes to a heading of this file; without one nothing moves, and the address stays. */
function goTo(href: string): void {
  const heading = document.getElementById(decodeURIComponent(href.slice(1)));
  heading?.scrollIntoView({ block: "start" });
  heading?.focus({ preventScroll: true });
}

/** A link inside the file scrolls, a mail address goes to the mail program, all others open a new tab. */
function Link({ node, href = "", children }: Given<"a">): ReactNode {
  const { t } = useTranslation("annotationWorkspace");
  const inside = href.startsWith("#");
  const leaves = !inside && !href.startsWith("mailto:");
  return (
    <a
      href={href}
      className="text-primary underline"
      {...(leaves ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      onClick={(event) => {
        if (!inside) return;
        event.preventDefault();
        goTo(href);
      }}
    >
      {children}
      {leaves && node?.properties[TOLD] === undefined ? (
        <span className="sr-only">{t("guide.newTab")}</span>
      ) : null}
    </a>
  );
}

const COMPONENTS: Components = {
  h3: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
  a: Link,
  p: ({ node, children }) => (
    <p
      className={cn(
        "mb-(--space-sm)",
        node?.properties[VERBATIM] !== undefined && "whitespace-pre-wrap",
      )}
    >
      {children}
    </p>
  ),
  ul: ({ children }) => <ul className="mb-(--space-sm) list-disc pl-5">{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} className="mb-(--space-sm) list-decimal pl-5">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="mb-1">{children}</li>,
  code: ({ children }) => (
    <code className="rounded-(--radius-sm) bg-muted px-1 py-px font-mono text-(length:--text-label)">
      {children}
    </code>
  ),
  pre: ({ children }) => (
    <pre
      tabIndex={0}
      className={cn(
        SCROLLS,
        "rounded-(--radius-sm) bg-muted px-(--space-md) py-(--space-sm) [&_code]:p-0",
      )}
    >
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <div tabIndex={0} className={SCROLLS}>
      <table className="w-full border-collapse">{children}</table>
    </div>
  ),
  th: ({ children, style }) => (
    <th style={style} className={cn(CELL, "bg-muted font-semibold")}>
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td style={style} className={CELL}>
      {children}
    </td>
  ),
  img: ({ src, alt }) => (
    <img
      src={src}
      alt={alt}
      className="mb-(--space-sm) block h-auto max-w-full rounded-(--radius-sm)"
    />
  ),
};

/**
 * Markdown as it is meant to look. It becomes React elements and never HTML, so
 * nothing in the file can become markup of the page (Hard Rule 9). Loaded only
 * when a file is to be shown; {@link MarkdownDocument} is its one caller.
 */
export const FormattedMarkdown = memo(function FormattedMarkdown({
  text,
  topLevel,
}: FormattedMarkdownProps) {
  const { t } = useTranslation("annotationWorkspace");
  const tree = allowedTree({
    page: window.location.href,
    prefix: `${useId()}-`,
    topLevel,
    openPicture: t("guide.openPicture"),
  });
  return (
    <div data-formatted="" className="*:first:mt-0 *:last:mb-0">
      <Markdown
        remarkPlugins={[remarkGfm]}
        remarkRehypeOptions={{ handlers: HANDLERS }}
        rehypePlugins={[tree]}
        allowedElements={ALLOWED_ELEMENTS}
        unwrapDisallowed
        components={COMPONENTS}
      >
        {text}
      </Markdown>
    </div>
  );
});
