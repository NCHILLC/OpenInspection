/**
 * #212: every flag that lights an item or section can be found inside the item.
 * A switched-off comment keeps its flag but does not light anything, and a flag
 * on a tab that is not open shows on that tab's button (`tabHasFlag`).
 */
import { describe, it, expect } from "vitest";
import { hasFlaggedComment, tabHasFlag } from "./item-tab-projections";

describe("flag visibility (#212)", () => {
    it("a flagged comment that was switched off lights neither the item nor its tab", () => {
        const result = { tabs: { defects: [{ cannedId: "a", included: false, flagged: true }] } };
        expect(hasFlaggedComment(result)).toBe(false);
        expect(tabHasFlag(result, "defects")).toBe(false);
    });

    it("a flag on the Information tab lights the item and that tab, not Defects", () => {
        const result = { tabs: { information: [{ cannedId: "a", included: true, flagged: true }], defects: [] } };
        expect(hasFlaggedComment(result)).toBe(true);
        expect(tabHasFlag(result, "information")).toBe(true);
        expect(tabHasFlag(result, "defects")).toBe(false);
    });

    it("a template-default comment flagged with no stored included value still counts", () => {
        expect(hasFlaggedComment({ tabs: { limitations: [{ cannedId: "a", flagged: true }] } })).toBe(true);
    });

    it("a flagged custom defect counts on Defects unless switched off", () => {
        expect(tabHasFlag({ customComments: { defects: [{ id: "c", flagged: true }] } }, "defects")).toBe(true);
        expect(hasFlaggedComment({ customComments: { defects: [{ id: "c", flagged: true, included: false }] } })).toBe(false);
    });
});
