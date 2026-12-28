import { and, eq } from 'drizzle-orm';
import { automationLogs } from '../../lib/db/schema';
import { logger } from '../../lib/logger';

/**
 * How many times flush() may pick a row up before it gives up on it.
 *
 * Every exit in the delivery paths writes a terminal status, so a row that is
 * claimed again was never finished: the isolate was killed while working on it
 * (CPU or wall-time limit), which no try/catch can see. Flush drains oldest
 * first, so that row is at the head of every batch and is killed again every
 * tick, and nothing behind it is ever reached. In production one report email
 * was claimed 3556 times over three days and held every message queued after it.
 *
 * Ten is above anything a healthy row reaches (a cooling-window deferral costs
 * one claim) and, at the four claims per tick production showed, gives up
 * inside four ticks of the five-minute cron.
 */
export const MAX_CLAIMS = 10;

export const CLAIM_CAP_REASON =
    `gave up after ${MAX_CLAIMS} pickups: the send never finished, so it was stopping every later message`;

/**
 * Fail the first row in `pending` that has hit the cap, and return the rest.
 *
 * Only one per tick, and the first in drain order: when a tick is killed,
 * every row before the killer has settled, so the oldest still-pending row is
 * the one that killed it. The rows queued behind it were claimed (and counted)
 * on the same ticks without ever being started, so their counts are just as
 * high; failing them too would throw away messages that never got a try.
 * Once the head is out of the way they deliver on this same tick, and a
 * second bad row becomes the head and goes on the next one.
 */
export async function failFirstOverCap<T extends { log: { id: string; tenantId: string; attempts: number | null } }>(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    pending: T[],
): Promise<T[]> {
    const idx = pending.findIndex(({ log }) => (log.attempts ?? 0) >= MAX_CLAIMS);
    if (idx === -1) return pending;
    const { log } = pending[idx]!;
    await db.update(automationLogs)
        .set({ status: 'failed', error: CLAIM_CAP_REASON })
        .where(and(eq(automationLogs.id, log.id), eq(automationLogs.tenantId, log.tenantId)));
    // NO recipient/PII: the id and the count only.
    logger.warn('AutomationService.flush: row failed at the claim cap', {
        logId: log.id, attempts: log.attempts,
    });
    return pending.filter((_, i) => i !== idx);
}
