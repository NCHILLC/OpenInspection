/**
 * BFF resource route that keeps a staff session alive while it is used.
 *
 * Pages read the token from the React Router `__session` cookie and the
 * browser's own calls send the raw JWT cookie, so a renewal has to rewrite
 * BOTH: the API (POST /api/auth/session/renew) can only set the raw one, and a
 * page would otherwise keep sending the old token until it lapsed. Called by
 * `useSessionRenewal`; answers 204 whether or not the session was due.
 */
import type { Route } from "./+types/session-renew";
import { getToken, sessionCookieHeaders } from "~/lib/session.server";
import { createApi } from "~/lib/api-client.server";
import { isCrossSitePost } from "~/lib/same-origin-post.server";

export async function action({ request, context }: Route.ActionArgs): Promise<Response> {
  if (isCrossSitePost(request)) return new Response(null, { status: 403 });
  const token = await getToken(context, request);
  if (!token) return new Response(null, { status: 401 });

  const res = await createApi(context, { token }).auth.session.renew.$post(
    {},
    { headers: { "x-token-relay": "1" } },
  );
  if (!res.ok) return new Response(null, { status: res.status });
  const body = (await res.json()) as { data?: { token?: string } };
  const renewed = body.data?.token;
  if (!renewed) return new Response(null, { status: 204 });
  return new Response(null, { status: 204, headers: await sessionCookieHeaders(context, renewed) });
}
