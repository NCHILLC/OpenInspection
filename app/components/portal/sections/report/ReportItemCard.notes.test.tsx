// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { ReportItemCard } from "./ReportItemCard";
import type { ReportItem } from "./types";

// #211: the client's web report showed neither an item's Information entries
// nor Limitations on an item rated Inspected, though the server sends both.

function item(overrides: Partial<ReportItem>): ReportItem {
  return {
    id: "item1", label: "Water heater", rating: null, ratingColor: "#000", ratingLabel: null,
    severityBucket: null, notes: null, photos: [],
    resolvedTabs: {
      defects: [],
      information: [
        { title: "Type", included: true, selectedChoices: ["Gas"], effectiveComment: "Located in the garage." },
        { title: "Left out", included: false, effectiveComment: "Not chosen." },
      ],
      limitations: [{ title: "Access", included: true, effectiveComment: "Stored items blocked the view." }],
    },
    ...overrides,
  } as ReportItem;
}

const props = {
  showEstimates: false, showPhotos: false, mediaVisible: () => false, renderMediaTile: () => null,
  selectedForRepair: false, onToggleRepairItem: () => {},
};

describe("ReportItemCard Information and Limitations (#211)", () => {
  it("prints included Information and the Limitations of an inspected item", () => {
    const { container, queryByText } = render(<ReportItemCard item={item({})} {...props} />);
    const text = container.textContent ?? "";
    expect(text).toContain("Type: Gas. Located in the garage.");
    expect(text).toContain("Access: Stored items blocked the view.");
    expect(queryByText(/Not chosen/)).toBeNull();
  });

  it("does not repeat Limitations on a Not Inspected item, where they are its reason", () => {
    const { container } = render(
      <ReportItemCard item={item({ naKind: "not_inspected", notInspectedReason: "Access" } as Partial<ReportItem>)} {...props} />,
    );
    expect(container.textContent).not.toContain("Stored items blocked the view.");
  });
});
