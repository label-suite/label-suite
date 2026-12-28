import { memo, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { cssVar, type CssVars } from "@/components/answer-controls/css-vars";

import { AVATAR_MIX, speakerColor } from "./speaker-color";

/** One turn as it is drawn; what it says and where it stands is the page's. */
export interface ThreadTurn {
  /** The turn's number on the page. */
  number: string;
  /** Who speaks; null when nobody is named. */
  speaker: string | null;
  /** The text to show; "" when the turn has none. */
  text: string;
  /** It replies to another turn. */
  indented: boolean;
  /** To whom it replies, in the page's words; only `look="full"` writes it. */
  reply?: string;
}

/** Props of {@link DialogueThread} as a preview draws it. */
export interface PreviewThreadProps {
  /** One line a turn, in a frame: how the New Task page shows a dialogue. */
  look?: undefined;
  /** The turns shown, in order. */
  turns: readonly ThreadTurn[];
  /** The page's line about the turns it left out; absent, none was. */
  more?: string;
}

/** A turn whose text a control draws. */
export interface TurnText extends Pick<ThreadTurn, "number" | "speaker" | "text"> {
  /** Which turn it is, from 0. */
  index: number;
}

/**
 * Props of {@link DialogueThread} as the annotation workspace draws it.
 * `Drawing` is what a control draws in one turn, such as its marks.
 */
export interface FullThreadProps<Drawing> {
  /** Every turn with its avatar, and its text on a line of its own. */
  look: "full";
  /** All turns, in order; none when no turn has a text. */
  turns: readonly ThreadTurn[];
  /** What stands where there is no text, in the page's words. */
  empty: string;
  /**
   * Draws the text of a turn that has one; absent, it is plain. It must stay the
   * same function: another one draws every turn again.
   */
  drawText?: (turn: TurnText, drawing: Drawing | undefined) => ReactNode;
  /** What each turn is drawn with, by its index; the same value, the turn is not drawn again. */
  drawings?: ReadonlyMap<number, Drawing>;
  /** What stands over the turns, on the same ground; not where there are none. */
  top?: ReactNode;
  /** What comes after the turns, on the same ground. */
  children?: ReactNode;
}

/** Props of {@link DialogueThread}. */
export type DialogueThreadProps<Drawing> = PreviewThreadProps | FullThreadProps<Drawing>;

/**
 * A confirmed dialogue, one turn per row (ui-design §預覽的共通規則; Q14): the
 * number, the speaker and the text. A turn replying to another is indented.
 * It reads no locale file and does not judge who replies to whom.
 */
export function DialogueThread<Drawing = never>(props: DialogueThreadProps<Drawing>) {
  return props.look === "full" ? <FullThread {...props} /> : <PreviewThread {...props} />;
}

/** One line a turn, in a frame. */
function PreviewThread({ turns, more }: PreviewThreadProps) {
  return (
    <ol
      data-testid="dialogue-thread-preview"
      className="flex flex-col gap-(--space-xs) rounded-(--radius-md) border border-border bg-card px-4 py-3.5 text-(length:--text-caption)"
    >
      {turns.map((turn, index) => (
        <li
          key={index}
          data-testid="dialogue-thread-row"
          data-root={turn.indented ? "false" : "true"}
          className={
            turn.indented ? "flex gap-(--space-sm) pl-(--space-lg)" : "flex gap-(--space-sm)"
          }
        >
          <span data-testid="dialogue-utt-id" className="shrink-0 text-muted-foreground">
            {turn.number}
          </span>
          {turn.speaker === null ? null : (
            <span data-testid="dialogue-speaker" className="shrink-0 font-semibold text-foreground">
              {turn.speaker}
            </span>
          )}
          <span
            data-testid="dialogue-text"
            className="min-w-0 break-words whitespace-pre-wrap text-foreground"
          >
            {turn.text}
          </span>
        </li>
      ))}
      {more === undefined ? null : <li className="text-muted-foreground">{more}</li>}
    </ol>
  );
}

/**
 * Every turn on one subtle ground (dialogue-answering ui-design §一則發言,
 * §很長的對話): all of them are in the page, however many.
 */
function FullThread<Drawing>({
  turns,
  empty,
  drawText,
  drawings,
  children,
  top,
}: FullThreadProps<Drawing>) {
  return (
    <div
      data-testid="dialogue-block"
      className="min-w-0 rounded-(--radius-md) bg-surface-subtle px-3 py-2.5 text-(length:--text-caption) leading-loose text-foreground"
    >
      {turns.length === 0 ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <>
          {top}
          <ol>
            {turns.map((turn, index) => (
              <FullRow
                key={index}
                {...turn}
                index={index}
                empty={empty}
                drawText={drawText}
                drawing={drawings?.get(index)}
              />
            ))}
          </ol>
        </>
      )}
      {children}
    </div>
  );
}

/** Props of {@link FullRow}. */
interface FullRowProps<Drawing>
  extends ThreadTurn, Pick<FullThreadProps<Drawing>, "empty" | "drawText"> {
  /** Which turn it is, from 0. */
  index: number;
  /** What its text is drawn with. */
  drawing: Drawing | undefined;
}

/**
 * Lets the browser skip the rows out of sight, which stay in the page to be
 * found, read out and scrolled to (design D5). Until it has seen a row it takes
 * it for one with a single line of text: the line with the name and that line,
 * to which the browser adds the row's own padding. A focus ring may stand out
 * of the row a little; it would else be cut at the row's edge.
 */
const SKIPPED_OUT_OF_SIGHT =
  "[content-visibility:auto] [contain-intrinsic-block-size:auto_2lh] [overflow-clip-margin:4px]";

/** One turn: the avatar, and beside it who speaks and what is said. */
function Row<Drawing>(props: FullRowProps<Drawing>) {
  const { index, number, speaker, text, indented, reply, empty, drawText, drawing } = props;
  return (
    <li
      data-testid="dialogue-thread-row"
      className={cn(
        "flex min-w-0 gap-(--space-sm) py-0.5",
        SKIPPED_OUT_OF_SIGHT,
        indented && "pl-(--space-xl)",
      )}
    >
      {speaker === null ? null : <Avatar name={speaker} />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-(--space-sm)">
          {speaker === null ? null : (
            <span
              data-testid="dialogue-speaker"
              className="min-w-0 font-semibold [overflow-wrap:anywhere]"
            >
              {speaker}
            </span>
          )}
          <span
            data-testid="dialogue-utt-id"
            className="min-w-0 [overflow-wrap:anywhere] text-muted-foreground"
          >
            #{number}
          </span>
          {reply === undefined ? null : (
            <span
              data-testid="dialogue-reply-tag"
              className="min-w-0 text-(length:--text-label) leading-loose [overflow-wrap:anywhere] text-muted-foreground"
            >
              {reply}
            </span>
          )}
        </div>
        {text === "" ? (
          <p data-testid="dialogue-text" data-empty="true" className="text-muted-foreground">
            {empty}
          </p>
        ) : drawText === undefined ? (
          <p data-testid="dialogue-text" className="[overflow-wrap:anywhere] whitespace-pre-wrap">
            {text}
          </p>
        ) : (
          drawText({ index, number, speaker, text }, drawing)
        )}
      </div>
    </li>
  );
}

/** {@link Row}, drawn again only when what it is given changes; `memo` alone forgets `Drawing`. */
const FullRow = memo(Row) as typeof Row;

/** The colour of the avatars, mixed the same everywhere. */
const AVATAR_SHARES: CssVars = {
  "--avatar-ground": `${String(AVATAR_MIX.ground)}%`,
  "--avatar-letter": `${String(AVATAR_MIX.letter)}%`,
};

/** The first letter of a name in its colour; the name itself stands beside it. */
function Avatar({ name }: { name: string }) {
  return (
    <span
      data-testid="dialogue-avatar"
      aria-hidden="true"
      style={{ ...AVATAR_SHARES, ...cssVar("--avatar-color", speakerColor(name)) }}
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--avatar-color)_var(--avatar-ground),var(--surface-subtle))] text-(length:--text-meta) font-semibold text-[color-mix(in_srgb,var(--avatar-color)_var(--avatar-letter),var(--foreground))]"
    >
      {Array.from(name.trim())[0]}
    </span>
  );
}
