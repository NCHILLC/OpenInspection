// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { m } from "~/paraglide/messages";
import { ItemEditor } from "./ItemEditor";
import { itemEditorKey } from "./item-editor-key";

// #163: moving to the next item (Next, or a search jump) must not carry a
// half-written custom defect along, where submitting it would file it on the
// wrong item. The editor route renders ItemEditor with itemEditorKey.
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

describe("ItemEditor on moving to another item (#163)", () => {
  it("drops the custom defect draft started on the previous item", () => {
    const { rerender } = render(<ItemEditor key={itemEditorKey("s1", itemA.id)} {...base} item={itemA} />);
    fireEvent.click(screen.getByText(m.editor_canned_add_custom()));
    fireEvent.change(screen.getByLabelText(m.editor_customdefect_title_aria()), { target: { value: "Cracked boot" } });
    expect(screen.getByDisplayValue("Cracked boot")).toBeTruthy();

    rerender(<ItemEditor key={itemEditorKey("s1", itemB.id)} {...base} item={itemB} />);

    expect(screen.queryByDisplayValue("Cracked boot")).toBeNull();
    expect(screen.queryByLabelText(m.editor_customdefect_title_aria())).toBeNull();
  });

  it("keys the same item in another section apart", () => {
    expect(itemEditorKey("s1", "a")).not.toBe(itemEditorKey("s2", "a"));
  });
});
