import { and, eq, gte, lte } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import { availabilityOverrides } from '../db/schema';
import { epochMsToRfc3339 } from '../tz';
import type { BusyBlock, CalendarProviderId } from './provider';

/**
 * The providers `availability_overrides.source` admits. Narrower than
 * `CalendarProviderId` on purpose: only a provider that can actually sync busy
 * time may stamp provenance on an override row.
 */
export type BusyOverrideSource = 'google' | 'apple';

export function isBusyOverrideSource(id: CalendarProviderId): id is BusyOverrideSource {
    return id === 'google' || id === 'apple';
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The part of a block that falls on each civil date, limited to minDate..maxDate
 * so every row written is one a later sync of this range can delete.
 *
 * A date-only block (an all-day event) is already in civil dates, its end
 * exclusive. An instant range is read in the tenant timezone.
 */
function daySpans(block: BusyBlock, tenantTz: string, minDate: string, maxDate: string) {
    const allDay = block.start.length === 10;
    const startMs = Date.parse(block.start);
    const endMs = Date.parse(block.end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return [];

    const startLocal = allDay ? `${block.start}T00:00` : epochMsToRfc3339(startMs, tenantTz);
    const endLocal = allDay ? `${block.end}T00:00` : epochMsToRfc3339(endMs, tenantTz);
    const first = startLocal.slice(0, 10);
    // One millisecond back: an end at midnight does not cover the day it names.
    const lastMs = Math.max(startMs, endMs - 1);
    const last = allDay
        ? new Date(lastMs).toISOString().slice(0, 10)
        : epochMsToRfc3339(lastMs, tenantTz).slice(0, 10);

    const spans: { date: string; startTime: string; endTime: string; multiDay: boolean }[] = [];
    for (let date = first > minDate ? first : minDate;
        date <= last && date <= maxDate;
        date = new Date(Date.parse(date) + DAY_MS).toISOString().slice(0, 10)) {
        spans.push({
            date,
            startTime: date === first ? startLocal.slice(11, 16) : '00:00',
            endTime: date === endLocal.slice(0, 10) ? endLocal.slice(11, 16) : '23:59',
            multiDay: first !== last,
        });
    }
    return spans;
}

/**
 * A-polish 10.3 — persist a provider's busy blocks as timed availability_overrides.
 *
 * Each block is converted to one row per tenant civil date it covers, with
 * wall-clock start/end in the tenant timezone (see daySpans), so downstream slot
 * computation reasons in local time. Stale rows FROM THE SAME SOURCE in the synced
 * civil-date range are deleted first, then blocks are upserted keyed on
 * (inspector_id, source, external_id) — so a re-sync updates in place rather
 * than duplicating. Transparent (free) blocks are stored for provenance but the
 * slot map skips them (see buildTenantSlotMap).
 *
 * Manual overrides (source IS NULL) are never touched, and neither is any
 * OTHER provider's picture: the delete is scoped to `source`, so one provider's
 * sync can never clear another's rows.
 */
export async function syncProviderBusyOverrides(
    db: DrizzleD1Database,
    params: {
        tenantId: string;
        inspectorId: string;
        tenantTz: string;
        rangeFromMs: number;
        rangeToMs: number;
        /** Which provider's picture this run owns. */
        source: BusyOverrideSource;
    },
    blocks: BusyBlock[],
): Promise<{ upserted: number }> {
    const { tenantId, inspectorId, tenantTz, rangeFromMs, rangeToMs, source } = params;
    const minDate = epochMsToRfc3339(rangeFromMs, tenantTz).slice(0, 10);
    const maxDate = epochMsToRfc3339(rangeToMs, tenantTz).slice(0, 10);

    // Clear this source's previous picture for this range so events that
    // vanished from the calendar stop blocking.
    await db.delete(availabilityOverrides).where(and(
        eq(availabilityOverrides.tenantId, tenantId),
        eq(availabilityOverrides.inspectorId, inspectorId),
        eq(availabilityOverrides.source, source),
        gte(availabilityOverrides.date, minDate),
        lte(availabilityOverrides.date, maxDate),
    ));

    let upserted = 0;
    for (const block of blocks) {
        const spans = daySpans(block, tenantTz, minDate, maxDate);
        // freeBusy blocks carry no event id; synthesize a stable key from the range.
        const externalId = block.externalId ?? `fb:${block.start}:${block.end}`;
        const transparency = block.transparency ?? 'opaque';

        for (const { date, startTime, endTime, multiDay } of spans) {
            await db.insert(availabilityOverrides).values({
                id: crypto.randomUUID(),
                tenantId,
                inspectorId,
                date,
                isAvailable: false,
                startTime,
                endTime,
                source,
                // The unique key is per event id, so each day of a longer event needs its own.
                externalId: multiDay ? `${externalId}:${date}` : externalId,
                transparency,
                createdAt: new Date(),
            }).onConflictDoUpdate({
                target: [
                    availabilityOverrides.inspectorId,
                    availabilityOverrides.source,
                    availabilityOverrides.externalId,
                ],
                set: { date, startTime, endTime, transparency },
            });
            upserted++;
        }
    }
    return { upserted };
}
