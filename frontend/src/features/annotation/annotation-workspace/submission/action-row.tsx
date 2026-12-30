import type { ReactNode, Ref } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { Lock, Save } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { formatLocalMonthDayTime } from "@/lib/date";
import { cn } from "@/lib/utils";

import { ACTION_PLACE } from "../dimensions";
import { useScrollRoom } from "../use-scroll-room";
import { LOCK_TONES, type ReviewLock } from "./answer-lock";
import type { AnswerWrite } from "./unsaved-answers";

/**
 * What the row says of the item: nothing is stored, he changed something, when
 * it was stored, or that a review has locked it, and then none of the others.
 */
export type SaveState =
  | { kind: "never" }
  | { kind: "changed" }
  | { kind: "saved"; at: string }
  | { kind: "locked"; lock: ReviewLock };

/** The two buttons, for the keys that press them. */
export interface ActionButtons {
  save?: Ref<HTMLButtonElement>;
  submit?: Ref<HTMLButtonElement>;
}

/** The words and the test id of the button that submits, where it is not 「送出標記」. */
export interface SubmitButton {
  words: string;
  testId: string;
}

/** Props of {@link ActionRow}. */
export interface ActionRowProps {
  /** The state of what he filled in; null for a reviewer, who has no drafts. */
  state: SaveState | null;
  /** What is being written. */
  writing: AnswerWrite | null;
  /** The one line above the buttons, which also says why one is off; null for none. */
  note: string | null;
  /** The ids, with a space between, of what says elsewhere on the page why the buttons are off. */
  reasonIds?: string;
  /** 「儲存草稿」 is off. */
  saveOff?: boolean;
  /** 「送出標記」 is off. */
  submitOff?: boolean;
  /** One of the two was pressed; absent, there is no button. */
  onPress?: (action: AnswerWrite) => void;
  /** What submitting now would do, left of its button; it is not read out as it changes. */
  consequence?: string;
  /** Another button than 「送出標記」 to submit with. */
  submit?: SubmitButton;
  /** What the row says itself, in the place of what is saved. */
  words?: string;
  /** The row's name; that of the two buttons when it is left out. */
  region?: string;
  /** The two buttons. */
  buttons?: ActionButtons;
}

const DOTS = {
  never: "bg-border",
  changed: "bg-warning",
  saved: "bg-cta",
} as const satisfies Record<Exclude<SaveState["kind"], "locked">, string>;

const PADLOCKS = { info: "text-info", warning: "text-warning" } as const;

/** The dot of a state, or the padlock of a locked item in the colour of its lock. */
function StateMark({ state }: { state: SaveState }) {
  if (state.kind === "locked") {
    return (
      <Lock
        aria-hidden="true"
        data-testid="ws-autosave-lock"
        className={cn("size-3.5 shrink-0", PADLOCKS[LOCK_TONES[state.lock]])}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-testid="ws-autosave-dot"
      className={cn("size-2 shrink-0 rounded-full", DOTS[state.kind])}
    />
  );
}

/** The words of a state. */
function useStateWords(state: SaveState): string {
  const { t } = useTranslation("annotationWorkspace");
  if (state.kind === "locked") return t(`lock.${state.lock}.state`);
  if (state.kind === "saved") {
    return t("saveState.saved", { time: formatLocalMonthDayTime(state.at) });
  }
  return t(`saveState.${state.kind}`);
}

/** One sentence, never one that something is being saved (§自動儲存狀態). */
function SaveStatus({ state, id }: { state: SaveState; id: string }): ReactNode {
  const words = useStateWords(state);
  return (
    <span
      id={id}
      data-testid="ws-autosave-status"
      data-state={state.kind}
      className="mr-auto flex min-w-0 items-center gap-1.5 text-(length:--text-label) text-muted-foreground"
    >
      <StateMark state={state} />
      <span>{words}</span>
    </span>
  );
}

/** Props of {@link Buttons}. */
interface ButtonsProps extends Pick<
  ActionRowProps,
  "state" | "writing" | "saveOff" | "submitOff" | "buttons" | "submit"
> {
  /** One of the two was pressed. */
  onPress: (action: AnswerWrite) => void;
  /** The id of what says why one is off: the line above them, or what stands elsewhere. */
  noteId: string | undefined;
  /** The id of what is saved. */
  stateId: string;
  /** The id of what submitting would do. */
  consequenceId: string | undefined;
}

const idsOf = (...ids: readonly (string | undefined)[]) =>
  ids.filter((each) => each !== undefined).join(" ") || undefined;

/** 「儲存草稿」, for who has drafts, and the one that submits. */
function Buttons(props: ButtonsProps) {
  const { state, writing, saveOff = false, submitOff = false, onPress, buttons } = props;
  const { noteId, stateId, consequenceId, submit } = props;
  const { t } = useTranslation("annotationWorkspace");
  const isBusy = writing !== null;
  return (
    <>
      {state === null ? null : (
        <Button
          ref={buttons?.save}
          type="button"
          variant="neutral-outline"
          data-testid="ws-save-btn"
          aria-describedby={idsOf(stateId, noteId)}
          aria-disabled={saveOff || isBusy}
          loading={writing === "draft"}
          onClick={() => {
            onPress("draft");
          }}
        >
          {writing === "draft" ? null : <Save aria-hidden="true" />}
          {t("actions.save")}
        </Button>
      )}
      <Button
        ref={buttons?.submit}
        type="button"
        variant="cta"
        data-testid={submit?.testId ?? "ws-submit-btn"}
        aria-describedby={idsOf(consequenceId, noteId)}
        aria-disabled={submitOff || isBusy}
        loading={writing === "submission"}
        onClick={() => {
          onPress("submission");
        }}
      >
        {submit?.words ?? t("actions.submit")}
      </Button>
    </>
  );
}

/**
 * The words for who cannot see the line above the buttons: what it says once it
 * changes while the item is open, and nothing of what stood there already,
 * which the buttons themselves tell.
 */
function useChangedNote(note: string | null): string {
  const [words, setWords] = useState("");
  const last = useRef(note);
  useEffect(() => {
    if (note === last.current) return;
    last.current = note;
    setWords(note ?? "");
  }, [note]);
  return words;
}

/**
 * The row at the bottom of the middle column (annotation-submission ui-design
 * §操作列): what is saved, and the two buttons. A button that is off keeps the
 * focus and is described by the line above it, so that who cannot see the line
 * hears why.
 */
export function ActionRow(props: ActionRowProps) {
  const { state, note, reasonIds, onPress, words, consequence, region } = props;
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const row = useRef<HTMLElement>(null);
  useScrollRoom(row, "bottom");
  const changed = useChangedNote(note);
  const noteId = note === null ? undefined : `${id}-note`;
  const stateId = `${id}-state`;
  const consequenceId = consequence === undefined ? undefined : `${id}-consequence`;
  return (
    <section
      ref={row}
      aria-label={region ?? t("actions.region")}
      data-testid="ws-action-row"
      className={cn(
        "flex flex-col gap-(--space-xs) border-t border-border bg-card px-(--space-lg) py-(--space-md)",
        ACTION_PLACE,
      )}
    >
      <p role="status" data-testid="ws-action-status" className="sr-only">
        {changed}
      </p>
      {note === null ? null : (
        <p
          id={noteId}
          data-testid="ws-action-note"
          className="text-(length:--text-label) text-muted-foreground"
        >
          {note}
        </p>
      )}
      <div className="flex items-center justify-end gap-(--space-sm)">
        {state === null ? null : <SaveStatus state={state} id={stateId} />}
        {words === undefined ? null : (
          <p
            data-testid="ws-action-words"
            className="mr-auto min-w-0 text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground"
          >
            {words}
          </p>
        )}
        {consequence === undefined ? null : (
          <p
            id={consequenceId}
            data-testid="ws-review-submit-consequence"
            className="min-w-0 text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground"
          >
            {consequence}
          </p>
        )}
        {onPress === undefined ? null : (
          <Buttons
            {...props}
            onPress={onPress}
            noteId={noteId ?? reasonIds}
            stateId={stateId}
            consequenceId={consequenceId}
          />
        )}
      </div>
    </section>
  );
}
