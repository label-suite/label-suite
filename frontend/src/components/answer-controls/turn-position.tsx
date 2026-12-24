/** Props of {@link TurnPosition}. */
export interface TurnPositionProps {
  /** The turn's number, as the dialogue shows it. */
  number: string;
  /** The place in the turn's text, as the caller writes one; null when it is not known. */
  offsets: string | null;
}

/**
 * Where something is in a dialogue (dialogue-answering ui-design §位置怎麼寫):
 * the number of its turn, and the place in it where there is one. A dataset's
 * numbers may be long, so the number has 96px at most and is whole under the
 * pointer; the place is always whole.
 */
export function TurnPosition({ number, offsets }: TurnPositionProps) {
  const turn = `#${number}`;
  return (
    <>
      (
      <span title={turn} className="inline-block max-w-24 truncate align-bottom">
        {turn}
      </span>
      {offsets === null ? "" : `:${offsets}`})
    </>
  );
}
