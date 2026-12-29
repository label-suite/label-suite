/**
 * What the component gallery shows (design D10). Primitives that declare
 * variants are bound to their exported arrays with `satisfies Record<...>`, so
 * a value added to a primitive must be added here too; the page renders from
 * these records, and the completeness test compares their keys with the
 * arrays at run time. The values below without a primitive array (Button
 * states, Input states, Switch states, Card parts, the Metric, Dialog, Popover,
 * Empty, Progress, Content Tabs, List Toolbar, List Filter, Data Table,
 * Sortable Table Head, Pagination, Color Dot, Accordion, Tooltip, Textarea and Breadcrumb samples) are declared by the
 * catalog itself.
 */
import type { AlertVariant } from "@/components/ui/alert";
import type { BadgeVariant } from "@/components/ui/badge";
import type { ButtonSize, ButtonVariant } from "@/components/ui/button";
import type { ChipSelection } from "@/components/ui/chip";
import type { DialogSize } from "@/components/ui/dialog";
import type { SeparatorOrientation } from "@/components/ui/separator";
import type { SheetSide } from "@/components/ui/sheet";
import type { SkeletonAnimation } from "@/components/ui/skeleton";
import type { StatusPillTone } from "@/components/ui/status-pill";
import type { ToastVariant } from "@/components/ui/toast";

/** How the gallery shows one declared value. */
export interface Demo {
  /** devGallery key of a translated visible name; without it the value itself is the name. */
  labelKey?: string;
  /** devGallery key of sample text shown after the name (the Alert and Toast messages). */
  sampleKey?: string;
}

/** Button states shown beside the sizes (ui-design.md §元件樹 /dev/gallery). */
export const buttonStateValues = ["disabled", "loading"] as const;
/** The three Input samples. */
export const inputStateValues = ["default", "invalid", "disabled"] as const;
/** The Textarea sample, shown in the Input section: one labelled multi-line field. */
export const textareaSampleValues = ["field"] as const;
/** The Label sample: one label tied to an Input. */
export const labelSampleValues = ["field"] as const;
/** The Switch states (profile-settings task 8.2): off, on, disabled, and the focus outline. */
export const switchStateValues = ["off", "on", "disabled", "focus"] as const;
/** The Color Dot sample: one dot in a fixed sample colour (task-new-output-settings D7). */
export const colorDotSampleValues = ["swatch"] as const;
/** The Card sample's parts; the section count is these names joined. */
export const cardPartValues = ["header", "content", "footer"] as const;
/** The Metric sample: one tile with fixed label and value text (dashboard-shell D7). */
export const metricSampleValues = ["tile"] as const;
/** The Accordion sample: two panels that open independently (task-new-output-settings D7). */
export const accordionSampleValues = ["panels"] as const;
/** The Dialog sample besides the sizes: the line above the actions row (`divided`). */
export const dialogSampleValues = ["divided"] as const;
/** The Popover sample: one button that opens a sample popover (workspace-tabs D11). */
export const popoverSampleValues = ["basic"] as const;
/**
 * The Tooltip samples: one help button and its bubble (task-new-output-settings
 * D7), and a disabled navigation item with its nav-hint bubble
 * (sidebar-task-role-disable D5).
 */
export const tooltipSampleValues = ["help", "navHint"] as const;
/**
 * The Empty samples: the panel-sized empty state, the compact one-line notice
 * the table-cell size (empty-state.md `.empty-state-cell`) and the whole-area
 * size (`.empty-state-page`).
 */
export const emptySampleValues = ["panel", "compact", "cell", "page"] as const;
/** The Progress sample: one named bar at a fixed value (task-new-basics D8). */
export const progressSampleValues = ["bar"] as const;
/** The Breadcrumb sample: a link, the separator `/` and the current page (task-detail-overview D9). */
export const breadcrumbSampleValues = ["trail"] as const;
/** The Breadcrumb sample's current page: a fixed 36-character id, unlike any real task id. */
export const breadcrumbSampleIdentifier = "3f2e1d0c-bbbb-4ccc-8ddd-0123456789ab";
/**
 * The Content Tabs samples: a row of two link tabs, the first current
 * (user-management D11), a group of two button tabs that switch in place
 * (role-settings design D13), and a row of three link tabs with arrow-key
 * navigation (task-detail-overview D9).
 */
export const contentTabsSampleValues = ["links", "buttons", "arrowKeys"] as const;
/**
 * The List Toolbar samples: a search box, one select and an action, stacked on
 * a phone; the layout of the filter buttons; and the row a phone alone has
 * (list-controls design D7).
 */
export const listToolbarSampleValues = ["filters", "withFilters", "sortOnly"] as const;
/**
 * The List Filter samples (list-controls design D7): one choice with nothing
 * and with something chosen, a value without an option, no option at all,
 * several people, and a range of days.
 */
export const listFilterSampleValues = [
  "unset",
  "set",
  "missing",
  "disabled",
  "people",
  "dateRange",
] as const;
/** The Sortable Table Head sample: three columns, of which one cannot be sorted. */
export const sortHeadSampleValues = ["table"] as const;
/** The Data Table sample: a two-row table in its scroll region. */
export const dataTableSampleValues = ["rows"] as const;
/** The Pagination sample: the summary, the page size and the page row. */
export const paginationSampleValues = ["pages"] as const;
/** The BlockedScreen samples (design D8): both kinds, then a long identifier. */
export const blockedSampleValues = ["notFound", "denied", "longIdentifier"] as const;

/** The samples' identifier: fixed, not translated, unlike any real task id. */
export const blockedSampleIdentifier = "demo-task-001";
/**
 * A 300-character identifier of letters, digits and hyphens with no spaces,
 * built at run time; hyphens only in its prefix, so the browser has to wrap it
 * at arbitrary characters rather than at hyphens.
 */
export const blockedLongIdentifier = `demo-long-${"a1b2c3d4e5".repeat(29)}`;

/**
 * The TraceIdLine samples (error-trace-id design D10): the four error
 * presentations that draw the line, then a 64-character id in a banner.
 */
export const traceIdSampleValues = ["banner", "block", "field", "toast", "longId"] as const;

/** The samples' trace id: a fixed UUID, unlike any request's. */
export const traceIdSample = "3f2e1d0c-aaaa-4bbb-8ccc-0123456789ab";
/** The longest trace id the screen accepts: 64 letters and digits, no hyphen to break at. */
export const traceIdLongSample = "0123456789abcdef".repeat(4);

/** The samples of what a ruling is made with: an item, what it says, and what it came to. */
export const rulingSampleValues = ["open", "misfit", "audience", "leaving", "ruled"] as const;

export type ButtonState = (typeof buttonStateValues)[number];
export type InputState = (typeof inputStateValues)[number];
export type TextareaSample = (typeof textareaSampleValues)[number];
export type LabelSample = (typeof labelSampleValues)[number];
export type SwitchState = (typeof switchStateValues)[number];
export type ColorDotSample = (typeof colorDotSampleValues)[number];
export type CardPart = (typeof cardPartValues)[number];
export type MetricSample = (typeof metricSampleValues)[number];
export type AccordionSample = (typeof accordionSampleValues)[number];
export type DialogSample = (typeof dialogSampleValues)[number];
export type PopoverSample = (typeof popoverSampleValues)[number];
export type TooltipSample = (typeof tooltipSampleValues)[number];
export type EmptySample = (typeof emptySampleValues)[number];
export type ProgressSample = (typeof progressSampleValues)[number];
export type BlockedSample = (typeof blockedSampleValues)[number];
export type TraceIdSample = (typeof traceIdSampleValues)[number];
export type RulingSample = (typeof rulingSampleValues)[number];
export type BreadcrumbSample = (typeof breadcrumbSampleValues)[number];
export type ContentTabsSample = (typeof contentTabsSampleValues)[number];
export type ListToolbarSample = (typeof listToolbarSampleValues)[number];
export type ListFilterSample = (typeof listFilterSampleValues)[number];
export type SortHeadSample = (typeof sortHeadSampleValues)[number];
export type DataTableSample = (typeof dataTableSampleValues)[number];
export type PaginationSample = (typeof paginationSampleValues)[number];

export const variantCatalog = {
  button: {
    variant: {
      default: {},
      cta: {},
      outline: {},
      secondary: {},
      ghost: {},
      destructive: {},
      "success-soft": {},
      "error-soft": {},
      "info-soft": {},
      "neutral-outline": {},
      "warning-soft": {},
      "error-outline": {},
      "ghost-error": {},
      "neutral-outline-error": {},
      "primary-outline": {},
      "primary-solid": {},
    } satisfies Record<ButtonVariant, Demo>,
    size: { xs: {}, sm: {}, md: {}, lg: {}, "2xs": {}, step: {} } satisfies Record<
      ButtonSize,
      Demo
    >,
    state: { disabled: {}, loading: {} } satisfies Record<ButtonState, Demo>,
  },
  input: {
    state: {
      default: { labelKey: "input.states.default" },
      invalid: { labelKey: "input.states.invalid" },
      disabled: { labelKey: "input.states.disabled" },
    } satisfies Record<InputState, Demo>,
  },
  textarea: {
    sample: { field: { labelKey: "textarea.label" } } satisfies Record<TextareaSample, Demo>,
  },
  label: {
    sample: { field: { labelKey: "label.field" } } satisfies Record<LabelSample, Demo>,
  },
  switch: {
    state: {
      off: { labelKey: "switch.states.off" },
      on: { labelKey: "switch.states.on" },
      disabled: { labelKey: "switch.states.disabled" },
      focus: { labelKey: "switch.states.focus" },
    } satisfies Record<SwitchState, Demo>,
  },
  badge: {
    variant: {
      success: {},
      warning: {},
      error: {},
      info: {},
      neutral: {},
      role: {},
      official: {},
    } satisfies Record<BadgeVariant, Demo>,
  },
  statusPill: {
    tone: {
      success: {},
      warning: {},
      error: {},
      info: {},
      cta: {},
      primary: {},
      official: {},
      neutral: {},
      muted: {},
      ink: {},
    } satisfies Record<StatusPillTone, Demo>,
  },
  chip: {
    selection: { single: {}, multiple: {} } satisfies Record<ChipSelection, Demo>,
  },
  colorDot: {
    sample: { swatch: {} } satisfies Record<ColorDotSample, Demo>,
  },
  alert: {
    variant: {
      info: { sampleKey: "alert.samples.info" },
      success: { sampleKey: "alert.samples.success" },
      warning: { sampleKey: "alert.samples.warning" },
      error: { sampleKey: "alert.samples.error" },
    } satisfies Record<AlertVariant, Demo>,
  },
  card: {
    part: { header: {}, content: {}, footer: {} } satisfies Record<CardPart, Demo>,
  },
  metric: {
    sample: { tile: {} } satisfies Record<MetricSample, Demo>,
  },
  separator: {
    orientation: { horizontal: {}, vertical: {} } satisfies Record<SeparatorOrientation, Demo>,
  },
  accordion: {
    sample: { panels: {} } satisfies Record<AccordionSample, Demo>,
  },
  dialog: {
    size: { sm: {}, default: {}, lg: {}, xl: {} } satisfies Record<DialogSize, Demo>,
    sample: { divided: {} } satisfies Record<DialogSample, Demo>,
  },
  popover: {
    sample: { basic: {} } satisfies Record<PopoverSample, Demo>,
  },
  toast: {
    variant: {
      success: { sampleKey: "toast.samples.success" },
      info: { sampleKey: "toast.samples.info" },
      warning: { sampleKey: "toast.samples.warning" },
      error: { sampleKey: "toast.samples.error" },
    } satisfies Record<ToastVariant, Demo>,
  },
  tooltip: {
    sample: { help: {}, navHint: {} } satisfies Record<TooltipSample, Demo>,
  },
  skeleton: {
    animation: { pulse: {}, shimmer: {} } satisfies Record<SkeletonAnimation, Demo>,
  },
  empty: {
    sample: { panel: {}, compact: {}, cell: {}, page: {} } satisfies Record<EmptySample, Demo>,
  },
  progress: {
    sample: { bar: {} } satisfies Record<ProgressSample, Demo>,
  },
  sheet: {
    side: { right: {}, bottom: {} } satisfies Record<SheetSide, Demo>,
  },
  breadcrumb: {
    sample: { trail: {} } satisfies Record<BreadcrumbSample, Demo>,
  },
  contentTabs: {
    sample: { links: {}, buttons: {}, arrowKeys: {} } satisfies Record<ContentTabsSample, Demo>,
  },
  listToolbar: {
    sample: { filters: {}, withFilters: {}, sortOnly: {} } satisfies Record<
      ListToolbarSample,
      Demo
    >,
  },
  listFilter: {
    sample: {
      unset: {},
      set: {},
      missing: {},
      disabled: {},
      people: {},
      dateRange: {},
    } satisfies Record<ListFilterSample, Demo>,
  },
  sortHead: {
    sample: { table: {} } satisfies Record<SortHeadSample, Demo>,
  },
  dataTable: {
    sample: { rows: {} } satisfies Record<DataTableSample, Demo>,
  },
  pagination: {
    sample: { pages: {} } satisfies Record<PaginationSample, Demo>,
  },
};

/**
 * The values of one catalog record, in declaration order. Object.entries types
 * keys as plain strings; the record is keyed by exactly `Value`, so narrowing
 * them back is safe.
 */
export function catalogEntries<Value extends string>(demos: Record<Value, Demo>): [Value, Demo][] {
  return Object.entries<Demo>(demos) as [Value, Demo][];
}

/** The `data-gallery-item` value the completeness test looks for. */
export function galleryItem(component: string, axis: string, value: string): string {
  return `${component}:${axis}:${value}`;
}

/**
 * The thirty sections, in page order; ids are the anchors the nav links
 * to. Status Pill follows Badge (annotator-list-view), Chip follows it and
 * Progress follows Skeleton · Empty (task-new-basics
 * D8); Color Dot follows Chip, Accordion follows Separator and Tooltip follows
 * Toast (task-new-output-settings D7); Breadcrumb sits between Sheet and
 * Content Tabs (task-detail-overview D9); List Filter follows List Toolbar and
 * Sortable Table Head follows Data Table (list-controls D7).
 */
export const gallerySections = [
  "button",
  "input",
  "label",
  "switch",
  "badge",
  "status-pill",
  "chip",
  "color-dot",
  "alert",
  "card",
  "metric",
  "separator",
  "accordion",
  "dialog",
  "popover",
  "toast",
  "tooltip",
  "states",
  "progress",
  "sheet",
  "breadcrumb",
  "content-tabs",
  "list-toolbar",
  "list-filter",
  "data-table",
  "sort-head",
  "pagination",
  "ruling",
  "blocked",
  "trace-id",
  "tokens",
] as const;

export type GallerySectionId = (typeof gallerySections)[number];
