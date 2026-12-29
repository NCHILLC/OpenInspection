/**
 * Issue #227: online booking offered times inside an inspection already booked.
 *
 * The reproduction from the issue, through the real `getTenantSlots()` query: one
 * inspector open 08:00-17:00 on a 30-minute grid and an inspection at 09:00 that
 * records `durationMin: 180`. Only 09:00 used to be removed; 09:30 to 11:30 stayed
 * on offer. The query has to read the duration for the slot map to see it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDb, setupSchema } from '../db';
import { BookingService } from '../../../server/services/booking.service';
import { tenants, users, availability, inspections, inspectionInspectors } from '../../../server/lib/db/schema';
import * as schema from '../../../server/lib/db/schema';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';

vi.mock('drizzle-orm/d1', () => ({ drizzle: vi.fn() }));
import { drizzle as mockDrizzle } from 'drizzle-orm/d1';

/** 2027-03-08 is a Monday (dayOfWeek = 1). */
const MONDAY = '2027-03-08';

describe('getTenantSlots and an inspection that records its length (#227)', () => {
    let svc: BookingService;
    let db: BetterSQLite3Database<typeof schema>;
    let sqlite: ReturnType<typeof createTestDb>['sqlite'];

    beforeEach(async () => {
        const setup = createTestDb();
        db = setup.db;
        sqlite = setup.sqlite;
        await setupSchema(sqlite);
        (mockDrizzle as ReturnType<typeof vi.fn>).mockReturnValue(db);
        svc = new BookingService({} as D1Database);

        await db.insert(tenants).values({ id: 't1', slug: 'acme', createdAt: new Date() });
        await db.insert(users).values({
            id: 'u1', tenantId: 't1', email: 'u1@x.com', passwordHash: 'h',
            role: 'inspector', name: 'u1', createdAt: new Date(),
        });
        await db.insert(availability).values({
            id: 'a1', tenantId: 't1', inspectorId: 'u1', dayOfWeek: 1,
            startTime: '08:00', endTime: '17:00', createdAt: new Date(),
        });
    });

    afterEach(() => sqlite.close());

    async function bookExisting(durationMin: number | null) {
        await db.insert(inspections).values({
            id: 'i1', tenantId: 't1', inspectorId: 'u1', propertyAddress: '1 St',
            date: `${MONDAY}T09:00:00Z`, status: 'confirmed', paymentStatus: 'unpaid',
            price: 0, createdAt: new Date(), durationMin,
        } as never);
        await db.insert(inspectionInspectors).values({
            inspectionId: 'i1', userId: 'u1', tenantId: 't1', role: 'lead', createdAt: new Date(),
        });
    }

    const availableTimes = async () =>
        (await svc.getTenantSlots('t1', MONDAY, [])).slots.filter((s) => s.available).map((s) => s.time);

    it('a 3-hour inspection at 09:00 takes every slot up to 12:00, not just 09:00', async () => {
        await bookExisting(180);
        const times = await availableTimes();
        for (const t of ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30']) {
            expect(times, `${t} overlaps the 09:00-12:00 inspection`).not.toContain(t);
        }
        expect(times).toEqual(expect.arrayContaining(['08:00', '08:30', '12:00', '16:30']));
    });

    it('an inspection with no recorded length still blocks only its start (control)', async () => {
        await bookExisting(null);
        const times = await availableTimes();
        expect(times).not.toContain('09:00');
        expect(times).toEqual(expect.arrayContaining(['09:30', '10:00', '11:30']));
    });
});
