import { ChevronDown } from "lucide-react";
import { type Ref, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type { SelectorNode } from "./answer-settings";
import { SelectorPanel } from "./taxonomy-options";
import { TaxonomySelectedTag } from "./taxonomy-selected-tag";
import { ROWS, useDeleteFocus } from "./use-delete-focus";
import { FieldError } from "@/components/field-error";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** At or below this width the panel is a sheet on the window's bottom (task-new.html:192). */
const PHONE_QUERY = "(max-width: 480px)";

function phoneQuery(): MediaQueryList | null {
  return typeof window.matchMedia === "function" ? window.matchMedia(PHONE_QUERY) : null;
}

function subscribePhone(onChange: () => void): () => void {
  const query = phoneQuery();
  query?.addEventListener("change", onChange);
  return () => {
    query?.removeEventListener("change", onChange);
  };
}

/** True on a phone-wide window; false without matchMedia. */
function usePhone(): boolean {
  return useSyncExternalStore(
    subscribePhone,
    () => phoneQuery()?.matches === true,
    () => false,
  );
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
  /** Said at the limit, under the trigger and in the open panel; absent for nothing. */
  limitMessage?: string;
  /** The panel is a sheet on the window's bottom on a phone; else it opens beside the trigger. */
  phoneSheet?: boolean;
  /** Moves the focus to the next chosen label once one is removed, or to the trigger. */
  keepsFocus?: boolean;
  /** Only to be looked at: it can be read and selected, and nothing can be changed. */
  readOnly?: boolean;
}

/** Props of {@link SelectorNotes}. */
interface SelectorNotesProps {
  /** The error lines. */
  errors: readonly string[];
  /** The non-blocking over-limit hint; null when there is none. */
  hint: string | null;
  /** The sentence about the limit; null when there is none. */
  limitNote: string | null;
}

/** The error lines and the over-limit hint below the trigger. */
function SelectorNotes({ errors, hint, limitNote }: SelectorNotesProps) {
  return (
    <>
      {errors.map((line) => (
        <FieldError key={line} id={`taxonomy-error-${line}`} testId="taxonomy-max-exceeded" show>
          {line}
        </FieldError>
      ))}
      {limitNote === null ? null : (
        <p
          role="status"
          data-testid="taxonomy-limit"
          className="text-(length:--text-label) text-muted-foreground"
        >
          {limitNote}
        </p>
      )}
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
 * Where the panel opens: under the trigger, or as a sheet on the window's
 * bottom; `beside` for a caller that never wants the sheet.
 */
function placement(phone: boolean, beside: boolean) {
  return {
    "data-placement": phone ? "sheet" : "dropdown",
    align: "start" as const,
    side: phone ? ("top" as const) : ("bottom" as const),
    sideOffset: phone ? 0 : undefined,
    avoidCollisions: !phone,
    className: cn(
      "flex w-(--radix-popover-trigger-width) flex-col gap-0 p-0 shadow-xl",
      phone
        ? "z-(--z-modal) max-h-[78vh] rounded-t-(--radius-xl) rounded-b-none"
        : "max-h-[min(70vh,480px)]",
      // Never over the trigger, which closes it: no higher than the room beside it.
      beside && "max-h-[min(70vh,480px,var(--radix-popover-content-available-height))]",
    ),
  };
}

/** A zero-height, full-width anchor on the window's bottom edge for the phone sheet. */
function SheetAnchor() {
  return (
    <PopoverAnchor asChild>
      <div
        aria-hidden="true"
        data-testid="taxonomy-selector-sheet-anchor"
        className="pointer-events-none fixed inset-x-0 bottom-0 h-0"
      />
    </PopoverAnchor>
  );
}

/** Props of {@link SelectedTags}. */
interface SelectedTagsProps {
  /** The chosen nodes, in the order chosen. */
  nodes: readonly SelectorNode[];
  /** The remove button of the node `id` was pressed; absent, they have none. */
  onRemove?: (id: string, button: HTMLElement) => void;
}

/** The chosen labels above the trigger; nothing without any. */
function SelectedTags({ nodes, onRemove }: SelectedTagsProps) {
  if (nodes.length === 0) return null;
  return (
    <div {...ROWS} className="flex flex-wrap gap-(--space-xs)">
      {nodes.map(({ id, name, path }) => (
        <TaxonomySelectedTag
          key={id}
          name={name}
          path={path}
          onRemove={
            onRemove === undefined
              ? undefined
              : (button) => {
                  onRemove(id, button);
                }
          }
        />
      ))}
    </div>
  );
}

/** Props of {@link SelectorTrigger}. */
interface SelectorTriggerProps {
  /** How many labels are chosen. */
  count: number;
  /** The button. */
  ref: Ref<HTMLButtonElement>;
}

/** The trigger shaped like an input, with how many labels are chosen. */
function SelectorTrigger({ count, ref }: SelectorTriggerProps) {
  const { t } = useTranslation("answerControls");
  return (
    <PopoverTrigger asChild ref={ref}>
      <button
        type="button"
        data-testid="taxonomy-selector-trigger"
        aria-haspopup="dialog"
        className="flex h-9 w-full items-center justify-between rounded-(--radius-md) border border-input bg-card px-3 text-left text-(length:--text-meta) text-foreground outline-none hover:border-primary focus-visible:border-primary"
      >
        {count === 0 ? t("selector.trigger") : t("selector.triggerCount", { count })}
        <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
      </button>
    </PopoverTrigger>
  );
}

/** The chosen labels and what is wrong with them, with nothing to choose or remove. */
function ChosenLabels({ nodes, selected, errors }: TaxonomySelectorProps) {
  const chosen = selected.flatMap((id) => nodes.find((node) => node.id === id) ?? []);
  return (
    <div className="flex flex-col gap-(--space-sm)">
      <SelectedTags nodes={chosen} />
      <SelectorNotes errors={errors} hint={null} limitNote={null} />
    </div>
  );
}

/**
 * The multi-label preview's selector (ui-design §階層選擇器; spec
 * task-label-config 「階層選擇器」): the selected pills, a trigger shaped like
 * an input, the error lines below it, and a non-modal popover with a fixed
 * title, close button and search over a flat, indented list. Ticking keeps it
 * open and focus on the box; at the limit the unticked are not selectable. At
 * 480px and below the panel is a sheet on the window's bottom, full width,
 * with a handle (ui-design 版面與控制項對照「階層選擇器 手機 390」), unless the
 * caller wants the trigger reachable there too (`phoneSheet`).
 */
export function TaxonomySelector(props: TaxonomySelectorProps) {
  return props.readOnly === true ? <ChosenLabels {...props} /> : <LabelChooser {...props} />;
}

/** The selector while labels can be chosen; its panel and its search are its own. */
function LabelChooser(props: TaxonomySelectorProps) {
  const {
    nodes,
    selected,
    onToggle,
    limit,
    errors,
    label,
    limitMessage,
    phoneSheet = true,
  } = props;
  const { t } = useTranslation("answerControls");
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [said, setSaid] = useState("");
  const phone = usePhone() && phoneSheet;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const chosen = selected.filter((id) => byId.has(id));
  const leave = useDeleteFocus(chosen.length);
  const unlimited = limit <= 0 || limit > nodes.length;
  const full = !unlimited && chosen.length >= limit;
  const limitNote = full ? (limitMessage ?? null) : null;
  const toggle = (id: string) => {
    const removing = chosen.includes(id);
    const count = chosen.length + (removing ? -1 : 1);
    const name = byId.get(id)?.name ?? id;
    setSaid(t(removing ? "selector.removed" : "selector.added", { name, count }));
    onToggle(id);
  };
  return (
    <div className="flex flex-col gap-(--space-sm)">
      <SelectedTags
        nodes={chosen.map((id) => byId.get(id)).filter((node) => node !== undefined)}
        onRemove={(id, button) => {
          if (props.keepsFocus === true) leave(button, trigger.current);
          toggle(id);
        }}
      />
      <Popover open={open} onOpenChange={setOpen}>
        <SelectorTrigger ref={trigger} count={chosen.length} />
        {phone ? <SheetAnchor /> : null}
        <PopoverContent
          role="dialog"
          aria-label={`${label} ${t("selector.title")}`}
          {...placement(phone, !phoneSheet)}
        >
          <SelectorPanel
            nodes={nodes}
            selected={chosen}
            onToggle={toggle}
            onRefuse={() => {
              if (limitNote !== null) setSaid(limitNote);
            }}
            full={full}
            limitNote={limitNote}
            query={query}
            onQuery={setQuery}
            sheet={phone}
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
            ? t("selector.overLimit", { max: limit, count: nodes.length })
            : null
        }
        limitNote={limitNote}
      />
    </div>
  );
}
