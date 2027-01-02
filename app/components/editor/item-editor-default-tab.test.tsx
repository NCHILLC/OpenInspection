// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { m } from "~/paraglide/messages";
import { ItemEditor } from "./ItemEditor";
import { resolveTab, shownTabIds } from "./item-editor-tabs";

// #164: an item opened on a tab it does not have showed that tab's panel under
// no selected tab, and the Defects tab was missing from items whose template
// lists no defects, so a library or custom defect could not be added there.
const base = { sectionTitle: "Roof", onRating: vi.fn(), onNotes: vi.fn(), onNotesBlur: vi.fn(), result: {} };
const info = [{ id: "n1", title: "Asphalt shingles", comment: "Asphalt shingles." }];
const defect = [{ id: "d1", title: "Lifted shingle", comment: "At the ridge.", default: false }];
const item = (tabs: Record<string, unknown[]>) => ({ id: "i1", label: "Roof Covering", type: "rich" as const, tabs });
const selected = () => screen.getAllByRole("tab").filter((t) => t.getAttribute("aria-selected") === "true").map((t) => t.textContent);

describe("ItemEditor's opening tab (#164)", () => {
  it("offers Defects on an item with no prebuilt defects, when a defect can be added", () => {
    render(<ItemEditor {...base} onAddCustomDefect={vi.fn()} initialTab="defects" item={item({ information: info, limitations: [], defects: [] })} />);
    expect(selected()).toEqual([expect.stringContaining(m.editor_item_tab_defects())]);
    expect(screen.getByText(m.editor_canned_add_custom())).toBeTruthy();
  });

  it("opens on the first tab it has when the one asked for is missing", () => {
    render(<ItemEditor {...base} initialTab="information" item={item({ information: [], limitations: [], defects: defect })} />);
    expect(selected()).toEqual([expect.stringContaining(m.editor_item_tab_defects())]);
    expect(screen.getByText(/Lifted shingle/)).toBeTruthy();
  });

  it("without a way to add a defect, falls back to Info rather than an empty Defects panel", () => {
    render(<ItemEditor {...base} initialTab="defects" item={item({ information: info, limitations: [], defects: [] })} />);
    expect(selected()).toEqual([expect.stringContaining(m.editor_item_tab_information())]);
    expect(screen.getAllByText(/Asphalt shingles/).length).toBeGreaterThan(0);
  });

  const search = (q: string) => fireEvent.change(screen.getByRole("textbox", { name: m.editor_canned_search_aria() }), { target: { value: q } });

  it("searches the library on a Defects tab it fell back to", async () => {
    const onSearchLibrary = vi.fn().mockResolvedValue([]);
    render(<ItemEditor {...base} onSearchLibrary={onSearchLibrary} initialTab="information" item={item({ information: [], limitations: [], defects: defect })} />);
    search("water");
    await waitFor(() => expect(onSearchLibrary).toHaveBeenCalledWith("water"));
  });

  it("has a library search box on an item with no prebuilt defects", async () => {
    const onSearchLibrary = vi.fn().mockResolvedValue([{ id: "l1", text: "Water stain at the ceiling.", severity: "significant" }]);
    render(<ItemEditor {...base} onAddCustomDefect={vi.fn()} onSearchLibrary={onSearchLibrary} initialTab="defects" item={item({ information: info, limitations: [], defects: [] })} />);
    search("water");
    expect(await screen.findByText("Water stain at the ceiling.")).toBeTruthy();
  });

  it("keeps the tab asked for when the item has it", () => {
    expect(resolveTab("limitations", [{ id: "information" }, { id: "limitations" }])).toBe("limitations");
    expect(shownTabIds({ information: [], limitations: [], defects: [] }, false)).toEqual([]);
  });
});
