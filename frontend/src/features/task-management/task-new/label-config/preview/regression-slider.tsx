import { useState, type ChangeEvent, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { Input } from "@/components/ui/input";

import { cssVar } from "./css-vars";

/** Props of {@link RegressionSlider}. */
export interface RegressionSliderProps {
  /** The dimension's name, naming the slider. */
  name: string;
  /** The lower bound. */
  min: number;
  /** The upper bound. */
  max: number;
  /** The slider's step. */
  step: number;
  /** The dimension's data colour. */
  color: string;
  /** Where it starts, the prefilled value (clamped); null starts in the middle. */
  initial?: number | null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** How many decimals `value` is written with. */
function decimalsOf(value: number): number {
  const [, fraction = ""] = String(value).split(".");
  return fraction.length;
}

const MOVES: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
};

/**
 * One slider's trial value and the box's text, kept in step (S115). The box
 * keeps any number in range (S116) and clamps one out of range on change or
 * Enter (S117). The slider steps by the configured step on the keyboard and
 * while dragged; otherwise its step is "any", so a typed fraction shows as
 * typed (the prototype's `regression-slider-input`).
 */
function useSliderValue(min: number, max: number, step: number, initial: number | null) {
  const start = initial === null ? (min + max) / 2 : clamp(initial, min, max);
  const [value, setValue] = useState(start);
  const [typed, setTyped] = useState(String(start));
  const [dragging, setDragging] = useState(false);
  const show = (next: number) => {
    setValue(next);
    setTyped(String(next));
  };
  const commit = () => {
    const number = Number(typed);
    show(typed.trim() === "" || !Number.isFinite(number) ? value : clamp(number, min, max));
  };
  return {
    value,
    typed,
    dragging,
    setDragging,
    commit,
    onSlider: (event: ChangeEvent<HTMLInputElement>) => {
      show(event.target.valueAsNumber);
    },
    onSliderKey: (event: KeyboardEvent<HTMLInputElement>) => {
      const move = MOVES[event.key];
      let next: number | null = null;
      if (move !== undefined) {
        next = Number((value + move * step).toFixed(Math.max(decimalsOf(value), decimalsOf(step))));
      } else if (event.key === "Home") next = min;
      else if (event.key === "End") next = max;
      if (next === null) return;
      event.preventDefault();
      show(clamp(next, min, max));
    },
    onBox: (event: ChangeEvent<HTMLInputElement>) => {
      setTyped(event.target.value);
      const number = event.target.valueAsNumber;
      if (Number.isFinite(number) && number >= min && number <= max) setValue(number);
    },
    onBoxKey: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") commit();
    },
  };
}

/**
 * The width of the slider thumb Chromium draws, in pixels. The thumb's centre
 * travels the track less half of it at each end, so the value above it does too.
 */
const THUMB = 16;

/**
 * One dimension's slider row (ui-design §八種預覽互動「單維度」): the minimum,
 * a native range slider with the current value above its thumb, and a number
 * box. It starts at the prefilled value, or in the middle without one.
 */
export function RegressionSlider({
  name,
  min,
  max,
  step,
  color,
  initial = null,
}: RegressionSliderProps) {
  const { t } = useTranslation("taskNew");
  const slider = useSliderValue(min, max, step, initial);
  const share = (slider.value - min) / (max - min);

  return (
    <div
      style={cssVar("--dimension-color", color)}
      className="flex items-end gap-(--space-sm) text-(length:--text-label)"
    >
      <span className="min-w-6 shrink-0 pb-px text-center leading-(--leading-body-zh) text-muted-foreground">
        {min}
      </span>
      <div className="relative min-w-0 flex-1 pt-8">
        <output
          aria-live="polite"
          style={{
            left: `calc(${String(THUMB / 2)}px + (100% - ${String(THUMB)}px) * ${String(share)})`,
          }}
          className="absolute top-0 -translate-x-1/2 rounded-(--radius-sm) border border-(--dimension-color) bg-card min-w-7.5 px-1.75 py-0.5 text-center leading-(--leading-normal) font-bold text-(--dimension-color) after:absolute after:top-full after:left-1/2 after:size-1.5 after:-translate-x-1/2 after:-translate-y-0.75 after:rotate-45 after:border-r after:border-b after:border-(--dimension-color) after:bg-card"
        >
          {slider.value}
        </output>
        <input
          type="range"
          aria-label={name}
          min={min}
          max={max}
          step={slider.dragging ? step : "any"}
          value={slider.value}
          className="block w-full accent-(--dimension-color)"
          onChange={slider.onSlider}
          onKeyDown={slider.onSliderKey}
          onPointerDown={() => {
            slider.setDragging(true);
          }}
          onPointerUp={() => {
            slider.setDragging(false);
          }}
          onPointerCancel={() => {
            slider.setDragging(false);
          }}
        />
      </div>
      <Input
        type="number"
        aria-label={t("labelConfig.preview.valueInput", { name })}
        min={min}
        max={max}
        step="any"
        value={slider.typed}
        className="h-9.5 w-17 shrink-0 rounded-(--radius-sm) px-2 py-1.5 text-center text-(length:--text-meta) font-semibold"
        onChange={slider.onBox}
        onBlur={slider.commit}
        onKeyDown={slider.onBoxKey}
      />
    </div>
  );
}
