// What flush() does with a queued visit email once the visit is cancelled or
// deleted (NCHILLC/OpenInspection#229).
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as schema from '../../../server/lib/db/schema';
import { createTestDb, setupSchema } from '../db';
import { asD1Db } from '../helpers/test-db';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';

vi.mock('drizzle-orm/d1', () => ({ drizzle: vi.fn() }));
import { drizzle as mockDrizzle } from 'drizzle-orm/d1';
import { AutomationService } from '../../../server/services/automation.service';
import { EventService } from '../../../server/services/event.service';
import { PeopleService } from '../../../server/services/people.service';
import { seedRoleProfiles } from '../../../server/services/seed/seed-role-profiles';
import type { EmailService } from '../../../server/services/email.service';

const T = '00000000-0000-0000-0000-000000000229';
let db: BetterSQLite3Database<typeof schema>;
let svc: AutomationService;
let events: EventService;
let sent: string[];

const emailFor = async () => ({
    sendEmail: async (_to: string[], subject: string) => { sent.push(subject); return { delivered: true }; },
} as unknown as EmailService);

const visit = () => events.createEvent(T, 'insp', {
    eventTypeId: 'type-radon', scheduledAt: new Date(Date.now() + 7 * 86_400_000), durationMin: 30,
});

async function flushDue() {
    await db.update(schema.automationLogs).set({ sendAt: new Date(0) });
    await svc.flush(emailFor, 'Acme', 'https://app.example.com');
    return db.select().from(schema.automationLogs);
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
    await db.update(schema.automations).set({ active: true })
        .where(eq(schema.automations.trigger, 'event.created' as never));
    await db.insert(schema.inspections).values({
        id: 'insp', tenantId: T, propertyAddress: '1 Main St', date: '2026-06-01',
        status: 'confirmed', reportStatus: 'in_progress', paymentStatus: 'unpaid',
        price: 50000, agreementRequired: false, paymentRequired: false, createdAt: new Date(),
    } as never);
    await db.insert(schema.contacts).values({
        id: 'contact', tenantId: T, type: 'client', name: 'Jane',
        email: 'client@example.com', createdAt: new Date(),
    } as never);
    await new PeopleService({ DB: {} as D1Database }).addPerson(T, 'insp', 'contact', `crp_${T}_client`);
    await db.insert(schema.eventTypes).values({
        id: 'type-radon', tenantId: T, name: 'Radon Pickup', slug: 'radon_pickup', createdAt: new Date(),
    } as never);
    events = new EventService({} as D1Database);
    sent = [];
});

describe('flush and the visit behind a queued email', () => {
    it('sends the reminder for a visit that is still scheduled', async () => {
        await visit();
        expect(await flushDue()).toMatchObject([{ status: 'sent' }]);
        expect(sent).toHaveLength(1);
    });

    it.each([
        ['cancelled', (id: string) => events.updateEventStatus(T, id, 'cancelled')],
        ['deleted', (id: string) => events.deleteEvent(T, id)],
    ])('skips the reminder for a visit that was %s', async (_label, undo) => {
        const { id } = await visit();
        await undo(id);
        expect(await flushDue()).toMatchObject([{ status: 'skipped', error: 'visit cancelled or deleted' }]);
        expect(sent).toEqual([]);
    });
});
