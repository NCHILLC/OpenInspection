/**
 * POST /comments/{id}/touch counts a use of a Canned Comment for the calling user.
 *
 * The id is client text, so the route must only count this tenant's own library
 * entries: another tenant's comment id, or an id that does not exist, is a 404 and
 * writes no comment_usage row.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createTestDb, setupSchema } from '../db';
import { toD1Binding } from '../helpers/d1-binding';
import adminCommentsRoutes from '../../../server/api/admin/admin-comments';
import { comments, tenants } from '../../../server/lib/db/schema';
import { commentUsage } from '../../../server/lib/db/schema/inspection';
import { AppError } from '../../../server/lib/errors';
import type { HonoConfig } from '../../../server/types/hono';

const MINE = 't-touch-mine';
const OTHER = 't-touch-other';

let fix: ReturnType<typeof createTestDb>;

function touch(id: string) {
    const app = new Hono<HonoConfig>();
    app.use('*', async (c, next) => {
        c.set('userRole', 'inspector');
        c.set('tenantId', MINE);
        c.set('user', { sub: 'u1' } as never);
        await next();
    });
    app.onError((err, c) => {
        if (err instanceof AppError) return c.json({ error: err.message }, err.status);
        throw err;
    });
    app.route('/', adminCommentsRoutes as never);
    return app.request(`/comments/${id}/touch`, { method: 'POST' }, { DB: toD1Binding(fix.sqlite) } as never);
}

async function usageRows() {
    return fix.db.select().from(commentUsage).all();
}

beforeEach(async () => {
    fix = createTestDb();
    await setupSchema(fix.sqlite);
    for (const [id, slug] of [[MINE, 'mine'], [OTHER, 'other']] as const) {
        await fix.db.insert(tenants).values({ id, slug, status: 'active', deploymentMode: 'shared', tier: 'free', createdAt: new Date() } as never);
    }
    await fix.db.insert(comments).values([
        { id: 'c-mine', tenantId: MINE, text: 'Mine.', createdAt: new Date() },
        { id: 'c-other', tenantId: OTHER, text: 'Theirs.', createdAt: new Date() },
    ]);
});

describe('POST /comments/{id}/touch', () => {
    it('counts uses of this tenant\'s own comment', async () => {
        const first = await touch('c-mine');
        expect(first.status).toBe(200);
        expect(await first.json()).toMatchObject({ data: { commentId: 'c-mine', useCount: 1 } });

        const second = await touch('c-mine');
        expect(await second.json()).toMatchObject({ data: { commentId: 'c-mine', useCount: 2 } });

        const rows = await usageRows();
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ tenantId: MINE, userId: 'u1', commentId: 'c-mine', useCount: 2 });
    });

    it('refuses another tenant\'s comment id with 404 and writes nothing', async () => {
        const res = await touch('c-other');
        expect(res.status).toBe(404);
        expect(await usageRows()).toHaveLength(0);
    });

    it('refuses an unknown comment id with 404 and writes nothing', async () => {
        const res = await touch('c-missing');
        expect(res.status).toBe(404);
        expect(await usageRows()).toHaveLength(0);
    });
});
