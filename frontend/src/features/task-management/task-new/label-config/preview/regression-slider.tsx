import { useState, type KeyboardEvent } from "react";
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
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * One dimension's slider row (ui-design §八種預覽互動「單維度」): the minimum,
 * a native range slider with the current value above its thumb, and a number
 * box. Slider and box follow each other (S115). The box takes any number in
 * range without snapping to the step (S116); a number out of range is moved
 * to the nearest bound only on change or Enter (S117). It starts in the middle.
 */
export function RegressionSlider({ name, min, max, step, color }: RegressionSliderProps) {
  const { t } = useTranslation("taskNew");
  const [value, setValue] = useState((min + max) / 2);
  const [typed, setTyped] = useState(String((min + max) / 2));
  const share = ((value - min) / (max - min)) * 100;

  const commit = () => {
    const number = Number(typed);
    const next = typed.trim() === "" || !Number.isFinite(number) ? value : clamp(number, min, max);
    setValue(next);
    setTyped(String(next));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") commit();
  };

  return (
    <div
      style={cssVar("--dimension-color", color)}
      className="flex items-center gap-(--space-sm) text-(length:--text-label)"
    >
      <span className="shrink-0 text-muted-foreground">{min}</span>
      <div className="relative flex-1 pt-6">
        <output
          aria-live="polite"
          style={{ left: `${String(share)}%` }}
          className="absolute top-0 -translate-x-1/2 rounded-(--radius-sm) border border-(--dimension-color) bg-card px-1.5 text-(--dimension-color)"
        >
          {value}
        </output>
        <input
          type="range"
          aria-label={name}
          min={min}
          max={max}
          step={step}
          value={value}
          className="w-full accent-(--dimension-color)"
          onChange={(event) => {
            setValue(event.target.valueAsNumber);
            setTyped(event.target.value);
          }}
        />
      </div>
      <Input
        type="number"
        aria-label={t("labelConfig.preview.valueInput", { name })}
        min={min}
        max={max}
        step="any"
        value={typed}
        className="h-8 w-20 shrink-0"
        onChange={(event) => {
          setTyped(event.target.value);
          const number = event.target.valueAsNumber;
          if (Number.isFinite(number) && number >= min && number <= max) setValue(number);
        }}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}
