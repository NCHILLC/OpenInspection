/**
 * How long a staff session lives. Use renews it: it lapses a day after the
 * last use, and never later than two weeks after the person really signed in.
 * The renewal itself is server/api/auth/session.ts.
 */

/** A session lapses this long after its last renewal. Also the cookie's life. */
export const SESSION_IDLE_SECONDS = 60 * 60 * 24;

/** No renewal reaches past this long after the real sign-in. */
export const SESSION_MAX_SECONDS = 60 * 60 * 24 * 14;

/** A token younger than this is not re-signed: renewal is cheap, not free. */
export const RENEW_AFTER_SECONDS = 60 * 5;

/**
 * The `exp` a session renewed at `now` gets, or null once the two-week cap is
 * reached. The cap is never exceeded: the last renewal before it gets exactly
 * the cap.
 */
export function renewedExpiry(signedInAt: number, now: number): number | null {
    const cap = signedInAt + SESSION_MAX_SECONDS;
    return cap > now ? Math.min(now + SESSION_IDLE_SECONDS, cap) : null;
}
