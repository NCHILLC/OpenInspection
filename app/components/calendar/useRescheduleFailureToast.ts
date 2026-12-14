import { useEffect, useRef } from "react";
import { pushToast } from "~/hooks/useToast";
import { m } from "~/paraglide/messages";

/**
 * A refused drag-to-reschedule leaves the grid as it was, which reads as a
 * missed drop: say it was not moved, with the server's reason. `fetcher.data`
 * outlives renders, so each result is reported once.
 */
export function useRescheduleFailureToast(
  fetcher: { state: string; data?: { ok?: boolean; date?: string; message?: string | null } },
  locale: string,
) {
  const handled = useRef<unknown>(null);
  useEffect(() => {
    const data = fetcher.data;
    if (!data || fetcher.state !== "idle" || handled.current === data) return;
    handled.current = data;
    if (data.ok !== false) return;
    pushToast({
      message: m.calendar_reschedule_failed({
        date: data.date
          ? new Date(`${data.date}T12:00:00`).toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" })
          : m.calendar_event_na(),
        reason: data.message ?? m.calendar_reschedule_failed_generic(),
      }),
      variant: "error",
      durationMs: 8000,
    });
  }, [fetcher.data, fetcher.state, locale]);
}
