/**
 * The cancellation quote prices off what is still LIVE on the order (#230):
 * a voided invoice is not the price and holds no payments, and a service line
 * removed from the inspection is not money. The refund writer takes the
 * invoice off the quote, so the charge side is covered by the same rows.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { quoteCancellation, applyCancellationRefund } from '../../../server/services/inspection/cancellation.service';
import { recordPayment, getNetReceivedCents } from '../../../server/services/payment-ledger.service';
import type { CancellationPolicy } from '../../../server/lib/billing/cancellation-policy';
import * as schema from '../../../server/lib/db/schema';
import { createTestDb, setupSchema } from '../db';

const TENANT = '00000000-0000-0000-0000-000000000001';
const INSP = 'i-1';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = any;

const NOW = new Date(Date.UTC(2026, 7, 6, 12, 0, 0));
const IN_12H = new Date(NOW.getTime() + 12 * 3_600_000);

const POLICY: CancellationPolicy = {
    noticeHours: 24,
    lateFee: { type: 'percent', percent: 50 },
    noShowFee: { type: 'percent', percent: 100 },
    remedy: 'refund',
};

describe('cancellation quote — prices only live invoices and active services', () => {
    let testDb: BetterSQLite3Database<typeof schema>;

    beforeEach(async () => {
        const fix = createTestDb();
        testDb = fix.db;
        await setupSchema(fix.sqlite);
        await testDb.insert(schema.tenants).values({
            id: TENANT, slug: 'acme', status: 'active',
            deploymentMode: 'shared', tier: 'free', createdAt: new Date(),
        });
        await testDb.insert(schema.tenantConfigs).values({
            tenantId: TENANT, updatedAt: new Date(), cancellationPolicy: POLICY,
        } as never);
        await testDb.insert(schema.inspections).values({
            id: INSP, tenantId: TENANT, propertyAddress: '1 St', date: '2026-08-07',
            status: 'confirmed', paymentStatus: 'unpaid', price: 99900,
            scheduledStartMs: IN_12H,
            agreementRequired: false, paymentRequired: true, createdAt: new Date(),
        } as never);
    });

    it('leaves a removed service out of the price', async () => {
        await testDb.insert(schema.services).values({
            id: 'svc-1', tenantId: TENANT, name: 'Home', price: 40000, createdAt: new Date(),
        } as never);
        await testDb.insert(schema.inspectionServices).values([
            { id: 'line-1', tenantId: TENANT, inspectionId: INSP, serviceId: 'svc-1',
                nameSnapshot: 'Home', priceSnapshot: 40000, active: true },
            { id: 'line-2', tenantId: TENANT, inspectionId: INSP, serviceId: 'svc-1',
                nameSnapshot: 'Radon', priceSnapshot: 20000, active: false },
        ] as never);

        const quote = await quoteCancellation(testDb as AnyDb, TENANT, INSP, 'client_cancelled', NOW);

        expect(quote.priceCents).toBe(40000);
        expect(quote.invoiceId).toBeNull();
    });

    it('ignores a newer voided invoice: prices and refunds off the paid live one', async () => {
        await testDb.insert(schema.invoices).values([
            { id: 'inv-live', tenantId: TENANT, inspectionId: INSP, amountCents: 40000,
                lineItems: [], createdAt: new Date(NOW.getTime() - 2 * 86_400_000) },
            { id: 'inv-void', tenantId: TENANT, inspectionId: INSP, amountCents: 90000,
                lineItems: [], createdAt: new Date(NOW.getTime() - 86_400_000),
                voidedAt: new Date(NOW.getTime() - 3_600_000) },
        ] as never);
        await recordPayment(testDb as AnyDb, TENANT, {
            invoiceId: 'inv-live', inspectionId: INSP, kind: 'balance', amountCents: 40000,
            method: 'check', provider: null, providerRef: null,
        });

        const quote = await quoteCancellation(testDb as AnyDb, TENANT, INSP, 'client_cancelled', NOW);

        expect(quote).toMatchObject({ invoiceId: 'inv-live', priceCents: 40000, paidCents: 40000 });
        expect(quote.outcome).toMatchObject({ feeCents: 20000, refundCents: 20000 });

        const applied = await applyCancellationRefund(testDb as AnyDb, TENANT, quote, null);
        expect(applied?.invoiceId).toBe('inv-live');
        expect(await getNetReceivedCents(testDb as AnyDb, TENANT, 'inv-live')).toBe(20000);
    });
});
