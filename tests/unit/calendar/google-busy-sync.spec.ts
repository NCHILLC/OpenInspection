/**
 * A-polish 10.3 — Google busy sync writes timed availability_overrides.
 *
 * The extracted syncProviderBusyOverrides helper: converts provider busy blocks to
 * tenant-tz civil date + wall-clock start/end, deletes stale google rows in the
 * synced range first, then upserts keyed on (inspector, source, external_id).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestDb, setupSchema } from '../db';
import { tenants, users, availabilityOverrides } from '../../../server/lib/db/schema';
import { syncProviderBusyOverrides } from '../../../server/lib/calendar/sync-busy';
import { and, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../../server/lib/db/schema';

const T = 't1';
const INSP = 'insp-1';
const TZ = 'UTC';
// Sync window: 2026-07-20 .. 2026-07-27 (epoch ms).
const FROM = Date.UTC(2026, 6, 20, 0, 0, 0);
const TO = Date.UTC(2026, 6, 27, 0, 0, 0);

const OPAQUE = { start: '2026-07-20T09:00:00Z', end: '2026-07-20T10:30:00Z', externalId: 'evt-opaque', transparency: 'opaque' as const };
const TRANSPARENT = { start: '2026-07-21T14:00:00Z', end: '2026-07-21T15:00:00Z', externalId: 'evt-free', transparency: 'transparent' as const };

describe('syncProviderBusyOverrides', () => {
    let db: BetterSQLite3Database<typeof schema>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let sqlite: any;

    beforeEach(async () => {
        const fix = createTestDb();
        db = fix.db as BetterSQLite3Database<typeof schema>;
        sqlite = fix.sqlite;
        await setupSchema(sqlite);
        await db.insert(tenants).values({
            id: T, slug: 'co', tier: 'free', status: 'active',
            maxUsers: 5, deploymentMode: 'shared', createdAt: new Date(),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);
        await db.insert(users).values({
            id: INSP, tenantId: T, email: 'i@x.com', passwordHash: 'h',
            role: 'inspector', name: 'I', createdAt: new Date(),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);
    });
    afterEach(() => sqlite.close());

    // The source is now a parameter rather than a literal inside the helper.
    const params = { tenantId: T, inspectorId: INSP, tenantTz: TZ, rangeFromMs: FROM, rangeToMs: TO, source: 'google' as const };
    const googleRows = () => db.select().from(availabilityOverrides)
        .where(and(eq(availabilityOverrides.tenantId, T), eq(availabilityOverrides.source, 'google')))
        .orderBy(availabilityOverrides.date).all();

    it('stores each block as a timed google override with its transparency', async () => {
        const res = await syncProviderBusyOverrides(db as never, params, [OPAQUE, TRANSPARENT]);
        expect(res.upserted).toBe(2);
        const rows = await googleRows();
        expect(rows).toHaveLength(2);
        const opaque = rows.find(r => r.externalId === 'evt-opaque')!;
        expect(opaque.date).toBe('2026-07-20');
        expect(opaque.startTime).toBe('09:00');
        expect(opaque.endTime).toBe('10:30');
        expect(opaque.isAvailable).toBe(false);
        expect(opaque.transparency).toBe('opaque');
        const free = rows.find(r => r.externalId === 'evt-free')!;
        expect(free.transparency).toBe('transparent');
        expect(free.startTime).toBe('14:00');
    });

    it('re-syncing the same events updates in place (no duplicates)', async () => {
        await syncProviderBusyOverrides(db as never, params, [OPAQUE, TRANSPARENT]);
        // Same external ids, opaque moved to a new time.
        await syncProviderBusyOverrides(db as never, params, [
            { ...OPAQUE, start: '2026-07-20T11:00:00Z', end: '2026-07-20T12:00:00Z' },
            TRANSPARENT,
        ]);
        const rows = await googleRows();
        expect(rows).toHaveLength(2);
        expect(rows.find(r => r.externalId === 'evt-opaque')!.startTime).toBe('11:00');
    });

    it('deletes stale google rows in range that are absent from the new result', async () => {
        // Seed a google row that the next sync will not return.
        await db.insert(availabilityOverrides).values({
            id: 'stale-1', tenantId: T, inspectorId: INSP, date: '2026-07-22',
            isAvailable: false, startTime: '08:00', endTime: '09:00',
            source: 'google', externalId: 'evt-gone', transparency: 'opaque',
            createdAt: new Date(),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);
        await syncProviderBusyOverrides(db as never, params, [OPAQUE]);
        const rows = await googleRows();
        expect(rows.map(r => r.externalId)).toEqual(['evt-opaque']);
    });

    it('blocks every civil day of all-day and multi-day events west of UTC', async () => {
        const ny = { ...params, tenantTz: 'America/New_York' };
        await syncProviderBusyOverrides(db as never, ny, [
            // All-day Tue + Wed: provider end dates are exclusive.
            { start: '2026-07-21', end: '2026-07-23', externalId: 'vacation' },
            // Thu 09:00 to Sat 17:00 local.
            { start: '2026-07-23T09:00:00-04:00', end: '2026-07-25T17:00:00-04:00', externalId: 'trip' },
            // Began before the synced range, ends at local midnight.
            { start: '2026-07-17', end: '2026-07-20', externalId: 'earlier' },
            { start: '2026-07-26T20:00:00-04:00', end: '2026-07-27T00:00:00-04:00', externalId: 'evening' },
        ]);
        const rows = await googleRows();
        expect(rows.map(r => [r.date, r.startTime, r.endTime])).toEqual([
            // 'earlier': the range opens on the 19th local; the 17th and 18th are outside it.
            ['2026-07-19', '00:00', '23:59'],
            ['2026-07-21', '00:00', '23:59'],
            ['2026-07-22', '00:00', '23:59'],
            ['2026-07-23', '09:00', '23:59'],
            ['2026-07-24', '00:00', '23:59'],
            ['2026-07-25', '00:00', '17:00'],
            ['2026-07-26', '20:00', '23:59'],
        ]);
    });

    it('leaves manual overrides untouched', async () => {
        await db.insert(availabilityOverrides).values({
            id: 'manual-1', tenantId: T, inspectorId: INSP, date: '2026-07-23',
            isAvailable: false, startTime: null, endTime: null,
            source: null, externalId: null, transparency: null,
            createdAt: new Date(),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);
        await syncProviderBusyOverrides(db as never, params, [OPAQUE]);
        const manual = await db.select().from(availabilityOverrides)
            .where(and(eq(availabilityOverrides.tenantId, T), eq(availabilityOverrides.id, 'manual-1'))).get();
        expect(manual).toBeTruthy();
    });
});
