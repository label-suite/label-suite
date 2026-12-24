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

/** Props of {@link DialogueThread} as the annotation workspace draws it. */
export interface FullThreadProps {
  /** Every turn with its avatar, and its text on a line of its own. */
  look: "full";
  /** All turns, in order; none when no turn has a text. */
  turns: readonly ThreadTurn[];
  /** What stands where there is no text, in the page's words. */
  empty: string;
}

/** Props of {@link DialogueThread}. */
export type DialogueThreadProps = PreviewThreadProps | FullThreadProps;

/**
 * A confirmed dialogue, one turn per row (ui-design §預覽的共通規則; Q14): the
 * number, the speaker and the text. A turn replying to another is indented.
 * It reads no locale file and does not judge who replies to whom.
 */
export function DialogueThread(props: DialogueThreadProps) {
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

/** Every turn on one subtle ground (dialogue-answering ui-design §一則發言). */
function FullThread({ turns, empty }: FullThreadProps) {
  return (
    <div
      data-testid="dialogue-block"
      className="min-w-0 rounded-(--radius-md) bg-surface-subtle px-3 py-2.5 text-(length:--text-caption) leading-loose text-foreground"
    >
      {turns.length === 0 ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <ol>
          {turns.map((turn, index) => (
            <FullRow key={index} {...turn} empty={empty} />
          ))}
        </ol>
      )}
    </div>
  );
}

/** Props of {@link FullRow}. */
interface FullRowProps extends ThreadTurn {
  /** What stands in the place of a missing text. */
  empty: string;
}

/** One turn: the avatar, and beside it who speaks and what is said. */
function FullRow({ number, speaker, text, indented, reply, empty }: FullRowProps) {
  return (
    <li
      data-testid="dialogue-thread-row"
      className={cn("flex min-w-0 gap-(--space-sm) py-0.5", indented && "pl-(--space-xl)")}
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
        ) : (
          <p data-testid="dialogue-text" className="[overflow-wrap:anywhere] whitespace-pre-wrap">
            {text}
          </p>
        )}
      </div>
    </li>
  );
}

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
