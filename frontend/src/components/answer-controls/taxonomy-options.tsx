import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { EmptyCompact } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { PopoverClose } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import type { SelectorNode } from "./answer-settings";
import { cssVar } from "./css-vars";

const INDENT_MAX = 5;

/** The nodes whose own or ancestors' names contain `query`. */
function matching(nodes: readonly SelectorNode[], query: string): readonly SelectorNode[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return nodes;
  return nodes.filter((node) => node.path.toLowerCase().includes(needle));
}

/** Props of {@link SelectorOptions}. */
interface SelectorOptionsProps {
  /** The selected ids. */
  selected: readonly string[];
  /** An option was ticked or unticked; one that cannot be ticked is not reported. */
  onToggle: (id: string) => void;
  /** An option was pressed that cannot be ticked. */
  onRefuse?: () => void;
  /** The nodes shown. */
  nodes: readonly SelectorNode[];
  /** Unticked options are not selectable. */
  full: boolean;
}

/** The flat list: one checkbox per node, indented by level, named by its full path. */
function SelectorOptions({ nodes, selected, onToggle, onRefuse, full }: SelectorOptionsProps) {
  const { t } = useTranslation("answerControls");
  if (nodes.length === 0) return <EmptyCompact>{t("selector.noMatch")}</EmptyCompact>;
  return (
    <div role="group" aria-label={t("selector.options")} className="flex flex-col">
      {nodes.map((node) => {
        const checked = selected.includes(node.id);
        const disabled = full && !checked;
        return (
          <label
            key={node.id}
            data-testid="taxonomy-preview-option"
            className={cn(
              "flex min-h-8 items-center gap-(--space-sm) rounded-(--radius-sm) py-1 pr-2 pl-(--indent) text-(length:--text-meta) font-semibold text-foreground max-[480px]:min-h-11",
              disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-muted",
            )}
            style={cssVar("--indent", `${String(8 + 16 * Math.min(node.depth - 1, INDENT_MAX))}px`)}
          >
            <input
              type="checkbox"
              data-node-id={node.id}
              checked={checked}
              aria-disabled={disabled}
              aria-label={node.path}
              className="size-4 shrink-0 cursor-[inherit] accent-ring dark:scheme-dark"
              onChange={() => {
                if (disabled) onRefuse?.();
                else onToggle(node.id);
              }}
            />
            <span aria-hidden="true" className="min-w-0 wrap-anywhere">
              {node.name}
            </span>
          </label>
        );
      })}
    </div>
  );
}

/** Props of {@link SelectorPanel}. */
export interface SelectorPanelProps extends SelectorOptionsProps {
  /** The search text. */
  query: string;
  /** The search text was typed. */
  onQuery: (query: string) => void;
  /** Drawn as a sheet on the window's bottom (≤480px). */
  sheet: boolean;
  /** The sentence about the limit, under the search box; null when there is none. */
  limitNote: string | null;
}

/** The panel: a fixed title, close button and search over the list; a handle on a phone. */
export function SelectorPanel({
  query,
  onQuery,
  sheet,
  limitNote,
  ...options
}: SelectorPanelProps) {
  const { t } = useTranslation("answerControls");
  return (
    <>
      <div className="flex flex-col gap-(--space-sm) border-b border-border p-(--space-sm)">
        {sheet ? (
          <span
            aria-hidden="true"
            data-testid="taxonomy-selector-handle"
            className="mx-auto h-1 w-11 rounded-full bg-border"
          />
        ) : null}
        <div className="flex items-center justify-between">
          <span className="text-(length:--text-caption) font-bold text-foreground">
            {t("selector.title")}
          </span>
          <PopoverClose asChild>
            <Button
              type="button"
              variant="neutral-outline"
              size="xs"
              className="size-7 p-0"
              aria-label={t("selector.close")}
            >
              <X aria-hidden="true" />
            </Button>
          </PopoverClose>
        </div>
        <Input
          type="search"
          value={query}
          aria-label={t("selector.search")}
          placeholder={t("selector.search")}
          className="h-8"
          onChange={(event) => {
            onQuery(event.target.value);
          }}
        />
        {limitNote === null ? null : (
          <p className="text-(length:--text-label) text-muted-foreground">{limitNote}</p>
        )}
      </div>
      <div className="overflow-y-auto p-(--space-xs)">
        <SelectorOptions {...options} nodes={matching(options.nodes, query)} />
      </div>
    </>
  );
}
