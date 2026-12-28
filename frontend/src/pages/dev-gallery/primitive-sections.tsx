/**
 * The gallery sections of the primitives added after the first gallery: Label
 * and Separator (login-auth-guard task 6.3), Switch (profile-settings task 8.2), Dialog (sidebar-nav task 1.5),
 * Metric (dashboard-shell task 4.2), the Skeleton animations (task 4.1) and
 * the Skeleton · Empty section with Empty's three sizes (task-list task 5.2),
 * and Chip and Progress (task-new-basics task 2.4).
 * Kept apart from dev-gallery-page.tsx so that page stays under its size
 * ceiling (eslint.config.js NAMED_EXEMPTIONS).
 */
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Chip, ChipGroup, chipSelectionValues, type ChipSelection } from "@/components/ui/chip";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  dialogSizeValues,
  type DialogSize,
} from "@/components/ui/dialog";
import { Empty, EmptyCompact } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Metric } from "@/components/ui/metric";
import { Progress } from "@/components/ui/progress";
import { Separator, separatorOrientationValues } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";

import { GallerySection } from "./gallery-section";
import { catalogEntries, galleryItem, variantCatalog } from "./variant-catalog";

const NAMESPACE = "devGallery";

/** The Label section: one label tied to an Input, named by the label's text. */
export function LabelSection() {
  const { t } = useTranslation(NAMESPACE);
  const inputId = useId();

  return (
    <GallerySection id="label" title={t("sections.label")} meta={t("label.meta")}>
      {catalogEntries(variantCatalog.label.sample).map(([sample, demo]) => (
        <div
          key={sample}
          data-gallery-item={galleryItem("label", "sample", sample)}
          className="flex max-w-sm flex-col gap-(--space-sm)"
        >
          <Label htmlFor={inputId}>{t(demo.labelKey ?? sample)}</Label>
          <Input id={inputId} type="email" placeholder={t("label.placeholder")} />
        </div>
      ))}
    </GallerySection>
  );
}

/**
 * The Switch section (profile-settings task 8.2): off, on, disabled, and a
 * sample that keeps the `:focus-visible` outline drawn so it can be seen
 * without pressing Tab. Each switch is named by its state's text.
 */
export function SwitchSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection
      id="switch"
      title={t("sections.switch")}
      meta={t("switch.meta")}
      className="flex-row flex-wrap gap-(--space-xl)"
    >
      {catalogEntries(variantCatalog.switch.state).map(([state, demo]) => (
        <div
          key={state}
          data-gallery-item={galleryItem("switch", "state", state)}
          className="flex items-center gap-(--space-sm)"
        >
          <Switch
            aria-label={t(demo.labelKey ?? state)}
            defaultChecked={state !== "off"}
            disabled={state === "disabled"}
            className={state === "focus" ? "outline-2 outline-offset-2 outline-ring" : undefined}
          />
          <span aria-hidden="true" className="text-(length:--text-caption) text-muted-foreground">
            {t(demo.labelKey ?? state)}
          </span>
        </div>
      ))}
    </GallerySection>
  );
}

/** The Metric section (dashboard-shell D7): one tile, fixed label above fixed value. */
export function MetricSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection id="metric" title={t("sections.metric")} meta={t("metric.meta")}>
      {catalogEntries(variantCatalog.metric.sample).map(([sample]) => (
        <div
          key={sample}
          data-gallery-item={galleryItem("metric", "sample", sample)}
          className="max-w-60"
        >
          <Metric label={t("metric.label")} value={t("metric.value")} />
        </div>
      ))}
    </GallerySection>
  );
}

/**
 * The Skeleton samples (dashboard-shell D7): each declared animation once,
 * named by its value, as two bars.
 */
function SkeletonSamples() {
  return (
    <div className="grid grid-cols-1 gap-(--space-lg) md:grid-cols-2">
      {catalogEntries(variantCatalog.skeleton.animation).map(([animation]) => (
        <div
          key={animation}
          data-gallery-item={galleryItem("skeleton", "animation", animation)}
          className="flex flex-col gap-(--space-sm)"
        >
          <span className="text-(length:--text-caption) text-muted-foreground">{animation}</span>
          <Skeleton animation={animation} className="h-3.5 w-4/5" />
          <Skeleton animation={animation} className="h-3.5 w-[55%]" />
        </div>
      ))}
    </div>
  );
}

/**
 * The Skeleton · Empty section: the Skeleton animations, then Empty's panel,
 * compact, table-cell and whole-area samples (empty-state.md §變體).
 */
export function StatesSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection id="states" title={t("sections.states")} meta={t("states.meta")}>
      <SkeletonSamples />
      <Empty
        data-gallery-item={galleryItem("empty", "sample", "panel")}
        title={t("states.emptyTitle")}
        description={t("states.emptyDescription")}
      />
      <EmptyCompact data-gallery-item={galleryItem("empty", "sample", "compact")}>
        {t("states.emptyCompact")}
      </EmptyCompact>
      <Empty
        size="cell"
        data-gallery-item={galleryItem("empty", "sample", "cell")}
        title={t("states.emptyCellTitle")}
        description={t("states.emptyCellDescription")}
      />
      <Empty
        size="page"
        data-gallery-item={galleryItem("empty", "sample", "page")}
        description={t("states.emptyCellDescription")}
        action={
          <Button variant="neutral-outline" size="sm">
            {t("states.emptyPageAction")}
          </Button>
        }
      />
    </GallerySection>
  );
}

/** The Separator section: each orientation once, named by its value. */
export function SeparatorSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection
      id="separator"
      title={t("sections.separator")}
      meta={separatorOrientationValues.join(" · ")}
      className="flex-row flex-wrap items-stretch gap-(--space-xl)"
    >
      {catalogEntries(variantCatalog.separator.orientation).map(([orientation]) => (
        <div
          key={orientation}
          data-gallery-item={galleryItem("separator", "orientation", orientation)}
          className={
            orientation === "horizontal"
              ? "flex min-w-40 flex-1 flex-col gap-(--space-sm)"
              : "flex h-16 items-center gap-(--space-md)"
          }
        >
          <span className="text-(length:--text-caption) text-muted-foreground">{orientation}</span>
          <Separator orientation={orientation} />
        </div>
      ))}
    </GallerySection>
  );
}

/** Props of {@link DialogSample}. */
interface DialogSampleProps {
  /** The declared value shown, which names the opening button. */
  name: string;
  /** The panel's width; the default size when omitted. */
  size?: DialogSize;
  /** Whether the actions row has its line. */
  divided?: boolean;
}

/** One button that opens a sample dialog. */
function DialogSample({ name, size, divided }: DialogSampleProps) {
  const { t } = useTranslation(NAMESPACE);

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline">
          {name}
        </Button>
      </DialogTrigger>
      <DialogContent size={size} closeLabel={t("dialog.close")}>
        <DialogHeader>
          <DialogTitle>{t("dialog.title")}</DialogTitle>
          <DialogDescription>{t("dialog.description")}</DialogDescription>
        </DialogHeader>
        <p className="text-(length:--text-caption)">{t("dialog.body")}</p>
        <DialogFooter divided={divided}>
          <DialogClose asChild>
            <Button type="button">{t("dialog.confirm")}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The Dialog section (sidebar-nav D9; prototype-headings-dialog D3): a sample
 * dialog per size, and one whose actions row is divided.
 */
export function DialogSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection
      id="dialog"
      title={t("sections.dialog")}
      meta={`${t("count.sizes", { n: dialogSizeValues.length })} · ${t("dialog.meta")}`}
    >
      {catalogEntries(variantCatalog.dialog.size).map(([size]) => (
        <div key={size} data-gallery-item={galleryItem("dialog", "size", size)}>
          <DialogSample name={size} size={size} />
        </div>
      ))}
      {catalogEntries(variantCatalog.dialog.sample).map(([sample]) => (
        <div key={sample} data-gallery-item={galleryItem("dialog", "sample", sample)}>
          <DialogSample name={sample} divided />
        </div>
      ))}
    </GallerySection>
  );
}

/** The fixed options of each Chip sample, as devGallery keys under `chip.<selection>.options`. */
const CHIP_OPTIONS = {
  single: ["small", "medium", "large"],
  multiple: ["apple", "banana", "cherry"],
} as const satisfies Record<ChipSelection, readonly string[]>;

/** Props of {@link ChipSample}. */
interface ChipSampleProps {
  /** Which selection mode this sample shows. */
  selection: ChipSelection;
}

/** One titled chip group with fixed options, the first one selected. */
function ChipSample({ selection }: ChipSampleProps) {
  const { t } = useTranslation(NAMESPACE);
  const titleId = useId();
  const options = CHIP_OPTIONS[selection];
  const [single, setSingle] = useState<string | null>(options[0]);
  const [multiple, setMultiple] = useState<string[]>([options[0]]);
  const chips = options.map((option) => (
    <Chip key={option} value={option}>
      {t(`chip.${selection}.options.${option}`)}
    </Chip>
  ));

  return (
    <div
      data-gallery-item={galleryItem("chip", "selection", selection)}
      className="flex flex-col gap-(--space-sm)"
    >
      <span id={titleId} className="text-(length:--text-caption) text-muted-foreground">
        {t(`chip.${selection}.title`)}
      </span>
      {selection === "single" ? (
        <ChipGroup
          selection="single"
          aria-labelledby={titleId}
          value={single}
          onValueChange={setSingle}
        >
          {chips}
        </ChipGroup>
      ) : (
        <ChipGroup
          selection="multiple"
          aria-labelledby={titleId}
          value={multiple}
          onValueChange={setMultiple}
        >
          {chips}
        </ChipGroup>
      )}
    </div>
  );
}

/** The Chip section (task-new-basics D8): a single group, then a multiple group. */
export function ChipSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection
      id="chip"
      title={t("sections.chip")}
      meta={t("count.selection", { n: chipSelectionValues.length })}
    >
      {catalogEntries(variantCatalog.chip.selection).map(([selection]) => (
        <ChipSample key={selection} selection={selection} />
      ))}
    </GallerySection>
  );
}

/** The Progress section (task-new-basics D8): one bar at a fixed value, named. */
export function ProgressSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection id="progress" title={t("sections.progress")} meta={t("progress.meta")}>
      {catalogEntries(variantCatalog.progress.sample).map(([sample]) => (
        <div
          key={sample}
          data-gallery-item={galleryItem("progress", "sample", sample)}
          className="flex max-w-sm flex-col gap-(--space-sm)"
        >
          <span aria-hidden="true" className="text-(length:--text-caption) text-muted-foreground">
            {t("progress.label")}
          </span>
          <Progress value={40} aria-label={t("progress.label")} />
        </div>
      ))}
    </GallerySection>
  );
}
