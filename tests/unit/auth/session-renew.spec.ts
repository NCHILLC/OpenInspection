/**
 * A staff session renews while it is used, and only within its rules: a day
 * after the last use, never past 14 days after the real sign-in.
 *
 * The harness is the production chain: the real ES256 keyring, the real global
 * JWT middleware (verification, invalidation marker, access policy) and the
 * renew route over a seeded database. Only the clock moves.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import * as schema from '../../../server/lib/db/schema';
import { createTestDb, setupSchema } from '../db';
import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';

vi.mock('drizzle-orm/d1', () => ({ drizzle: vi.fn() }));
import { drizzle as mockDrizzle } from 'drizzle-orm/d1';
import { OpenAPIHono } from '@hono/zod-openapi';
import { buildKeyring, signJwt, type JwtKeyring } from '../../../server/lib/jwt-keyring';
import { jwtAuthMiddleware } from '../../../server/lib/middleware/jwt-auth';
import sessionRoutes from '../../../server/api/auth/session';
import { platformActorClaims } from '../../../server/lib/platform-actor-claims';
import { AppError } from '../../../server/lib/errors';
import type { HonoConfig } from '../../../server/types/hono';
import { makeExecutionContext } from '../helpers/exec-ctx';

const TENANT = 't-renew-1';
const USER = 'u-renew-1';
const HOUR = 60 * 60;
const DAY = 24 * HOUR;
const T0 = 1_800_000_000; // the sign-in, in epoch seconds

function bufToPem(buf: ArrayBuffer, label: string): string {
    const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
    return `-----BEGIN ${label}-----\n${b64.match(/.{1,64}/g)!.join('\n')}\n-----END ${label}-----`;
}

function claims(token: string): Record<string, unknown> {
    const part = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part)) as Record<string, unknown>;
}

let keyring: JwtKeyring;
let db: BetterSQLite3Database<typeof schema>;
let kv: Map<string, string>;
let app: OpenAPIHono<HonoConfig>;
const CTX = makeExecutionContext().ctx;

const at = (seconds: number) => vi.setSystemTime(seconds * 1000);

/** What login mints (server/api/auth.ts), at the current clock. */
async function signIn(extra: Record<string, unknown> = {}): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return signJwt({
        sub: USER, 'custom:tenantId': TENANT, 'custom:userRole': 'inspector', role: 'inspector',
        iat: now, exp: now + DAY, ...extra,
    }, keyring);
}

/** The app tier's call: Bearer plus the relay header, as `resources/session-renew` sends it. */
async function renew(token: string) {
    const res = await app.request('/api/auth/session/renew', {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'x-token-relay': '1' },
    }, { DB: {}, TENANT_CACHE: { get: async (k: string) => kv.get(k) ?? null } } as never, CTX);
    const body = res.ok ? (await res.json() as { data: { expiresAt: number; token?: string } }).data : null;
    return { status: res.status, body, setCookie: res.headers.get('set-cookie') };
}

/** Any signed-in request: does this token still work? */
async function works(token: string): Promise<boolean> {
    const res = await app.request('/api/probe', { headers: { Authorization: `Bearer ${token}` } },
        { DB: {}, TENANT_CACHE: { get: async (k: string) => kv.get(k) ?? null } } as never, CTX);
    return res.status === 200;
}

beforeAll(async () => {
    const { privateKey, publicKey } = await crypto.subtle.generateKey(
        { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
    keyring = await buildKeyring({
        JWT_CURRENT_KID: 'v1',
        JWT_PRIVATE_KEY_V1: bufToPem(await crypto.subtle.exportKey('pkcs8', privateKey), 'PRIVATE KEY'),
        JWT_PUBLIC_KEY_V1: bufToPem(await crypto.subtle.exportKey('spki', publicKey), 'PUBLIC KEY'),
    });
});

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    at(T0);
    const fixture = createTestDb();
    db = fixture.db;
    await setupSchema(fixture.sqlite);
    (mockDrizzle as unknown as ReturnType<typeof vi.fn>).mockReturnValue(db);
    await db.insert(schema.tenants).values({ id: TENANT, slug: 't-renew', createdAt: new Date() } as never);
    await db.insert(schema.users).values({
        id: USER, tenantId: TENANT, email: 'renew@example.com', passwordHash: 'x',
        name: 'Renew', role: 'inspector', createdAt: new Date(),
    } as never);
    kv = new Map();

    app = new OpenAPIHono<HonoConfig>();
    app.onError((err, c) => err instanceof AppError
        ? c.json({ success: false }, err.status)
        : c.json({ success: false, error: String(err) }, 500));
    app.use('*', async (c, next) => {
        c.set('keyringPromise', Promise.resolve(keyring));
        c.set('profile', { mode: 'standalone' } as never);
        await next();
    });
    app.use('*', jwtAuthMiddleware);
    app.route('/api/auth', sessionRoutes);
    app.get('/api/probe', (c) => c.json({ sub: c.get('user')?.sub }));
});

afterEach(() => vi.useRealTimers());

describe('staff session renewal', () => {
    it('renews a session in use to a day from now, keeping the original sign-in time', async () => {
        const first = await signIn();
        at(T0 + 23 * HOUR);
        const { status, body } = await renew(first);
        expect(status).toBe(200);
        expect(body?.expiresAt).toBe(T0 + 47 * HOUR);
        const renewed = claims(body!.token!);
        expect(renewed).toMatchObject({ sub: USER, 'custom:tenantId': TENANT, role: 'inspector', iat: T0 + 23 * HOUR, exp: T0 + 47 * HOUR, auth_time: T0 });

        at(T0 + 46 * HOUR);
        expect(await works(first)).toBe(false);
        expect(await works(body!.token!)).toBe(true);
    });

    it('lapses 24 hours after the last use', async () => {
        const first = await signIn();
        at(T0 + DAY + 1);
        expect((await renew(first)).status).toBe(401);
    });

    it('never renews past 14 days after the real sign-in', async () => {
        let token = await signIn();
        let lastExp = 0;
        for (let t = T0 + 20 * HOUR; t < T0 + 14 * DAY; t += 20 * HOUR) {
            at(t);
            const { status, body } = await renew(token);
            expect(status).toBe(200);
            if (body?.token) token = body.token;
            lastExp = body!.expiresAt;
        }
        expect(lastExp).toBe(T0 + 14 * DAY);
        expect(claims(token).auth_time).toBe(T0);

        at(T0 + 14 * DAY - 1);
        expect(await works(token)).toBe(true);
        const atCap = await renew(token);
        expect(atCap.body?.token).toBeUndefined();
        at(T0 + 14 * DAY + 1);
        expect(await works(token)).toBe(false);
        expect((await renew(token)).status).toBe(401);
    });

    it('leaves a token signed in the last few minutes as it is', async () => {
        const first = await signIn();
        at(T0 + 60);
        const { status, body, setCookie } = await renew(first);
        expect(status).toBe(200);
        expect(body).toEqual({ expiresAt: T0 + DAY });
        expect(setCookie).toBeNull();
    });

    it('a password change ends a renewed session, even one renewed after the change', async () => {
        const first = await signIn();
        at(T0 + 2 * HOUR);
        const { body } = await renew(first);
        // The invalidation marker landed before the renewal but was not yet
        // visible to it (KV propagates within a minute). The renewed token's
        // fresh `iat` is after the marker; its sign-in time is not.
        kv.set(`pwchanged:${USER}`, String(T0 + 2 * HOUR - 10));
        expect(await works(body!.token!)).toBe(false);
        expect((await renew(body!.token!)).status).toBe(401);
    });

    it('a removed member does not renew', async () => {
        const first = await signIn();
        await db.update(schema.users).set({ deletedAt: new Date() } as never).where(eq(schema.users.id, USER));
        at(T0 + HOUR);
        expect((await renew(first)).status).toBe(401);
    });

    it('the renewed token carries the role the account has now', async () => {
        const first = await signIn();
        await db.update(schema.users).set({ role: 'manager' } as never).where(eq(schema.users.id, USER));
        at(T0 + HOUR);
        const { body } = await renew(first);
        expect(claims(body!.token!)).toMatchObject({ role: 'manager', 'custom:userRole': 'manager' });
    });

    it('a support session keeps its fixed life', async () => {
        const support = await signIn(platformActorClaims({ platformAdminId: 'pa-1', email: 'support@example.com' }));
        at(T0 + HOUR);
        expect((await renew(support)).status).toBe(403);
    });

    it('from the browser cookie: sets a cookie as long as the token, with no token in the body', async () => {
        // A session last renewed on day 12, used again 13 hours short of its
        // two-week cap: the renewal stops at the cap, and so does the cookie.
        at(T0 + 12 * DAY + 12 * HOUR);
        const renewedEarlier = await signIn({ auth_time: T0 });
        at(T0 + 13 * DAY + 11 * HOUR);
        const res = await app.request('/api/auth/session/renew', {
            method: 'POST', headers: { Cookie: `__Host-inspector_token=${renewedEarlier}` },
        }, { DB: {}, TENANT_CACHE: { get: async () => null } } as never, CTX);
        expect(res.status).toBe(200);
        const body = await res.json() as { data: Record<string, unknown> };
        expect(body.data).toEqual({ expiresAt: T0 + 14 * DAY });
        const cookie = res.headers.get('set-cookie') ?? '';
        expect(cookie).toContain(`Max-Age=${13 * HOUR}`);
        expect(cookie).toMatch(/HttpOnly/);
        expect(cookie).toMatch(/Secure/);
        expect(cookie).toMatch(/SameSite=Strict/);
    });
});
