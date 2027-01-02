// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { m } from "~/paraglide/messages";
import { KeyedItemEditor } from "./KeyedItemEditor";

// #163: moving to the next item (Next, or a search jump) must not carry a
// half-written custom defect along, where submitting it would file it on the
// wrong item. The screens render ItemEditor through KeyedItemEditor.
const base = {
  sectionTitle: "Roof",
  onRating: vi.fn(),
  onNotes: vi.fn(),
  onNotesBlur: vi.fn(),
  onAddCustomDefect: vi.fn(),
  initialTab: "defects" as const,
  result: {},
};
const tabs = { information: [], limitations: [], defects: [{ id: "d1", title: "Lifted shingle", comment: "At the ridge.", default: false }] };
const itemA = { id: "a", label: "Roof Covering", type: "rich" as const, tabs };
const itemB = { id: "b", label: "Flashing", type: "rich" as const, tabs };

function startDraft() {
  fireEvent.click(screen.getByText(m.editor_canned_add_custom()));
  fireEvent.change(screen.getByLabelText(m.editor_customdefect_title_aria()), { target: { value: "Cracked boot" } });
  expect(screen.getByDisplayValue("Cracked boot")).toBeTruthy();
}

describe("ItemEditor on moving to another item (#163)", () => {
  it.each([
    ["another item", "s1", itemB],
    ["the same item id in another section", "s2", itemA],
  ])("drops the custom defect draft on moving to %s", (_name, sectionId, item) => {
    const { rerender } = render(<KeyedItemEditor sectionId="s1" {...base} item={itemA} />);
    startDraft();

    rerender(<KeyedItemEditor sectionId={sectionId} {...base} item={item} />);

    expect(screen.queryByDisplayValue("Cracked boot")).toBeNull();
    expect(screen.queryByLabelText(m.editor_customdefect_title_aria())).toBeNull();
  });

  // The route is too large to mount here, so each screen is checked in its source.
  it.each(["../../routes/inspection-edit.tsx", "../template/PhoneFramePreview.tsx"])("%s renders the editor keyed", (path) => {
    const source = readFileSync(resolve(__dirname, path), "utf8");
    expect(source).toMatch(/<KeyedItemEditor\b/);
    expect(source).not.toMatch(/<ItemEditor\b/);
  });
});

// #267: a multi-unit inspection repeats the same section and item ids in every
// unit, so switching unit must start the editor clean as well.
describe("ItemEditor on switching unit (#267)", () => {
  it("drops the custom defect draft when the unit changes", () => {
    const { rerender } = render(<KeyedItemEditor sectionId="s1" unitId="u1" {...base} item={itemA} />);
    startDraft();

    rerender(<KeyedItemEditor sectionId="s1" unitId="u2" {...base} item={itemA} />);

    expect(screen.queryByDisplayValue("Cracked boot")).toBeNull();
    expect(screen.queryByLabelText(m.editor_customdefect_title_aria())).toBeNull();
  });

  it("the inspection editor passes the active unit", () => {
    const source = readFileSync(resolve(__dirname, "../../routes/inspection-edit.tsx"), "utf8");
    expect(source).toMatch(/<KeyedItemEditor\s+sectionId=\{[^}]*\}\s+unitId=\{activeUnitId\}/);
  });
});
