import { ChevronDown, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";
import { Button } from "@/components/ui/button";
import { EmptyCompact } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { cssVar } from "./css-vars";
import { TaxonomySelectedTag } from "./taxonomy-selected-tag";

/** One node of the flattened tree. */
export interface SelectorNode {
  /** The node id, what is selected. */
  id: string;
  /** Its display name. */
  name: string;
  /** Its names from the root, 「emotion › joy」. */
  path: string;
  /** Its level, roots being 1. */
  depth: number;
}

/** Props of {@link TaxonomySelector}. */
export interface TaxonomySelectorProps {
  /** Every node in pre-order. */
  nodes: readonly SelectorNode[];
  /** The selected ids, in the order chosen. */
  selected: readonly string[];
  /** A node was ticked or unticked. */
  onToggle: (id: string) => void;
  /** The 「最多可選數量」 setting; 0 is no limit. */
  limit: number;
  /** Lines below the trigger: data errors and the over-limit sentence. */
  errors: readonly string[];
  /** The panel's accessible name prefix, the output type's name. */
  label: string;
}

const INDENT_MAX = 5;

/** The nodes whose own or ancestors' names contain `query`. */
function matching(nodes: readonly SelectorNode[], query: string): readonly SelectorNode[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return nodes;
  return nodes.filter((node) => node.path.toLowerCase().includes(needle));
}

/** Props of {@link SelectorOptions}. */
interface SelectorOptionsProps extends Pick<TaxonomySelectorProps, "selected" | "onToggle"> {
  /** The nodes shown. */
  nodes: readonly SelectorNode[];
  /** Unticked options are not selectable. */
  full: boolean;
}

/** The flat list: one checkbox per node, indented by level, named by its full path. */
function SelectorOptions({ nodes, selected, onToggle, full }: SelectorOptionsProps) {
  const { t } = useTranslation("taskNew");
  if (nodes.length === 0) return <EmptyCompact>{t("labelConfig.selector.noMatch")}</EmptyCompact>;
  return (
    <div role="group" aria-label={t("labelConfig.selector.options")} className="flex flex-col">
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
              className="size-4 cursor-[inherit] accent-ring"
              onChange={() => {
                if (!disabled) onToggle(node.id);
              }}
            />
            <span aria-hidden="true">{node.name}</span>
          </label>
        );
      })}
    </div>
  );
}

/** Props of {@link SelectorPanel}. */
interface SelectorPanelProps extends SelectorOptionsProps {
  /** The search text. */
  query: string;
  /** The search text was typed. */
  onQuery: (query: string) => void;
}

/** The panel: a fixed title, close button and search over the list. */
function SelectorPanel({ query, onQuery, ...options }: SelectorPanelProps) {
  const { t } = useTranslation("taskNew");
  return (
    <>
      <div className="flex flex-col gap-(--space-sm) border-b border-border p-(--space-sm)">
        <div className="flex items-center justify-between">
          <span className="text-(length:--text-caption) font-bold text-foreground">
            {t("labelConfig.selector.title")}
          </span>
          <PopoverClose asChild>
            <Button
              type="button"
              variant="neutral-outline"
              size="xs"
              className="size-7 p-0"
              aria-label={t("labelConfig.selector.close")}
            >
              <X aria-hidden="true" />
            </Button>
          </PopoverClose>
        </div>
        <Input
          type="search"
          value={query}
          aria-label={t("labelConfig.selector.search")}
          placeholder={t("labelConfig.selector.search")}
          className="h-8"
          onChange={(event) => {
            onQuery(event.target.value);
          }}
        />
      </div>
      <div className="overflow-y-auto p-(--space-xs)">
        <SelectorOptions {...options} nodes={matching(options.nodes, query)} />
      </div>
    </>
  );
}

/** Props of {@link SelectorNotes}. */
interface SelectorNotesProps {
  /** The error lines. */
  errors: readonly string[];
  /** The non-blocking over-limit hint; null when there is none. */
  hint: string | null;
}

/** The error lines and the over-limit hint below the trigger. */
function SelectorNotes({ errors, hint }: SelectorNotesProps) {
  return (
    <>
      {errors.map((line) => (
        <FieldError key={line} id={`taxonomy-error-${line}`} testId="taxonomy-max-exceeded" show>
          {line}
        </FieldError>
      ))}
      {hint === null ? null : (
        <p
          data-testid="taxonomy-max-hint"
          className="text-(length:--text-label) text-muted-foreground"
        >
          {hint}
        </p>
      )}
    </>
  );
}

/**
 * The multi-label preview's selector (ui-design §階層選擇器; spec
 * task-label-config 「階層選擇器」): the selected pills, a trigger shaped like
 * an input, the error lines below it, and a non-modal popover with a fixed
 * title, close button and search over a flat, indented list. Ticking keeps it
 * open and focus on the box; at the limit the unticked are not selectable.
 */
export function TaxonomySelector(props: TaxonomySelectorProps) {
  const { nodes, selected, onToggle, limit, errors, label } = props;
  const { t } = useTranslation("taskNew");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [said, setSaid] = useState("");
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const chosen = selected.filter((id) => byId.has(id));
  const unlimited = limit <= 0 || limit > nodes.length;
  const toggle = (id: string) => {
    const removing = chosen.includes(id);
    const count = chosen.length + (removing ? -1 : 1);
    const name = byId.get(id)?.name ?? id;
    setSaid(
      t(removing ? "labelConfig.selector.removed" : "labelConfig.selector.added", { name, count }),
    );
    onToggle(id);
  };
  return (
    <div className="flex flex-col gap-(--space-sm)">
      {chosen.length === 0 ? null : (
        <div className="flex flex-wrap gap-(--space-xs)">
          {chosen.map((id) => (
            <TaxonomySelectedTag
              key={id}
              name={byId.get(id)?.name ?? id}
              path={byId.get(id)?.path ?? id}
              onRemove={() => {
                toggle(id);
              }}
            />
          ))}
        </div>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid="taxonomy-selector-trigger"
            aria-haspopup="dialog"
            className="flex h-9 w-full items-center justify-between rounded-(--radius-md) border border-input bg-card px-3 text-left text-(length:--text-meta) text-foreground outline-none hover:border-primary focus-visible:border-primary"
          >
            {chosen.length === 0
              ? t("labelConfig.selector.trigger")
              : t("labelConfig.selector.triggerCount", { count: chosen.length })}
            <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          role="dialog"
          aria-label={`${label} ${t("labelConfig.selector.title")}`}
          align="start"
          className="flex max-h-[min(70vh,480px)] w-(--radix-popover-trigger-width) flex-col gap-0 p-0 shadow-xl max-[480px]:max-h-[78vh] max-[480px]:rounded-t-(--radius-xl)"
        >
          <SelectorPanel
            nodes={nodes}
            selected={chosen}
            onToggle={toggle}
            full={!unlimited && chosen.length >= limit}
            query={query}
            onQuery={setQuery}
          />
        </PopoverContent>
      </Popover>
      <div aria-live="polite" className="sr-only">
        {said}
      </div>
      <SelectorNotes
        errors={errors}
        hint={
          limit > 0 && limit > nodes.length
            ? t("labelConfig.selector.overLimit", { max: limit, count: nodes.length })
            : null
        }
      />
    </div>
  );
}
