// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { m } from "~/paraglide/messages";
import { PhoneFramePreview } from "./PhoneFramePreview";
import type { TemplateItem } from "./types";

// #268: the preview must show the tab strip the inspector's phone shows. Since
// #164 an inspector always gets a Defects tab, even on an item whose template
// lists no defects, so the preview must offer it too.
const item = {
  id: "i1",
  label: "Roof Covering",
  type: "rich",
  tabs: { information: [{ id: "n1", title: "Asphalt shingles", comment: "Asphalt shingles." }], limitations: [], defects: [] },
} as unknown as TemplateItem;

describe("PhoneFramePreview tab strip (#268)", () => {
  it("shows a Defects tab on an item with no prebuilt defects, opened like the inspector's phone", () => {
    render(<PhoneFramePreview selectedItem={item} sectionTitle="Roof" ratingLevels={[]} />);
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent ?? "");
    expect(tabs.some((t) => t.includes(m.editor_item_tab_defects()))).toBe(true);
    const selected = screen.getAllByRole("tab").filter((t) => t.getAttribute("aria-selected") === "true");
    expect(selected.map((t) => t.textContent)).toEqual([expect.stringContaining(m.editor_item_tab_defects())]);
  });
});
