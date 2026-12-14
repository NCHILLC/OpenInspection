// @vitest-environment happy-dom
/**
 * /inspections/new: a templates or services request that fails is not an empty
 * list. The loader says which one failed, and the wizard shows a retry instead
 * of an empty picker and a Next button that can never be pressed.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRoutesStub } from "react-router";

const seam = vi.hoisted(() => ({
    templates: vi.fn(),
    services: vi.fn(),
    createApiThrows: false,
}));

const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
const down = () => Promise.resolve({ ok: false, status: 503, json: async () => ({}) });

vi.mock("~/lib/session.server", () => ({ requireToken: vi.fn().mockResolvedValue("tok") }));
vi.mock("~/lib/api-client.server", () => ({
    createApi: () => {
        if (seam.createApiThrows) throw new Error("no api");
        return {
            inspections: { templates: { $get: seam.templates } },
            services: { index: { $get: seam.services } },
            admin: { members: { $get: () => ok([]) } },
            usage: { summary: { $get: () => ok(undefined) } },
        };
    },
}));

import NewInspectionRoute, { loader } from "./inspections.new";
import { routeArgs } from "../../tests/helpers/route-args";
import { ServicesStep } from "~/components/new-inspection/ServicesStep";
import { stepBlockedReason } from "~/lib/wizard-steps";
import { m } from "~/paraglide/messages";

const CONTEXT = {} as Parameters<typeof loader>[0]["context"];
const TEMPLATE = { id: "t1", name: "Standard report", itemCount: 3 };
const SERVICE = { id: "s1", name: "Full inspection", price: 40000 };
const runLoader = () =>
    loader(routeArgs(new Request("http://localhost/inspections/new"), { context: CONTEXT, params: {} }) as never) as Promise<{
        templatesFailed: boolean;
        servicesFailed: boolean;
    }>;

beforeEach(() => {
    vi.clearAllMocks();
    seam.createApiThrows = false;
    seam.templates.mockImplementation(() => ok([TEMPLATE]));
    seam.services.mockImplementation(() => ok([SERVICE]));
});

describe("new inspection loader", () => {
    it("flags a templates request that fails or never answers", async () => {
        seam.templates.mockImplementation(down);
        expect(await runLoader()).toMatchObject({ templatesFailed: true, servicesFailed: false });
        seam.templates.mockRejectedValue(new TypeError("fetch failed"));
        expect(await runLoader()).toMatchObject({ templatesFailed: true, servicesFailed: false });
    });

    it("flags a services request that fails or never answers", async () => {
        seam.services.mockImplementation(down);
        expect(await runLoader()).toMatchObject({ templatesFailed: false, servicesFailed: true });
        seam.services.mockRejectedValue(new TypeError("fetch failed"));
        expect(await runLoader()).toMatchObject({ templatesFailed: false, servicesFailed: true });
    });

    it("flags both when nothing could be loaded at all", async () => {
        seam.createApiThrows = true;
        expect(await runLoader()).toMatchObject({ templatesFailed: true, servicesFailed: true });
    });

    it("does not flag a list that loaded and is truly empty", async () => {
        seam.templates.mockImplementation(() => ok([]));
        seam.services.mockImplementation(() => ok([]));
        expect(await runLoader()).toMatchObject({ templatesFailed: false, servicesFailed: false });
    });
});

function mount() {
    const Stub = createRoutesStub([{
        path: "/inspections/new",
        Component: NewInspectionRoute as never,
        loader: ({ request }) => loader(routeArgs(request, { context: CONTEXT, params: {} }) as never),
    }, {
        path: "/resources/holiday-check",
        loader: () => ({}),
    }, {
        path: "/resources/schedule-conflicts",
        loader: () => ({}),
    }]);
    return render(<Stub initialEntries={["/inspections/new"]} />);
}

describe("services step after a failed load", () => {
    it("shows the failure with a Retry instead of an empty list, and still requires a service", () => {
        const onRetry = vi.fn();
        render(
            <ServicesStep
                serviceCatalog={[]}
                services={new Set()}
                priceOverrides={new Map()}
                toggleService={vi.fn()}
                handlePriceOverrideChange={vi.fn()}
                servicesFailed
                onRetryLoad={onRetry}
            />,
        );
        expect(screen.getByText(new RegExp(m.newinsp_services_load_failed_what()))).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: m.newinsp_load_retry() }));
        expect(onRetry).toHaveBeenCalledTimes(1);
        const state = { address: "12 Test Street", templateId: "t1", clientNameMissing: false, clientEmailInvalid: false, agentEmailInvalid: false, serviceCount: 0, date: "", holidayBlocked: false };
        expect(stepBlockedReason("services", { ...state, servicesFailed: true })).toBe(m.newinsp_gate_load_failed());
        expect(stepBlockedReason("services", state)).toBe(m.newinsp_gate_service());
    });
});

describe("new inspection wizard", () => {
    it("shows a failed templates load with a Retry that loads them again", async () => {
        seam.templates.mockImplementationOnce(down);
        mount();
        expect(await screen.findByText(new RegExp(m.newinsp_templates_load_failed_what()))).toBeTruthy();
        expect(document.getElementById("newinsp-template")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: m.newinsp_load_retry() }));
        await waitFor(() => expect(seam.templates).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.queryByText(new RegExp(m.newinsp_templates_load_failed_what()))).toBeNull());
        expect(document.getElementById("newinsp-template")).not.toBeNull();
    });

    it("does not show the notice when templates loaded", async () => {
        mount();
        await waitFor(() => expect(document.getElementById("newinsp-template")).not.toBeNull());
        expect(screen.queryByRole("button", { name: m.newinsp_load_retry() })).toBeNull();
    });

    it("names the failed load, not a missing pick, as the reason Next is blocked", async () => {
        seam.templates.mockImplementationOnce(down);
        mount();
        await screen.findByText(new RegExp(m.newinsp_templates_load_failed_what()));
        fireEvent.change(screen.getByPlaceholderText(m.newinsp_property_address_ph()), {
            target: { value: "12 Test Street" },
        });
        expect(await screen.findByText(m.newinsp_gate_load_failed())).toBeTruthy();
        expect(screen.queryByText(m.newinsp_gate_template())).toBeNull();
    });
});
