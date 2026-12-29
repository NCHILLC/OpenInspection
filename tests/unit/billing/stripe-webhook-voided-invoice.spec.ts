/**
 * A client opens the pay form, the office voids the invoice, then the client
 * pays. Stripe has taken the money, so the webhook must record it (#233). It
 * used to refuse a void invoice with a 409, answer Stripe 500 until Stripe gave
 * up, and leave only a log line. Real webhook route, real invoice service and
 * ledger on an in-memory database; only the signature check is faked.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';

const verifyWebhook = vi.fn();
vi.mock('../../../server/services/stripe.service', () => ({
    StripeService: class { constructor(_k: string) { void _k; } verifyWebhook = verifyWebhook; },
}));

import stripeWebhookApi from '../../../server/api/stripe-webhook';
import { InvoiceService } from '../../../server/services/invoice.service';
import { logger } from '../../../server/lib/logger';
import * as schema from '../../../server/lib/db/schema';
import { createTestDb, setupSchema } from '../db';
import { toD1Binding } from '../helpers/d1-binding';
import { makeExecutionContext } from '../helpers/exec-ctx';

const EXEC_CTX = makeExecutionContext().ctx;
const TENANT = '00000000-0000-0000-0000-0000000002a3';
const INSP = 'insp-void-mid-payment';
const INVOICE = 'inv-void-mid-payment';

let db: BetterSQLite3Database<typeof schema>;
let invoiceSvc: InvoiceService;
const markPaymentReceived = vi.fn();
const qboRecordPayment = vi.fn();

function buildApp() {
    const app = new Hono();
    app.use('*', async (c, next) => {
        (c as { env: Record<string, unknown> }).env = {
            TENANT_CACHE: { get: vi.fn().mockResolvedValue(null), put: vi.fn() },
            STRIPE_SECRET_KEY: 'sk_test_1', STRIPE_WEBHOOK_SECRET: 'whsec_1', QBO_CLIENT_ID: 'qbo',
        };
        c.set('tenantId' as never, TENANT as never);
        c.set('services' as never, {
            invoice: invoiceSvc,
            inspection: { markPaymentReceived },
            qbo: { recordPayment: qboRecordPayment },
        } as never);
        Object.defineProperty(c, 'executionCtx', { value: EXEC_CTX, configurable: true });
        await next();
    });
    app.route('/', stripeWebhookApi);
    return app;
}

const settle = () => buildApp().request('/', { method: 'POST', headers: { 'stripe-signature': 't=1,v1=x' }, body: '{}' });

beforeEach(async () => {
    markPaymentReceived.mockReset();
    qboRecordPayment.mockReset();
    verifyWebhook.mockReset();
    verifyWebhook.mockResolvedValue({
        type: 'payment_intent.succeeded',
        data: { object: { id: 'pi_void_1', amount_received: 45000, metadata: { invoiceId: INVOICE, tenantId: TENANT, inspectionId: INSP } } },
    });
    const fix = createTestDb();
    db = fix.db;
    await setupSchema(fix.sqlite);
    invoiceSvc = new InvoiceService(toD1Binding(fix.sqlite));
    await db.insert(schema.tenants).values({
        id: TENANT, slug: 'voidpay', status: 'active', deploymentMode: 'shared', tier: 'free', createdAt: new Date(),
    });
    await db.insert(schema.inspections).values({
        id: INSP, tenantId: TENANT, propertyAddress: '7 Void Ln', date: '2026-07-17', createdAt: new Date(),
    });
    await db.insert(schema.invoices).values({
        id: INVOICE, tenantId: TENANT, inspectionId: INSP, amountCents: 45000,
        lineItems: [{ description: 'Inspection', amountCents: 45000 }],
        voidedAt: new Date('2026-07-16'), createdAt: new Date(),
    } as never);
});

describe('a card payment that settles on an invoice voided mid-payment', () => {
    it('is recorded once against the void invoice, logged for the office, and opens no gate and no QuickBooks push', async () => {
        const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);

        const res = await settle();
        expect(res.status).toBe(200);

        const rows = await db.select().from(schema.orderPayments)
            .where(eq(schema.orderPayments.tenantId, TENANT)).all();
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            invoiceId: INVOICE, inspectionId: INSP, kind: 'balance', amountCents: 45000,
            method: 'card', provider: 'stripe', providerRef: 'pi_void_1',
        });
        expect(error).toHaveBeenCalledTimes(1);
        expect(error.mock.calls[0]![0]).toMatch(/void invoice/);

        // The invoice stays void, so the money is not revenue and the report stays locked.
        const stored = await db.select().from(schema.invoices).where(eq(schema.invoices.id, INVOICE)).get();
        expect(stored!.voidedAt).not.toBeNull();
        expect(markPaymentReceived).not.toHaveBeenCalled();
        expect(qboRecordPayment).not.toHaveBeenCalled();

        // Stripe redelivers: nothing more is written and nothing is logged again.
        expect((await settle()).status).toBe(200);
        expect(await db.select().from(schema.orderPayments)
            .where(eq(schema.orderPayments.tenantId, TENANT)).all()).toHaveLength(1);
        expect(error).toHaveBeenCalledTimes(1);
        error.mockRestore();
    });
});
