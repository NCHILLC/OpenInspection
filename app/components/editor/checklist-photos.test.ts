import { expect, it } from "vitest";
import { countInspectionPhotos } from "./checklist-photos";

it("counts a stored photo once across result aliases and reused keys", () => {
    const item = { photos: [{ key: "roof" }] };
    expect(countInspectionPhotos({ roof: item, "_default:s:roof": item })).toBe(1);
    expect(countInspectionPhotos({ roof: item, attic: { photos: ["roof", "attic"] } })).toBe(2);
});

it("includes selected canned and custom comment photos without counting videos or removed selections", () => {
    const item = {
        photos: ["item", { key: "clip", mediaType: "video" }, { pendingId: "queued" }, null],
        tabs: {
            defects: [{ included: true, photos: ["item", { key: "defect" }] }],
            information: [{ included: true, photos: ["info"] }],
            limitations: [{ included: false, photos: ["off"] }],
        },
        customComments: {
            defects: [{ photos: [{ key: "custom" }] }, { included: false, photos: ["removed"] }],
            limitations: [{ included: true, photos: ["limit"] }],
        },
    };
    expect(countInspectionPhotos({ a: item, b: item })).toBe(5);
});
