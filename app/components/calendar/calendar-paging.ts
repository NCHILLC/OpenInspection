import { useEffect, useRef, useState } from "react";
import { useNavigate, useNavigation, useSearchParams } from "react-router";
import { addDays, startOfWeek, type ViewMode } from "~/components/calendar/calendar-helpers";

function monthParam(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Sortable civil-day key, so window checks ignore the time of day. */
export const dayKey = (d: Date) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

/** The days the loader covers for a viewed `YYYY-MM`: that month plus one either side. */
export function loadedWindow(month: string): [number, number] {
  const [y, mo] = month.split("-").map(Number);
  return [dayKey(new Date(y, mo - 2, 1)), dayKey(new Date(y, mo + 1, 0))];
}

/**
 * The month `?month=` asks for, as `YYYY-MM`. A missing, malformed or
 * out-of-range value means the current month, wholesale; the year bound keeps
 * `new Date(year, ...)` away from its two-digit-year and overflow edges.
 */
export function viewedMonth(param: string | null, now: Date): string {
  const match = param?.match(/^(\d{4})-(\d{2})$/);
  const year = match ? Number(match[1]) : NaN;
  const month = match ? Number(match[2]) : NaN;
  if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12) return param!;
  return monthParam(now);
}

/**
 * The viewed date and view mode, and moving them. The loader covers the
 * requested month plus one either side: a move stays local while everything it
 * shows is inside that window, and otherwise asks the loader for the target's
 * month (keeping scope and member filters in the URL).
 *
 * Rapid clicks fire before React re-renders, and a navigation in flight holds
 * back the state update, so reading the date from the render closure made the
 * next click start from the old month and drop a step. The refs hold the latest
 * date and the month most recently asked of the loader.
 */
export function useCalendarPaging(loadedMonth: string) {
  const navigate = useNavigate();
  const navigating = useNavigation().state !== "idle";
  const [searchParams] = useSearchParams();
  // A shared `?month=` link opens on that month; with none, on today.
  const openingDate = () => {
    if (!searchParams.has("month")) return new Date();
    const [y, mo] = loadedMonth.split("-").map(Number);
    return new Date(y, mo - 1, 1);
  };
  const [currentDate, setCurrentDate] = useState(openingDate);
  const [viewMode, setViewMode] = useState<ViewMode>("month");
  const dateRef = useRef(currentDate);
  const requestedMonth = useRef(loadedMonth);
  // Settled on a month this hook did not ask for (browser Back, the sidebar
  // link): show that month. While a newer request is in flight, leave it alone.
  useEffect(() => {
    if (navigating || requestedMonth.current === loadedMonth) return;
    requestedMonth.current = loadedMonth;
    dateRef.current = openingDate();
    setCurrentDate(dateRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openingDate reads this render's URL
  }, [loadedMonth, navigating]);

  function goToDate(target: Date, mode: ViewMode = viewMode) {
    dateRef.current = target;
    setCurrentDate(target);
    const [winStart, winEnd] = loadedWindow(requestedMonth.current);
    const first = mode === "week" ? startOfWeek(target)
      : mode === "day" ? target
        : new Date(target.getFullYear(), target.getMonth(), 1);
    const last = mode === "week" ? addDays(first, 6)
      : mode === "day" ? target
        : new Date(target.getFullYear(), target.getMonth() + 1, 0);
    if (dayKey(first) >= winStart && dayKey(last) <= winEnd) return;
    requestedMonth.current = monthParam(target);
    const params = new URLSearchParams(searchParams);
    params.set("month", requestedMonth.current);
    navigate(`/calendar?${params.toString()}`);
  }

  const step = (dir: 1 | -1) => {
    const cur = dateRef.current;
    if (viewMode === "month") goToDate(new Date(cur.getFullYear(), cur.getMonth() + dir, 1));
    else goToDate(addDays(cur, dir * (viewMode === "week" ? 7 : 1)));
  };

  return {
    currentDate,
    viewMode,
    goToDate,
    prev: () => step(-1),
    next: () => step(1),
    changeView: (mode: ViewMode) => { setViewMode(mode); goToDate(dateRef.current, mode); },
    /** The month to carry in the URL when scope or members change. */
    requestedMonth,
  };
}
