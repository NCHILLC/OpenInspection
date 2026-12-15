/**
 * The editor's browser-direct requests (queued photos, crops, markup)
 * do not go through a route loader, so nothing redirects when they are refused.
 * They report the refusal here; `usePresence` confirms it and reads "expired".
 */
export const UNAUTHORIZED_EVENT = "oi:unauthorized";

export function noteUnauthorized(res: Response): void {
    if (res.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
}
