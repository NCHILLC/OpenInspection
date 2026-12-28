// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import * as Y from "yjs";
import { seedResultsDoc, appendPhoto } from "../../../server/lib/collab/results-doc";
import { InspectionPhotoPicker } from "./InspectionPhotoPicker";
vi.mock("~/lib/collab/media-pending-store", () => ({ rebindPendingMedia: vi.fn(async () => {}) }));
vi.mock("~/hooks/useToast", () => ({ pushToast: vi.fn() }));

const dir = "t1/inspections/insp1/photos/";
const ROOF = "_default:roof:covering";
const ATTIC = "_default:attic:framing";
const sections = [
    { id: "roof", title: "Roof", items: [{ id: "covering", label: "Covering" }] },
    { id: "attic", title: "Attic", items: [{ id: "framing", label: "Framing" }] },
];

function freshDoc(): Y.Doc {
    const doc = new Y.Doc();
    seedResultsDoc(doc, [{ findingKey: ROOF }, { findingKey: ATTIC }]);
    appendPhoto(doc, ROOF, { key: `${dir}m1.jpg` });
    return doc;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("InspectionPhotoPicker", () => {
    it("copies nothing when the destination defect row is gone", async () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal("fetch", fetchSpy);
        const onClose = vi.fn();
        const destination = { itemId: "framing", sectionId: "attic", unitId: null, defect: { kind: "custom" as const, id: "gone" }, tabs: {} };
        render(<InspectionPhotoPicker doc={freshDoc()} inspectionId="insp1" sections={sections} destination={destination} onClose={onClose} />);
        fireEvent.click(screen.getAllByRole("button", { pressed: false })[0]);
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Add 1/ })); });
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(onClose).toHaveBeenCalled();
    });

    it("shows a photo added to the inspection while it is open", () => {
        const doc = freshDoc();
        const destination = { itemId: "framing", sectionId: "attic", unitId: null, defect: null, tabs: {} };
        render(<InspectionPhotoPicker doc={doc} inspectionId="insp1" sections={sections} destination={destination} onClose={() => {}} />);
        expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(1);
        act(() => { appendPhoto(doc, ATTIC, { key: `${dir}m9.jpg` }); });
        expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(2);
    });
});
