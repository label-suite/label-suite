import type { Ref } from "react";

/** Props of {@link RowsEnd}. */
export interface RowsEndProps {
  /** Watched: the next rows are drawn when it comes near. */
  ref: Ref<HTMLLIElement>;
}

/** The end of what is drawn of a long list (`useRowSteps`); nothing to see or to hear. */
export function RowsEnd({ ref }: RowsEndProps) {
  return <li ref={ref} role="presentation" aria-hidden="true" />;
}
