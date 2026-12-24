import { useId, useState, type ChangeEvent, type InputEvent, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { cssVar } from "./css-vars";
import { type DimensionRange, nearestStop, neighbourStop } from "./dimension-range";
import { Input } from "@/components/ui/input";

/** Props of {@link RegressionSlider}. */
export interface RegressionSliderProps {
  /** The dimension's name, naming the slider. */
  name: string;
  /** The lower bound. */
  min: number;
  /** The upper bound. */
  max: number;
  /** The distance of two stops; the last one is always the maximum. */
  step: number;
  /** The dimension's data colour. */
  color: string;
  /** The value; null, for none yet, draws the slider in the middle. */
  value: number | null;
  /** The value was changed, always to one in range. */
  onChange: (value: number) => void;
  /** Said beside the middle while there is no value; absent for nothing. */
  unscored?: string;
  /** The dimension is not to be scored: a dash for the value and an empty box. */
  cleared?: boolean;
  /** What is wrong with the value it came with, under the row. */
  error?: string | null;
  /** Only to be looked at: it can be read and selected, and nothing can be changed. */
  readOnly?: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const MOVES: Readonly<Record<string, 1 | -1>> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
};

/** What stands in the number box while it is typed, and the value it was typed at. */
interface Typed {
  /** The box's text. */
  text: string;
  /** The value it belongs to: another one from outside drops the text. */
  at: number;
}

/**
 * The slider's and the box's handlers over the value given (S115). The box
 * keeps any number in range (S116) and clamps one out of range on change or
 * Enter (S117). A drag lands on the nearest stop and an arrow key goes to the
 * next one (S228, S229); the native step is "any", because it would neither
 * reach a maximum the step does not divide nor show a typed fraction.
 */
function useSliderValue(
  range: DimensionRange,
  given: number | null,
  onChange: (value: number) => void,
) {
  const { min, max } = range;
  const value = given ?? (min + max) / 2;
  const [typed, setTyped] = useState<Typed | null>(null);
  const text = typed !== null && typed.at === value ? typed.text : null;
  const show = (next: number) => {
    setTyped(null);
    onChange(next);
  };
  const commit = () => {
    if (text === null) return;
    const number = Number(text);
    if (text.trim() === "" || !Number.isFinite(number)) setTyped(null);
    else show(clamp(number, min, max));
  };
  return {
    value,
    typed: text ?? String(value),
    commit,
    onSlider: (event: ChangeEvent<HTMLInputElement>) => {
      show(nearestStop(event.target.valueAsNumber, range));
    },
    onSliderKey: (event: KeyboardEvent<HTMLInputElement>) => {
      const move = MOVES[event.key];
      let next: number | null = null;
      if (move !== undefined) next = neighbourStop(value, move, range);
      else if (event.key === "Home") next = min;
      else if (event.key === "End") next = max;
      if (next === null) return;
      event.preventDefault();
      show(next);
    },
    onBox: (event: ChangeEvent<HTMLInputElement>) => {
      const number = event.target.valueAsNumber;
      const inRange = Number.isFinite(number) && number >= min && number <= max;
      setTyped({ text: event.target.value, at: inRange ? number : value });
      if (inRange) onChange(number);
    },
    // React reports no change when the number that stands there is typed over
    // itself, but the annotator gave it (04-02-S316).
    onBoxInput: (event: InputEvent<HTMLInputElement>) => {
      const same = event.currentTarget.value === (text ?? String(value));
      if (given === null && same && text === null) onChange(value);
    },
    onBoxKey: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") commit();
    },
  };
}

/**
 * What the two inputs do. Only looked at, the slider is not `disabled`,
 * because the browser would take its colour, and it is no tab stop, because
 * the box beside it says the same and can be copied from.
 */
function inputsOf(slider: ReturnType<typeof useSliderValue>, readOnly: boolean) {
  if (!readOnly) {
    return {
      slider: { onChange: slider.onSlider, onKeyDown: slider.onSliderKey },
      box: {
        onChange: slider.onBox,
        onInput: slider.onBoxInput,
        onBlur: slider.commit,
        onKeyDown: slider.onBoxKey,
      },
    };
  }
  const still = (event: KeyboardEvent) => {
    if (event.key !== "Tab") event.preventDefault();
  };
  return {
    slider: { "aria-disabled": true, tabIndex: -1, onChange: () => undefined, onKeyDown: still },
    box: { readOnly: true },
  };
}

/**
 * The width of the slider thumb Chromium draws, in pixels. The thumb's centre
 * travels the track less half of it at each end, so the value above it does too.
 */
const THUMB = 16;

/** Props of {@link ValueLabel}. */
interface ValueLabelProps {
  /** The value's text. */
  children: string;
  /** Where the value is on the track, from 0 to 1. */
  share: number;
}

/** The current value, above the slider's thumb. */
function ValueLabel({ children, share }: ValueLabelProps) {
  return (
    <output
      aria-live="polite"
      style={{
        left: `calc(${String(THUMB / 2)}px + (100% - ${String(THUMB)}px) * ${String(share)})`,
      }}
      className="absolute top-0 -translate-x-1/2 rounded-(--radius-sm) border border-(--dimension-color) bg-card min-w-7.5 px-1.75 py-0.5 text-center leading-(--leading-normal) font-bold text-(--dimension-color) after:absolute after:top-full after:left-1/2 after:size-1.5 after:-translate-x-1/2 after:-translate-y-0.75 after:rotate-45 after:border-r after:border-b after:border-(--dimension-color) after:bg-card"
    >
      {children}
    </output>
  );
}

/**
 * 「尚未評分」 beside the value in the middle: a hidden copy of the value keeps
 * its place, and the note wraps in what is left of the track, so it never
 * reaches the number box.
 */
function UnscoredNote({ id, value, note }: { id: string; value: string; note: string }) {
  return (
    <div className="absolute inset-x-0 top-0 grid h-7 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
      <span
        aria-hidden="true"
        className="invisible col-start-2 min-w-7.5 border px-1.75 text-center font-bold"
      >
        {value}
      </span>
      <span
        id={id}
        className="leading-tight font-medium text-(length:--text-label) text-muted-foreground"
      >
        {note}
      </span>
    </div>
  );
}

/**
 * One dimension's slider row (ui-design §八種預覽互動「單維度」): the minimum,
 * a native range slider with the current value above its thumb, and a number
 * box. The value comes from outside and every change is reported. A page that
 * asks for a score also says that there is none yet, and what is wrong with
 * the one it came with; both inputs are described by it.
 */
export function RegressionSlider(props: RegressionSliderProps) {
  const { name, min, max, step, color, value: given, onChange, cleared = false } = props;
  const { t } = useTranslation("answerControls");
  const id = useId();
  const slider = useSliderValue({ min, max, step }, given, onChange);
  const inputs = inputsOf(slider, props.readOnly === true);
  const note = given === null && !cleared ? props.unscored : undefined;
  const error = cleared ? null : (props.error ?? null);
  const ids = [note === undefined ? [] : `${id}-note`, error === null ? [] : `${id}-error`].flat();
  const described = ids.length === 0 ? undefined : ids.join(" ");

  return (
    <>
      <div
        style={cssVar("--dimension-color", color)}
        className="flex items-end gap-(--space-sm) text-(length:--text-label)"
      >
        <span className="min-w-6 shrink-0 pb-px text-center leading-(--leading-body-zh) text-muted-foreground">
          {min}
        </span>
        <div className="relative min-w-0 flex-1 pt-8">
          <ValueLabel share={(slider.value - min) / (max - min)}>
            {cleared ? "—" : String(slider.value)}
          </ValueLabel>
          {note === undefined ? null : (
            <UnscoredNote id={`${id}-note`} value={String(slider.value)} note={note} />
          )}
          <input
            type="range"
            aria-label={name}
            aria-describedby={described}
            min={min}
            max={max}
            step="any"
            value={slider.value}
            className="block w-full accent-(--dimension-color) aria-disabled:pointer-events-none"
            {...inputs.slider}
          />
        </div>
        <Input
          type="number"
          aria-label={t("valueInput", { name })}
          aria-describedby={described}
          min={min}
          max={max}
          step="any"
          value={cleared ? "" : slider.typed}
          className="h-9.5 w-17 shrink-0 rounded-(--radius-sm) px-2 py-1.5 text-center text-(length:--text-meta) font-semibold"
          {...inputs.box}
        />
      </div>
      {error === null ? null : (
        <p id={`${id}-error`} role="alert" className="text-(length:--text-label) text-error">
          {error}
        </p>
      )}
    </>
  );
}
