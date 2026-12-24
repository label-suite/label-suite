import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { addDays, addMonths, monthOf } from "@/lib/date";
import { cn } from "@/lib/utils";

/** A range of calendar days, `YYYY-MM-DD`; null where that end is open. */
export interface DateRange {
  /** The first day. */
  from: string | null;
  /** The last day. */
  to: string | null;
}

/** Props of {@link MonthPanel}. */
export interface MonthPanelProps {
  /** The range chosen now. */
  value: DateRange;
  /** The day it is, `YYYY-MM-DD`. */
  today: string;
  /** Both ends were picked, the earlier one first. */
  onPick: (range: DateRange) => void;
}

/** How many days each arrow key goes. */
const STEPS: Partial<Record<string, number>> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

const CONTROL =
  "inline-flex h-9 min-w-9 cursor-pointer items-center justify-center rounded-(--radius-sm) outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid max-md:min-h-11";

/** Two days in their order. */
function inOrder(one: string, other: string): { from: string; to: string } {
  return one < other ? { from: one, to: other } : { from: other, to: one };
}

/** Where `day` is in the range that is drawn: at an end, between them, or outside. */
function placeIn({ from, to }: DateRange, day: string): "end" | "between" | undefined {
  if (day === from || day === to) return "end";
  return from !== null && to !== null && day > from && day < to ? "between" : undefined;
}

/** Props of {@link MonthButton}. */
interface MonthButtonProps {
  /** What it is called. */
  name: string;
  /** Its arrow. */
  icon: LucideIcon;
  /** It was pressed. */
  onPress: () => void;
}

/** One of the two buttons that change the month. */
function MonthButton({ name, icon: Icon, onPress }: MonthButtonProps) {
  return (
    <button
      type="button"
      aria-label={name}
      onClick={onPress}
      className={cn(CONTROL, "font-normal hover:bg-muted")}
    >
      <Icon aria-hidden="true" className="size-3.5" />
    </button>
  );
}

/** Props of {@link DayButton}. */
interface DayButtonProps {
  /** The day, `YYYY-MM-DD`, also its name. */
  day: string;
  /** Where it is in the range that is drawn. */
  place: "end" | "between" | undefined;
  /** It is an end somebody really picked. */
  pressed: boolean;
  /** It is the day it is. */
  isToday: boolean;
  /** It is the one day Tab stops at. */
  current: boolean;
  /** It was picked. */
  onPick: () => void;
  /** The pointer is over it. */
  onReach: () => void;
}

/** One day of the month. */
function DayButton({ day, place, pressed, isToday, current, onPick, onReach }: DayButtonProps) {
  return (
    <button
      type="button"
      aria-label={day}
      aria-pressed={pressed}
      data-range={place}
      tabIndex={current ? 0 : -1}
      onClick={onPick}
      onMouseEnter={onReach}
      className={cn(
        CONTROL,
        place === undefined && "hover:bg-muted",
        place === "between" && "rounded-none bg-accent text-primary",
        // The frame of the other days has the colour of an end, so an end has its own, further in.
        place === "end" &&
          "bg-ring font-semibold text-primary-foreground focus-visible:-outline-offset-4 focus-visible:outline-primary-foreground",
        isToday && place !== "end" && "underline underline-offset-4",
      )}
    >
      {Number(day.slice(8))}
    </button>
  );
}

/** What is being picked: the first day, the day Tab stops at, and what to draw. */
function useRangePicking({ value, today, onPick }: MonthPanelProps) {
  /** The first day picked; nothing is told before the second. */
  const [start, setStart] = useState<string | null>(null);
  /** The day Tab stops at, which also decides the month. */
  const [current, setCurrent] = useState(value.from ?? value.to ?? today);
  /** The other end while only one is picked: the current day, or the one under the pointer. */
  const [reached, setReached] = useState(current);

  const goTo = (day: string) => {
    setCurrent(day);
    setReached(day);
  };
  const pick = (day: string) => {
    if (start !== null) {
      onPick(inOrder(start, day));
      return;
    }
    setStart(day);
    goTo(day);
  };
  const drawn = start === null ? value : inOrder(start, reached);
  const picked = start === null ? [value.from, value.to] : [start];
  return { start, current, drawn, picked, goTo, pick, reach: setReached };
}

/** Props of {@link MonthHead}. */
interface MonthHeadProps {
  /** A day of the month. */
  current: string;
  /** Another month was asked for: the same day in it. */
  onMove: (day: string) => void;
}

/** The month's name between the two buttons that change it. */
function MonthHead({ current, onMove }: MonthHeadProps) {
  const { t } = useTranslation("listControls");
  const { year, month } = monthOf(current);
  return (
    <div data-slot="range-head" className="mb-1.5 flex items-center justify-between font-semibold">
      <MonthButton
        name={t("previousMonth")}
        icon={ChevronLeft}
        onPress={() => {
          onMove(addMonths(current, -1));
        }}
      />
      <span aria-live="polite">{t("month", { year, name: t(`months.${String(month)}`) })}</span>
      <MonthButton
        name={t("nextMonth")}
        icon={ChevronRight}
        onPress={() => {
          onMove(addMonths(current, 1));
        }}
      />
    </div>
  );
}

/** Props of {@link MonthColumns}. */
interface MonthColumnsProps {
  /** How many places the first day stands in from Sunday. */
  blanks: number;
}

/** The seven weekdays and the empty places before the first day; only for the eye. */
function MonthColumns({ blanks }: MonthColumnsProps) {
  const { t } = useTranslation("listControls");
  return (
    <>
      {[0, 1, 2, 3, 4, 5, 6].map((weekday) => (
        <span
          key={weekday}
          data-slot="range-weekday"
          aria-hidden="true"
          className="text-(length:--text-meta) leading-7.5 font-medium text-muted-foreground"
        >
          {t(`weekdays.${String(weekday)}`)}
        </span>
      ))}
      {Array.from({ length: blanks }, (_, blank) => (
        <span key={`blank-${String(blank)}`} />
      ))}
    </>
  );
}

/**
 * The calendar of a range of days (spec 03-01 §篩選按鈕, 03-03 §工時紀錄 17 to
 * 23). It is mounted when its panel opens, so a day that was picked without a
 * second one is forgotten with it.
 */
export function MonthPanel(props: MonthPanelProps) {
  const { t } = useTranslation("listControls");
  const { start, current, drawn, picked, goTo, pick, reach } = useRangePicking(props);
  const grid = useRef<HTMLDivElement>(null);
  const takesFocus = useRef(false);

  useLayoutEffect(() => {
    if (!takesFocus.current) return;
    takesFocus.current = false;
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  });

  const walk = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = STEPS[event.key];
    if (step === undefined) return;
    event.preventDefault();
    takesFocus.current = true;
    goTo(addDays(current, step));
  };

  const month = monthOf(current);
  const first = `${current.slice(0, 7)}-01`;
  const days = Array.from({ length: month.days }, (_, index) => addDays(first, index));
  return (
    <>
      <MonthHead current={current} onMove={goTo} />
      <div
        ref={grid}
        role="presentation"
        onKeyDown={walk}
        onMouseLeave={() => {
          reach(current);
        }}
        className="grid grid-cols-7 text-center"
      >
        <MonthColumns blanks={month.firstWeekday} />
        {days.map((day) => (
          <DayButton
            key={day}
            day={day}
            place={placeIn(drawn, day)}
            pressed={picked.includes(day)}
            isToday={day === props.today}
            current={day === current}
            onPick={() => {
              // The second pick closes the panel, and the focus goes to the button.
              takesFocus.current = start === null;
              pick(day);
            }}
            onReach={() => {
              reach(day);
            }}
          />
        ))}
      </div>
      <p
        data-slot="range-help"
        role="status"
        className="mx-1 mt-1.5 mb-0.5 text-(length:--text-meta) text-muted-foreground"
      >
        {t(start === null ? "pickStart" : "pickEnd")}
      </p>
    </>
  );
}
