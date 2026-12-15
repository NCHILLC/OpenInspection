import { useEffect } from "react";

/** How often an open, visible page renews; the server ignores calls closer than five minutes. */
const RENEW_EVERY_MS = 10 * 60 * 1000;

/**
 * Keeps the staff session alive while a signed-in page is open and in front.
 *
 * The editor can sit for hours on its collab WebSocket and offline queue with
 * no page request, so use alone would not renew it. A hidden page (phone
 * screen off, another tab in front) does not renew: that is not use, and the
 * session lapses a day after the last real use. Failures are ignored: offline
 * is ordinary in the field, and the next focus or reconnect tries again.
 */
export function useSessionRenewal(): void {
  useEffect(() => {
    let last = 0;
    const renew = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (Date.now() - last < 60 * 1000) return;
      last = Date.now();
      void fetch("/resources/session-renew", { method: "POST", credentials: "include" }).catch(() => {});
    };
    renew();
    const timer = window.setInterval(renew, RENEW_EVERY_MS);
    document.addEventListener("visibilitychange", renew);
    window.addEventListener("focus", renew);
    window.addEventListener("online", renew);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", renew);
      window.removeEventListener("focus", renew);
      window.removeEventListener("online", renew);
    };
  }, []);
}
