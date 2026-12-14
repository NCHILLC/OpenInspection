/**
 * Agent repair-list access has ONE default, and saving an unrelated preference does not change it.
 *
 * Enforcement reads the STORED blob and treats an unset `agentRepairAccess` as `read`. PATCH stores the whole
 * defaulted object, so the prefs API has to use that same default or a save would change the policy.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { createTestDb, setupSchema } from '../db';
import { toD1Binding } from '../helpers/d1-binding';
import inspectionPrefsRoutes from '../../../server/api/inspection-prefs';
import { tenantConfigs, tenants } from '../../../server/lib/db/schema';
import { DEFAULT_AGENT_REPAIR_ACCESS, resolveAgentRepairAccess } from '../../../server/lib/people/agent-repair-access';
import { DEFAULT_INSPECTION_PREFS, InspectionPrefsSchema } from '../../../server/lib/validations/inspection-prefs.schema';
import type { HonoConfig } from '../../../server/types/hono';
import type { Role } from '../../../server/lib/auth/roles';

const TENANT = 't-prefs-default';

let fix: ReturnType<typeof createTestDb>;

function call(role: Role, method: string, body?: unknown) {
    const app = new Hono<HonoConfig>();
    app.use('*', async (c, next) => { c.set('userRole', role); c.set('tenantId', TENANT); await next(); });
    app.route('/', inspectionPrefsRoutes as never);
    return app.request('/', {
        method,
        headers: { 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, { DB: toD1Binding(fix.sqlite) } as never);
}

async function storedPrefs() {
    const row = await fix.db.select({ p: tenantConfigs.inspectionPrefs }).from(tenantConfigs).where(eq(tenantConfigs.tenantId, TENANT)).get();
    return row?.p ?? null;
}

beforeEach(async () => {
    fix = createTestDb();
    await setupSchema(fix.sqlite);
    await fix.db.insert(tenants).values({ id: TENANT, slug: 'prefs-co', status: 'active', deploymentMode: 'shared', tier: 'free', createdAt: new Date() } as never);
    await fix.db.insert(tenantConfigs).values({ tenantId: TENANT, companyName: 'Prefs Co', updatedAt: new Date() } as never);
});

describe('agentRepairAccess default', () => {
    it('is read in the resolver, the schema default and the merged default prefs', () => {
        expect(DEFAULT_AGENT_REPAIR_ACCESS).toBe('read');
        expect(DEFAULT_INSPECTION_PREFS.agentRepairAccess).toBe(resolveAgentRepairAccess(undefined));
        const parsed = InspectionPrefsSchema.parse({ cloneDefault: 'rating_notes', autoAdvanceDelayMs: 200, pinnedTagIds: [] });
        expect(parsed.agentRepairAccess).toBe(resolveAgentRepairAccess(undefined));
    });

    it('a company with no stored choice reads read, and an unrelated preference save does not store readwrite', async () => {
        const before = await (await call('inspector', 'GET')).json() as { agentRepairAccess: string };
        expect(before.agentRepairAccess).toBe('read');

        expect((await call('inspector', 'PATCH', { autoAdvance: 'off' })).status).toBe(200);

        // What enforcement reads is the stored blob, not the GET answer.
        expect(resolveAgentRepairAccess(await storedPrefs())).toBe('read');
        const after = await (await call('inspector', 'GET')).json() as { agentRepairAccess: string };
        expect(after.agentRepairAccess).toBe('read');
    });

    it('control: a company that chose readwrite keeps it through an unrelated save', async () => {
        expect((await call('manager', 'PATCH', { agentRepairAccess: 'readwrite' })).status).toBe(200);
        expect((await call('inspector', 'PATCH', { autoAdvance: 'off' })).status).toBe(200);
        expect(resolveAgentRepairAccess(await storedPrefs())).toBe('readwrite');
    });
});
