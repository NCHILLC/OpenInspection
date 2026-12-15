/**
 * The renew route rewrites BOTH session cookies when the API renewed, and
 * nothing when it did not. Pages read `__session` and the browser's own calls
 * send the raw JWT cookie: renewing only one would leave pages on the old token.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const renewPost = vi.fn();
const getToken = vi.fn();
const sessionCookieHeaders = vi.fn(async (_ctx: unknown, token: string) =>
    new Headers([["Set-Cookie", `__session=${token}`], ["Set-Cookie", `__Host-inspector_token=${token}`]]));

vi.mock("~/lib/session.server", () => ({
    getToken: (...a: unknown[]) => getToken(...a),
    sessionCookieHeaders: (...a: [unknown, string]) => sessionCookieHeaders(...a),
}));
vi.mock("~/lib/api-client.server", () => ({
    createApi: vi.fn(() => ({ auth: { session: { renew: { $post: (...a: unknown[]) => renewPost(...a) } } } })),
}));

import { action } from "./session-renew";
import { routeArgs } from "../../../tests/helpers/route-args";

const CONTEXT = {} as Parameters<typeof action>[0]["context"];
const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function post(headers: Record<string, string> = { "sec-fetch-site": "same-origin" }) {
    return action(routeArgs(
        new Request("https://x/resources/session-renew", { method: "POST", headers }),
        { params: {}, context: CONTEXT },
    ));
}

beforeEach(() => {
    vi.clearAllMocks();
    getToken.mockResolvedValue("old");
});

describe("the session-renew resource route", () => {
    it("writes both cookies with the renewed token", async () => {
        renewPost.mockResolvedValue(json({ success: true, data: { expiresAt: 1, token: "new" } }));
        const res = await post();
        expect(res.status).toBe(204);
        expect(renewPost).toHaveBeenCalledWith({}, { headers: { "x-token-relay": "1" } });
        expect(sessionCookieHeaders).toHaveBeenCalledWith(CONTEXT, "new");
        expect(res.headers.getSetCookie()).toEqual(["__session=new", "__Host-inspector_token=new"]);
    });

    it("writes nothing when the session was not due", async () => {
        renewPost.mockResolvedValue(json({ success: true, data: { expiresAt: 1 } }));
        const res = await post();
        expect(res.status).toBe(204);
        expect(res.headers.getSetCookie()).toEqual([]);
    });

    it("passes on a refusal without touching the cookies", async () => {
        renewPost.mockResolvedValue(json({ success: false }, 401));
        const res = await post();
        expect(res.status).toBe(401);
        expect(sessionCookieHeaders).not.toHaveBeenCalled();
    });

    it("refuses a post from another site before calling the API", async () => {
        const res = await post({ "sec-fetch-site": "cross-site", origin: "https://evil.example" });
        expect(res.status).toBe(403);
        expect(renewPost).not.toHaveBeenCalled();
    });

    it("answers 401 with no session at all", async () => {
        getToken.mockResolvedValue(null);
        expect((await post()).status).toBe(401);
        expect(renewPost).not.toHaveBeenCalled();
    });
});
