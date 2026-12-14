// @vitest-environment happy-dom
/**
 * A drag-to-reschedule the server refuses (or that never reaches it) used to
 * leave the grid unchanged and say nothing, so a refused drop read as a missed
 * one. The inspector is told it was not moved, and the job stays on its real day.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRoutesStub } from "react-router";

const seam = vi.hoisted(() => ({
    patch: vi.fn(),
    toast: vi.fn(),
}));

const json = (data: unknown) =>
    Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });

vi.mock("~/lib/session.server", () => ({ requireToken: vi.fn().mockResolvedValue("tok") }));
vi.mock("~/lib/api-client.server", () => ({
    createApi: () => ({
        auth: { me: { $get: () => json({ user: { id: "u1", role: "inspector" } }) } },
        admin: { members: { $get: () => json([]) } },
        calendar: {
            items: {
                $get: () => json({
                    items: [{
                        id: "i1", kind: "inspection", title: "Booked job",
                        start: "2026-12-15T14:00:00.000Z", end: "2026-12-15T16:00:00.000Z",
                        civilDate: "2026-12-15", allDay: false, inspectionId: "i1",
                    }],
                }),
            },
        },
        inspections: { ":id": { $patch: seam.patch } },
    }),
}));
vi.mock("~/hooks/useWeekSummary", () => ({ useWeekSummary: () => [] }));
vi.mock("~/hooks/useToast", async (orig) => ({
    ...(await orig<typeof import("~/hooks/useToast")>()),
    pushToast: seam.toast,
}));

import CalendarPage, { loader, action } from "./calendar";
import { routeArgs } from "../../tests/helpers/route-args";

const CONTEXT = {} as Parameters<typeof loader>[0]["context"];

function mount() {
    const Stub = createRoutesStub([{
        path: "/calendar",
        Component: CalendarPage as never,
        loader: ({ request }) => loader(routeArgs(request, { context: CONTEXT, params: {} }) as never),
        action: ({ request }) => action(routeArgs(request, { context: CONTEXT, params: {} }) as never),
    }]);
    return render(<Stub initialEntries={["/calendar"]} />);
}

async function dropOnThe20th() {
    await screen.findByText("Booked job");
    const cell = screen.getByText("20", { selector: "span" }).parentElement!;
    fireEvent.drop(cell, { dataTransfer: { getData: () => "i1" } });
}

const res = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 14, 12));
});

describe("a drag-to-reschedule that does not go through", () => {
    it("tells the inspector, with the server's reason, and leaves the job on its day", async () => {
        seam.patch.mockResolvedValue(res({ success: false, error: { message: "Inspector is booked then." } }, 409));
        mount();
        await dropOnThe20th();
        await waitFor(() => expect(seam.toast).toHaveBeenCalledTimes(1));
        const toast = seam.toast.mock.calls[0]![0] as { message: string; variant: string };
        expect(toast.variant).toBe("error");
        expect(toast.message).toContain("Dec 20");
        expect(toast.message).toContain("Inspector is booked then.");
        const onThe15th = screen.getByText("15", { selector: "span" }).parentElement!;
        expect(onThe15th.textContent).toContain("Booked job");
        expect(screen.getByText("20", { selector: "span" }).parentElement!.textContent).not.toContain("Booked job");
    });

    it("says it was not moved when the server gives no reason", async () => {
        seam.patch.mockResolvedValue(res("<html>bad gateway</html>", 502));
        mount();
        await dropOnThe20th();
        await waitFor(() => expect(seam.toast).toHaveBeenCalledTimes(1));
        expect((seam.toast.mock.calls[0]![0] as { message: string }).message).toContain("could not be saved");
    });

    it("says it was not moved when the request to the API itself fails", async () => {
        seam.patch.mockRejectedValue(new TypeError("fetch failed"));
        mount();
        await dropOnThe20th();
        await waitFor(() => expect(seam.toast).toHaveBeenCalledTimes(1));
        expect((seam.toast.mock.calls[0]![0] as { message: string }).message).toContain("could not be saved");
    });

    it("stays quiet when the move is saved", async () => {
        seam.patch.mockResolvedValue(res({ success: true }, 200));
        mount();
        await dropOnThe20th();
        await waitFor(() => expect(seam.patch).toHaveBeenCalledTimes(1));
        await new Promise((r) => setTimeout(r, 50));
        expect(seam.toast).not.toHaveBeenCalled();
    });
});
