import type { Refusal } from "./overlap-refusal";
import { SpanRejection, type SpanRejectionProps } from "./span-rejection";

/** What {@link rejectionOf} words, from the props of a control. */
interface RejectionInput extends Pick<SpanRejectionProps, "items"> {
  /** The refused selection; null for none. */
  refusal: Refusal | null;
  /** The page's own sentence for a selection that crosses marks. */
  overlapMessage?: SpanRejectionProps["message"];
}

/** Why a selection was refused, or null: a dialogue keeps no place for a sentence there is none of. */
export function rejectionOf({ refusal, items, overlapMessage }: RejectionInput) {
  if (refusal === null) return null;
  return <SpanRejection refusal={refusal} items={items} message={overlapMessage} />;
}
