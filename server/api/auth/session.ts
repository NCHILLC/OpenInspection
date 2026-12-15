// Session renewal: a signed-in staff session stays alive while it is used.
//
// The global JWT middleware has already verified the token, the invalidation
// marker, the tenant and the access policy before this runs, so a token that
// would fail verification never reaches a renewal. The rules (a day after the
// last use, two weeks after the real sign-in at most) live in
// ../../lib/auth/session-lifetime.ts.
import { createRoute, z } from '@hono/zod-openapi';
import { and, eq, isNull } from 'drizzle-orm';
import { getCookie, setCookie } from 'hono/cookie';
import { createApiRouter } from '../../lib/openapi-router';
import { users } from '../../lib/db/schema';
import { Errors } from '../../lib/errors';
import { requireRole } from '../../lib/middleware/rbac';
import { signJwt, verifyJwt } from '../../lib/jwt-keyring';
import { signedInAt } from '../../lib/auth/jwt-claims';
import { RENEW_AFTER_SECONDS, renewedExpiry } from '../../lib/auth/session-lifetime';
import { AUTH_COOKIE_NAME, authCookieOptions, bearerToken } from '../../lib/auth-helpers';
import { memoOnce } from '../../lib/request-scope';
import { getDrizzle } from '../../lib/route-helpers';
import { withMcpMetadata } from '../../lib/route-metadata-standards';
import { createApiResponseSchema } from '../../lib/validations/shared.schema';

const renewRoute = createRoute(withMcpMetadata({
    method: 'post',
    path: '/session/renew',
    operationId: 'renewSession',
    summary: 'Renew the current staff session',
    description: 'Extends the signed-in staff session to a day from now, never past two weeks after the original sign-in. A token renewed in the last few minutes is left as it is.',
    tags: ['auth'],
    middleware: [requireRole('owner', 'manager', 'inspector')] as const,
    responses: {
        200: {
            content: {
                'application/json': {
                    schema: createApiResponseSchema(z.object({
                        expiresAt: z.number().int().describe('When the session lapses unless used again, in epoch seconds'),
                        token: z.string().optional().describe('The renewed token, for the in-process app tier only'),
                    })),
                },
            },
            description: 'The session, renewed when it was due',
        },
        401: { description: 'Not signed in, or the account can no longer sign in' },
        403: { description: 'A session that does not renew (support sessions)' },
    },
}, { scopes: [], tier: 'excluded' }));

const sessionRoutes = createApiRouter()
    .openapi(renewRoute, async (c) => {
        const user = c.get('user');
        if (!user?.sub) throw Errors.Unauthorized('Not signed in');
        // Staff with a workspace only. A support session keeps its fixed life:
        // somebody else is driving, and nobody is "using" it on the owner's behalf.
        if (!user.tenantId || c.get('platformActor')) throw Errors.Forbidden('This session does not renew');

        // The middleware verified this exact token; this re-reads its claims.
        const token = (bearerToken(c) ?? getCookie(c, AUTH_COOKIE_NAME)) as string;
        const keyring = await c.var.keyringPromise!;
        const payload = await memoOnce(c.env, `jwt:${token}`, () => verifyJwt(token, keyring));
        const { iat, exp } = payload;
        const signedIn = signedInAt(payload);
        if (typeof iat !== 'number' || typeof exp !== 'number' || signedIn === undefined) {
            throw Errors.Unauthorized('Not signed in');
        }

        const now = Math.floor(Date.now() / 1000);
        const nextExp = renewedExpiry(signedIn, now);
        if (now - iat < RENEW_AFTER_SECONDS || nextExp === null || nextExp <= exp) {
            return c.json({ success: true, data: { expiresAt: exp } }, 200);
        }

        // The account as it is now: a removed member does not renew, and a
        // changed role is what the renewed token carries.
        const account = await getDrizzle(c).select({ role: users.role }).from(users)
            .where(and(eq(users.id, user.sub), eq(users.tenantId, user.tenantId), isNull(users.deletedAt)))
            .get();
        if (!account) throw Errors.Unauthorized('This account can no longer sign in');

        const renewed = await signJwt({
            sub: user.sub,
            'custom:tenantId': user.tenantId,
            'custom:userRole': account.role,
            role: account.role,
            iat: now,
            exp: nextExp,
            auth_time: signedIn,
            ...(payload['custom:sso'] === true ? { 'custom:sso': true } : {}),
        }, keyring);
        setCookie(c, AUTH_COOKIE_NAME, renewed, authCookieOptions(nextExp - now));

        // Same carve-out as login: only the in-process app tier gets the token in
        // the body, so it can rewrite its own session cookie.
        const isBff = c.req.header('x-token-relay') === '1';
        return c.json({ success: true, data: { expiresAt: nextExp, ...(isBff ? { token: renewed } : {}) } }, 200);
    });

export default sessionRoutes;
