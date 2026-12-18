// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { useEditorUrlNav } from "./useEditorUrlNav";

const sections = [
  { id: "s1", title: "Roof", items: [{ id: "i1", label: "Covering" }, { id: "i2", label: "Flashing" }] },
  { id: "s2", title: "Grounds", items: [{ id: "i3", label: "Grading" }] },
];

function setup(entry: string) {
  let api: ReturnType<typeof useEditorUrlNav> | null = null;
  let search = "";
  function Probe() {
    search = useLocation().search;
    api = useEditorUrlNav({
      enabled: true, sections: sections as never, currentSectionIdx: 0, activeItemId: null,
      setCurrentSectionIdx: vi.fn(), setActiveItemId: vi.fn(), isRated: () => false,
    } as never);
    return null;
  }
  const router = createMemoryRouter([{ path: "/edit", element: <Probe /> }, { path: "/inspections", element: null }], { initialEntries: [entry] });
  renderHook(() => null, { wrapper: () => <RouterProvider router={router} /> });
  return { nav: () => api!, search: () => search, path: () => router.state.location.pathname };
}

describe("useEditorUrlNav — the on-screen Back", () => {
  it("goes from an item to its section's item list, even after moving item to item", () => {
    const t = setup("/edit?section=s1");
    act(() => t.nav().goToItem("i1"));
    act(() => t.nav().goToItem("i2"));
    act(() => t.nav().goUp());
    expect(t.search()).toBe("?section=s1");
  });

  it("goes from a section's item list to the section list, then out of the editor", () => {
    const t = setup("/edit?section=s1&item=i2");
    act(() => t.nav().goUp());
    act(() => t.nav().goUp());
    expect(t.search()).toBe("");
    act(() => t.nav().goUp());
    expect(t.path()).toBe("/inspections");
  });
});
