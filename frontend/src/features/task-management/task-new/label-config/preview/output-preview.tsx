import { OUTPUT_PREVIEWS } from "./output-preview-registry";
import type { OutputPreviewProps } from "./output-preview-props";

/**
 * One output type's preview (ui-design §預覽的共通規則 第 3 條): the type's
 * name as the card title when its declaration says so (`showsPreviewTitle`),
 * then the component its `preview` kind maps to.
 */
export function OutputPreview(props: OutputPreviewProps) {
  const { type } = props;
  const Preview = OUTPUT_PREVIEWS[type.declaration.preview];
  return (
    <section
      aria-label={type.name}
      data-preview={type.declaration.preview}
      className="flex flex-col gap-(--space-sm)"
    >
      {type.declaration.showsPreviewTitle ? (
        <h4 className="text-(length:--text-caption) font-bold text-foreground">{type.name}</h4>
      ) : null}
      <Preview {...props} />
    </section>
  );
}
