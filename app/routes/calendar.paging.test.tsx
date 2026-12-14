// @vitest-environment happy-dom
/**
 * /calendar paging: the loader fetches the month being viewed (plus one month
 * either side), so paging past that window requests the new month instead of
 * showing an empty grid for jobs that are booked.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRoutesStub, useNavigate } from "react-router";

const seam = vi.hoisted(() => ({
    queries: [] as Array<Record<string, string>>,
    failItems: false,
}));

const json = (data: unknown) =>
    Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });

vi.mock("~/lib/session.server", () => ({ requireToken: vi.fn().mockResolvedValue("tok") }));
vi.mock("~/lib/api-client.server", () => ({
    createApi: () => ({
        auth: { me: { $get: () => json({ user: { id: "u1", role: "owner" } }) } },
        admin: {
            members: {
                $get: () => json([{ id: "u1", email: "a@example.test", role: "owner" }]),
            },
        },
        calendar: {
            items: {
                $get: (args: { query: Record<string, string> }) => {
                    seam.queries.push(args.query);
                    if (seam.failItems) return Promise.resolve({ ok: false, status: 503 });
                    return json({
                        items: [{
                            id: "i1", kind: "inspection", title: "Booked job",
                            start: "2027-04-15T14:00:00.000Z", end: "2027-04-15T16:00:00.000Z",
                            civilDate: "2027-04-15", allDay: false, inspectionId: "i1",
                        }],
                    });
                },
            },
        },
    }),
}));
vi.mock("~/hooks/useWeekSummary", () => ({ useWeekSummary: () => [] }));

import CalendarPage, { loader } from "./calendar";
import { routeArgs } from "../../tests/helpers/route-args";
import { m } from "~/paraglide/messages";

const CONTEXT = {} as Parameters<typeof loader>[0]["context"];
const runLoader = (url: string) =>
    loader(routeArgs(new Request(url), { context: CONTEXT, params: {} }) as never) as Promise<{
        month: string;
    }>;

/** Stands in for the browser's Back button and the sidebar's Calendar link. */
function PageWithHistory() {
    const navigate = useNavigate();
    return (
        <>
            <button onClick={() => navigate(-1)}>test-back</button>
            <button onClick={() => navigate("/calendar")}>test-sidebar</button>
            <CalendarPage />
        </>
    );
}

function mount(url = "/calendar") {
    const Stub = createRoutesStub([{
        path: "/calendar",
        Component: PageWithHistory,
        loader: ({ request }) => loader(routeArgs(request, { context: CONTEXT, params: {} }) as never),
    }]);
    return render(<Stub initialEntries={[url]} />);
}

const next = () => fireEvent.click(screen.getByRole("button", { name: m.common_next() }));
const lastQuery = () => seam.queries[seam.queries.length - 1]!;
const monthStart = (y: number, mIdx: number) => new Date(y, mIdx, 1).toISOString();

beforeEach(() => {
    seam.queries = [];
    seam.failItems = false;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 14, 12));
});
afterEach(() => vi.useRealTimers());

describe("calendar loader window", () => {
    it("loads the month in ?month= plus one either side", async () => {
        const out = await runLoader("http://localhost/calendar?month=2027-04");
        expect(out.month).toBe("2027-04");
        expect(lastQuery().start).toBe(monthStart(2027, 2));
        expect(lastQuery().end).toBe(new Date(2027, 5, 0).toISOString());
    });

    it.each(["2027-13", "2027-00", "abc", "0001-05", "9999-01", "2027-4"])(
        "falls back to the current month for ?month=%s",
        async (bad) => {
            const out = await runLoader(`http://localhost/calendar?month=${bad}`);
            expect(out.month).toBe("2026-12");
            expect(lastQuery().start).toBe(monthStart(2026, 10));
        },
    );
});

describe("calendar paging", () => {
    it("requests the month when paging past the loaded window", async () => {
        mount();
        await screen.findByText("December 2026");
        next(); // January: inside the loaded window
        await screen.findByText("January 2027");
        expect(seam.queries).toHaveLength(1);
        next(); // February: outside it
        await screen.findByText("February 2027");
        await waitFor(() => expect(seam.queries).toHaveLength(2));
        expect(lastQuery().start).toBe(monthStart(2027, 0));
    });

    it("lands on the right month when Next is clicked rapidly, and shows its jobs", async () => {
        mount();
        await screen.findByText("December 2026");
        act(() => { next(); next(); next(); next(); });
        await screen.findByText("April 2027");
        await waitFor(() => expect(lastQuery().start).toBe(monthStart(2027, 2)));
        expect(await screen.findByText("Booked job")).toBeTruthy();
        expect(screen.queryByText("March 2027")).toBeNull();
    });

    it.each(["test-back", "test-sidebar"])("shows the month that was loaded after %s", async (control) => {
        mount();
        await screen.findByText("December 2026");
        act(() => { next(); next(); next(); next(); });
        await screen.findByText("Booked job");
        for (let i = 0; i < 3 && !screen.queryByText("December 2026"); i++) {
            fireEvent.click(screen.getByText(control));
            await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
        }
        expect(screen.getByText("December 2026")).toBeTruthy();
        expect(lastQuery().start).toBe(monthStart(2026, 10));
    });

    it("keeps the scope when paging", async () => {
        mount("/calendar?scope=my");
        await screen.findByText("December 2026");
        next(); next(); next();
        await waitFor(() => expect(seam.queries.length).toBeGreaterThan(1));
        expect(lastQuery().userId).toBe("u1");
        expect(lastQuery().userIds).toBeUndefined();
    });

    it("loads the next month when a week view reaches past the loaded window", async () => {
        mount();
        await screen.findByText("December 2026");
        fireEvent.click(screen.getByRole("button", { name: m.calendar_view_week() }));
        for (let i = 0; i < 7; i++) next(); // Dec 14 + 7 weeks = Feb 1, week of Jan 31
        await waitFor(() => expect(seam.queries.length).toBe(2));
        expect(lastQuery().start).toBe(monthStart(2027, 0));
    });

    it("says so when a month fails to load, rather than showing an empty grid", async () => {
        seam.failItems = true;
        mount();
        expect(await screen.findByText(/could not be loaded/i)).toBeTruthy();
    });
});
