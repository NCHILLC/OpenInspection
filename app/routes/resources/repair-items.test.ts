// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/session.server", () => ({ getToken: vi.fn(async () => "tok") }));
vi.mock("~/lib/api-client.server", () => ({ createApi: vi.fn() }));

import { loader } from "./repair-items";
import { createApi } from "~/lib/api-client.server";

type Args = Parameters<typeof loader>[0];

function loaderWith(recommendations: () => Promise<unknown>) {
  vi.mocked(createApi).mockReturnValue({
    recommendations: { index: { $get: vi.fn(recommendations) } },
    contractorTypes: { index: { $get: vi.fn(async () => Response.json({ data: [] })) } },
  } as unknown as ReturnType<typeof createApi>);
  return loader({ request: new Request("http://x/resources/repair-items"), context: {}, params: {} } as Args);
}

// The editor keeps its last good catalogue on a non-2xx (#266). A failure answered
// as 200 with no items would replace that copy with an empty one.
describe("resources.repair-items loader", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["the API refuses the read", async () => new Response(null, { status: 500 })],
    ["the API call throws", async () => { throw new Error("boom"); }],
  ])("answers 502 when %s", async (_why, recommendations) => {
    const out = (await loaderWith(recommendations)) as Response;
    expect(out.status).toBe(502);
    expect(await out.json()).toEqual({ items: [] });
  });
});
