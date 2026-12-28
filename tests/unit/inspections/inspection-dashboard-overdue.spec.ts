/**
 * An open inspection whose date has passed must still appear somewhere.
 *
 * The bug: every date bucket `getDashboardBuckets` builds looks FORWARD of
 * startOfToday — `today` is the day itself, `thisWeek` and `later` are beyond
 * it — and needsAttention's appointment clause only ever tested `scheduled`.
 * So an inspection left `requested` or `confirmed` after its date matched no
 * bucket at all and vanished from /inspections, while `GET /api/inspections`
 * still counted it. The page said "No inspections yet" over open work.
 *
 * `scheduled` never had the problem: that clause's `d <= in48h` has no lower
 * bound, so a past-dated scheduled row was always caught. The asymmetry is
 * what made this hard to see — the status you would reach for while testing
 * is the one status that worked.
 *
 * The boundary is the DAY, not the hour: an inspection at 09:00 is still
 * `today` at 17:00, and becomes overdue at the next UTC midnight.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { InspectionAnalyticsService } from '../../../server/services/inspection/inspection-analytics.service';
import { civilDay } from '../../../server/lib/date';
import { createTestDb, setupSchema } from '../db';
import * as schema from '../../../server/lib/db/schema';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';

vi.mock('drizzle-orm/d1', () => ({ drizzle: vi.fn() }));

const TENANT = '00000000-0000-0000-0000-0000000000f2';
const facadeStub = {} as unknown as import('../../../server/services/inspection.service').InspectionService;

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

describe('dashboard buckets — an overdue inspection is never nowhere', () => {
    let testDb: BetterSQLite3Database<typeof schema>;
    let svc: InspectionAnalyticsService;

    beforeEach(async () => {
        const fix = createTestDb();
        testDb = fix.db;
        await setupSchema(fix.sqlite);
        const { drizzle } = await import('drizzle-orm/d1');
        (drizzle as unknown as ReturnType<typeof vi.fn>).mockReturnValue(testDb);
        svc = new InspectionAnalyticsService({} as D1Database, undefined, undefined, undefined, undefined, facadeStub);

        await testDb.insert(schema.tenants).values({
            id: TENANT, slug: 'overdueco',
            status: 'active', deploymentMode: 'shared', tier: 'free', createdAt: new Date(),
        });
    });

    /** `createdAt` is recent on purpose: the agreement-staleness clause in
     *  needsAttention fires on rows older than 72h and would mask the bucket
     *  under test, letting a broken filter still look green. */
    async function seed(id: string, status: string, dateIso: string) {
        await testDb.insert(schema.inspections).values({
            id, tenantId: TENANT, propertyAddress: id,
            date: dateIso, status, paymentStatus: 'unpaid',
            price: 0, agreementRequired: false, paymentRequired: false, createdAt: new Date(),
        } as never);
    }

    const bucketsOf = (r: Awaited<ReturnType<InspectionAnalyticsService['getDashboardBuckets']>>, id: string) =>
        (['needsAttention', 'today', 'thisWeek', 'later', 'recentReports', 'cancelled'] as const)
            .filter(k => r[k].some(x => x.id === id));

    for (const status of ['requested', 'confirmed', 'scheduled'] as const) {
        it(`surfaces a ${status} inspection two days past its date`, async () => {
            await seed(`i-${status}`, status, iso(Date.now() - 2 * DAY));
            expect(bucketsOf(await svc.getDashboardBuckets(TENANT), `i-${status}`))
                .toContain('needsAttention');
        });
    }

    it('leaves an inspection in today for the whole of its own day, not overdue yet', async () => {
        // 00:30 UTC today — past as an instant, but still this day.
        const startOfToday = new Date(); startOfToday.setUTCHours(0, 30, 0, 0);
        await seed('i-earlier-today', 'requested', startOfToday.toISOString());
        expect(bucketsOf(await svc.getDashboardBuckets(TENANT), 'i-earlier-today'))
            .toContain('today');
    });

    it('does not drag a cancelled inspection back onto the board', async () => {
        await seed('i-cancelled', 'cancelled', iso(Date.now() - 2 * DAY));
        expect(bucketsOf(await svc.getDashboardBuckets(TENANT), 'i-cancelled'))
            .not.toContain('needsAttention');
    });

    it('does not double-report a completed inspection whose report is published', async () => {
        await testDb.insert(schema.inspections).values({
            id: 'i-done', tenantId: TENANT, propertyAddress: 'i-done',
            date: iso(Date.now() - 2 * DAY), status: 'completed', reportStatus: 'published',
            paymentStatus: 'unpaid', price: 0,
            agreementRequired: false, paymentRequired: false, createdAt: new Date(),
        } as never);
        const buckets = bucketsOf(await svc.getDashboardBuckets(TENANT), 'i-done');
        expect(buckets).toContain('recentReports');
        expect(buckets).not.toContain('needsAttention');
    });

    it('lists a completed inspection from yesterday whose report is unpublished, created under 72h ago (#186)', async () => {
        await seed('i-writing', 'completed', iso(Date.now() - DAY));
        expect(bucketsOf(await svc.getDashboardBuckets(TENANT), 'i-writing')).toContain('needsAttention');
    });

    it('"today" is the company\'s civil day, not the server\'s UTC date (#186)', () => {
        const evening = Date.parse('2026-12-29T01:30:00Z'); // 8:30 PM on the 28th in Charlotte
        expect(civilDay('America/New_York', evening)).toBe('2026-12-28');
        expect(civilDay(null, evening)).toBe('2026-12-29');
        expect(civilDay('Not/AZone', evening)).toBe('2026-12-29');
    });

    // Owner's decision, 2026-09-14: agreements are signed and invoices paid in
    // ISN, so this app's own records of either are empty for every job. An
    // alert that reads them could never clear, so neither one raises it.
    it('does not flag a week-old inspection for an unsigned agreement or an overdue invoice', async () => {
        await testDb.insert(schema.inspections).values({
            id: 'i-paperwork', tenantId: TENANT, propertyAddress: 'i-paperwork',
            date: iso(Date.now() + 5 * DAY), status: 'confirmed',
            paymentStatus: 'unpaid', price: 0,
            agreementRequired: false, paymentRequired: false, createdAt: new Date(Date.now() - 7 * DAY),
        } as never);
        await testDb.insert(schema.invoices).values({
            id: 'inv-overdue', tenantId: TENANT, inspectionId: 'i-paperwork',
            amountCents: 40000, dueDate: iso(Date.now() - 7 * DAY), createdAt: new Date(),
        } as never);
        expect(bucketsOf(await svc.getDashboardBuckets(TENANT), 'i-paperwork'))
            .not.toContain('needsAttention');
    });
});
