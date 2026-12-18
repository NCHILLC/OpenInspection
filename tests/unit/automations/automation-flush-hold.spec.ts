// What flush() refuses to send at send time: rows queued by a rule that has
// since been switched off, and client/agent rows for an ISN order
// (NCHILLC/OpenInspection#184).
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as schema from '../../../server/lib/db/schema';
import { createTestDb, setupSchema } from '../db';
import { asD1Db } from '../helpers/test-db';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';

vi.mock('drizzle-orm/d1', () => ({ drizzle: vi.fn() }));
import { drizzle as mockDrizzle } from 'drizzle-orm/d1';
import { AutomationService } from '../../../server/services/automation.service';
import { PeopleService } from '../../../server/services/people.service';
import { seedRoleProfiles } from '../../../server/services/seed/seed-role-profiles';
import type { EmailService } from '../../../server/services/email.service';

const T = '00000000-0000-0000-0000-0000000000c4';
let db: BetterSQLite3Database<typeof schema>;
let svc: AutomationService;
let sent: string[];

const emailFor = async () => ({
    sendEmail: async (to: string[]) => { sent.push(...to); return { delivered: true }; },
} as unknown as EmailService);

async function inspection(id: string, referenceNumber: string | null) {
    await db.insert(schema.inspections).values({
        id, tenantId: T, propertyAddress: '1 Main St', date: '2026-06-01',
        status: 'completed', reportStatus: 'published', paymentStatus: 'unpaid',
        price: 50000, agreementRequired: false, paymentRequired: false,
        referenceNumber, createdAt: new Date(),
    } as never);
    await db.insert(schema.contacts).values({
        id: `contact-${id}`, tenantId: T, type: 'client', name: 'Jane',
        email: `client-${id}@example.com`, createdAt: new Date(),
    } as never);
    await new PeopleService({ DB: {} as D1Database }).addPerson(T, id, `contact-${id}`, `crp_${T}_client`);
}

async function rule(name: string) {
    const r = (await db.select().from(schema.automations).where(eq(schema.automations.tenantId, T)))
        .find(a => a.name === name);
    expect(r).toBeDefined();
    return r!;
}

async function queue(logId: string, automationId: string, inspectionId: string, recipient: string) {
    await db.insert(schema.automationLogs).values({
        id: logId, tenantId: T, automationId, inspectionId, recipient,
        channel: 'email', sendAt: new Date(0), status: 'pending',
    } as never);
}

async function logRow(id: string) {
    return (await db.select().from(schema.automationLogs).where(eq(schema.automationLogs.id, id)))[0]!;
}

beforeEach(async () => {
    const fx = createTestDb();
    db = fx.db;
    await setupSchema(fx.sqlite);
    (mockDrizzle as unknown as ReturnType<typeof vi.fn>).mockReturnValue(db);
    await db.insert(schema.tenants).values({
        id: T, slug: 'acme', status: 'active',
        deploymentMode: 'shared', tier: 'free', createdAt: new Date(),
    } as never);
    await seedRoleProfiles(asD1Db(db), T, new Date(1));
    svc = new AutomationService({} as D1Database);
    await svc.ensureSeeds(T);
    sent = [];
});

describe('flush holds rows its rule no longer allows', () => {
    it('skips a row queued before its rule was switched off', async () => {
        await inspection('insp-off', null);
        const ready = await rule('Report Ready');
        await queue('log-off', ready.id, 'insp-off', 'client-insp-off@example.com');
        await db.update(schema.automations).set({ active: false }).where(eq(schema.automations.id, ready.id));

        await svc.flush(emailFor, 'Acme', 'https://app.example.com');

        expect(sent).toEqual([]);
        expect(await logRow('log-off')).toMatchObject({ status: 'skipped', error: 'rule switched off' });
    });

    it('skips a client email on an ISN order, and still sends it on an OI-only inspection', async () => {
        await inspection('insp-isn', '177');
        await inspection('insp-oi', null);
        const ready = await rule('Report Ready');
        await queue('log-isn', ready.id, 'insp-isn', 'client-insp-isn@example.com');
        await queue('log-oi', ready.id, 'insp-oi', 'client-insp-oi@example.com');

        await svc.flush(emailFor, 'Acme', 'https://app.example.com');

        expect(await logRow('log-isn')).toMatchObject({ status: 'skipped', error: 'ISN order: ISN emails clients and agents' });
        expect(await logRow('log-oi')).toMatchObject({ status: 'sent' });
        expect(sent).toEqual(['client-insp-oi@example.com']);
    });

    it('still sends an inspector email on an ISN order', async () => {
        await inspection('insp-isn2', '178');
        const toInspector = await rule('Notify inspector when client signs agreement');
        expect(toInspector.recipientKind).toBe('inspector');
        await queue('log-insp', toInspector.id, 'insp-isn2', 'inspector@example.com');

        await svc.flush(emailFor, 'Acme', 'https://app.example.com');

        expect(await logRow('log-insp')).toMatchObject({ status: 'sent' });
        expect(sent).toEqual(['inspector@example.com']);
    });
});
