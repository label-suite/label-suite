/**
 * The previews' order (design D3; clarification Q8): by each declaration's
 * `previewOrder`, smaller first, over the chosen output types only. The
 * panels keep the tick order (Q16); only the previews are sorted.
 */

/** Anything carrying its output type's declaration. */
interface WithPreviewOrder {
  /** The output type's settings declaration. */
  settings: { previewOrder: number };
}

/** The chosen output types in preview order; the input is not changed. */
export function orderPreviews<T extends WithPreviewOrder>(chosen: readonly T[]): T[] {
  return [...chosen].sort((a, b) => a.settings.previewOrder - b.settings.previewOrder);
}
