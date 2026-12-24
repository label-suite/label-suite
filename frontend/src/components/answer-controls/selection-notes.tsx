import type { OverlapMessage, Refusal } from "./overlap-refusal";
import { SnapNote } from "./snap-note";
import type { SourceItem } from "./source-text";
import { SpanRejection } from "./span-rejection";

/** Props of {@link SelectionNotes}. */
export interface SelectionNotesProps {
  /** The texts, in segment order. */
  items: readonly SourceItem[];
  /** Where a drag lands: `word` or `character`. */
  snap: string;
  /** The interface language, for word snapping. */
  locale: string;
  /** Said where the browser cannot find words; absent for nothing. */
  snapNotice?: string;
  /** The refused selection; null for none. */
  refusal: Refusal | null;
  /** The page's own sentence for a selection that crosses marks. */
  overlapMessage?: OverlapMessage;
  /** Nothing is selected to be marked, so nothing is said about it. */
  readOnly?: boolean;
}

/** What is said under a text about selecting in it. */
export function SelectionNotes(props: SelectionNotesProps) {
  if (props.readOnly === true) return null;
  return (
    <>
      <SnapNote snap={props.snap} locale={props.locale}>
        {props.snapNotice}
      </SnapNote>
      <SpanRejection refusal={props.refusal} items={props.items} message={props.overlapMessage} />
    </>
  );
}
