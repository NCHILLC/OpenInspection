/**
 * The claim cap: a row flush keeps picking up and never finishes is failed with
 * a reason, so the rows queued behind it are delivered.
 *
 * Production shape (2026-12): one report email was claimed 3556 times over
 * three days. Each tick the isolate was killed inside its send, which no
 * try/catch sees; flush drains oldest first, so the same row headed every batch
 * and every message queued after it waited until a rule change skipped it.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as schema from '../../../server/lib/db/schema';
import { createTestDb, setupSchema } from '../db';
import { asD1Db } from '../helpers/test-db';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq, inArray } from 'drizzle-orm';

vi.mock('drizzle-orm/d1', () => ({ drizzle: vi.fn() }));
import { drizzle as mockDrizzle } from 'drizzle-orm/d1';
import { AutomationService } from '../../../server/services/automation.service';
import { seedRoleProfiles } from '../../../server/services/seed/seed-role-profiles';
import { MAX_CLAIMS, CLAIM_CAP_REASON } from '../../../server/services/automation/claim-cap';
import type { EmailService } from '../../../server/services/email.service';

const TENANT = '00000000-0000-0000-0000-0000000ca9a1';

let db: BetterSQLite3Database<typeof schema>;
let svc: AutomationService;

beforeEach(async () => {
    const fx = createTestDb();
    db = fx.db;
    await setupSchema(fx.sqlite);
    (mockDrizzle as unknown as ReturnType<typeof vi.fn>).mockReturnValue(db);
    await db.insert(schema.tenants).values({
        id: TENANT, slug: 'acme-ca9a1', status: 'active',
        deploymentMode: 'shared', tier: 'free', createdAt: new Date(),
    } as never);
    await seedRoleProfiles(asD1Db(db), TENANT, new Date(1));
    svc = new AutomationService({} as D1Database);
    vi.spyOn(svc, 'ensureSeeds').mockResolvedValue();
    await db.insert(schema.inspections).values({
        id: 'insp-1', tenantId: TENANT, propertyAddress: '1 Main St',
        date: '2026-07-01', status: 'completed', reportStatus: 'published',
        paymentStatus: 'unpaid', price: 0, agreementRequired: false, paymentRequired: false,
        createdAt: new Date(),
    } as never);
});

async function seedLog(id: string, sendAt: Date, attempts = 0) {
    await db.insert(schema.automationLogs).values({
        id, tenantId: TENANT, automationId: null, inspectionId: 'insp-1',
        recipient: `${id}@example.com`, channel: 'in_app', sendAt, status: 'pending', attempts,
    } as never);
}

const row = (id: string) => db.select().from(schema.automationLogs)
    .where(eq(schema.automationLogs.id, id)).get();

/** in_app rows settle inside flush() with no transport at all. */
const emailFor = async () => ({ sendEmail: vi.fn() } as unknown as EmailService);
const tick = () => svc.flush(emailFor, 'Acme', 'https://acme.example.com');

describe('flush() — claim cap', () => {
    it('fails the stuck head row with a reason and delivers the rows queued behind it', async () => {
        const base = Date.now() - 60 * 60 * 1000;
        await seedLog('log-stuck', new Date(base));
        await seedLog('log-behind-1', new Date(base + 1000));
        await seedLog('log-behind-2', new Date(base + 2000));
        const ids = ['log-stuck', 'log-behind-1', 'log-behind-2'];

        // Each tick is killed inside the head row's send: nothing in the batch
        // reaches an outcome write. Putting every row back to pending stands in
        // for that, since a killed isolate leaves exactly this state.
        for (let i = 0; i < MAX_CLAIMS; i++) {
            await tick();
            await db.update(schema.automationLogs)
                .set({ status: 'pending', deliveredAt: null })
                .where(inArray(schema.automationLogs.id, ids));
        }
        expect((await row('log-stuck'))?.attempts).toBe(MAX_CLAIMS);
        expect((await row('log-behind-1'))?.attempts).toBe(MAX_CLAIMS);

        await tick();

        const stuck = await row('log-stuck');
        expect(stuck?.status).toBe('failed');
        expect(stuck?.error).toBe(CLAIM_CAP_REASON);
        // Claimed the same number of times, but never started: these must go out.
        expect((await row('log-behind-1'))?.status).toBe('sent');
        expect((await row('log-behind-2'))?.status).toBe('sent');
    });

    it('leaves a row one claim under the cap to be tried again', async () => {
        await seedLog('log-under', new Date(Date.now() - 1000), MAX_CLAIMS - 1);

        await tick();

        const under = await row('log-under');
        expect(under?.status).toBe('sent');
        expect(under?.attempts).toBe(MAX_CLAIMS);
    });

    it('fails only one capped row per tick, the first in drain order', async () => {
        const base = Date.now() - 60 * 60 * 1000;
        await seedLog('log-first', new Date(base), MAX_CLAIMS);
        await seedLog('log-second', new Date(base + 1000), MAX_CLAIMS);

        await tick();

        expect((await row('log-first'))?.status).toBe('failed');
        expect((await row('log-second'))?.status).toBe('sent');
    });
});
