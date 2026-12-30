// @vitest-environment happy-dom
import { render } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { EMPTY_BRAND } from "~/lib/brand";
import { ReportView, reportViewProps } from "../ReportView";
import { isNorthCarolina, NC_SUMMARY_DEFAULT_STATEMENT } from "./ResidentialSummary";
import type { ReportLoaderResult, ReportSection } from "./types";

function finding(title: string, effectiveCategory: string, drivesSummary = true) {
  return { id: title, title, effectiveComment: title + " details", effectiveCategory, included: true, drivesSummary };
}

const item = {
  id: "a", label: "Roof covering", rating: "D", ratingLabel: "Defect", ratingColor: "#000",
  severityBucket: "significant", photos: [], notes: "Body notes",
  resolvedTabs: {
    defects: [
      finding("Loose shingle", "Recommendation"), finding("Routine cleaning", "Maintenance", false),
      { ...finding("Not selected", "Safety/Major"), included: false },
      finding("Loose coping", "Safety/Major"), finding("Other finding", "Custom"),
    ],
    information: [{ id: "info", title: "Material", included: true, effectiveComment: "Asphalt" }],
    limitations: [{ id: "limit", title: "Access", included: true, effectiveComment: "Limited visibility" }],
  },
};
const sections: ReportSection[] = [
  { id: "roof", title: "Roof", items: [item] },
  { id: "power", title: "Electrical", items: [{ ...item, id: "b", label: "Panel", resolvedTabs: {
    defects: [finding("Loose cover", "Recommendation"), { ...finding("Exposed wiring", "Safety / Major"), isCustom: true }],
  } }] },
];

function view(overrides: Partial<ReportLoaderResult> = {}) {
  const props = reportViewProps({
    inspectionId: "sample", propertyState: "NC", brand: EMPTY_BRAND, sections,
    initialFilter: "summary", printMode: true, ...overrides,
  } as ReportLoaderResult);
  const Stub = createRoutesStub([{ path: "/", Component: () => <ReportView {...props} /> }]);
  return render(<Stub initialEntries={["/"]} />).container;
}

describe("Residential summary (#260)", () => {
  it("orders individual findings stably and keeps notes and excluded findings out", () => {
    const page = view();
    const text = page.textContent ?? "";
    expect(text).toContain(NC_SUMMARY_DEFAULT_STATEMENT);
    expect(text).toMatch(/Loose coping.*Exposed wiring.*Loose shingle.*Loose cover.*Other finding/s);
    expect(text).not.toMatch(/Body notes|Limited visibility|Asphalt|Routine cleaning|Not selected/);
    expect(page.querySelectorAll("[data-residential-summary] h3")).toHaveLength(5);
    expect(page.querySelector("[data-report-item]")).toBeNull();
  });

  it("keeps the body complete after the NC summary and prints the statement once", () => {
    const page = view({ initialFilter: "all" });
    const summary = page.querySelector("[data-residential-summary]");
    expect(summary?.textContent).toContain(NC_SUMMARY_DEFAULT_STATEMENT);
    expect(summary?.textContent).not.toMatch(/Asphalt|Limited visibility|Routine cleaning/);
    expect(page.textContent?.split(NC_SUMMARY_DEFAULT_STATEMENT)).toHaveLength(2);
    for (const text of ["Asphalt", "Limited visibility", "Routine cleaning", "Body notes"]) {
      expect(page.textContent).toContain(text);
    }
  });

  it("uses the property state, falling back to a formatted address only when missing", () => {
    expect(isNorthCarolina("SC", "Example, NC")).toBe(false);
    expect(isNorthCarolina(null, "Example, NC 28000-1234")).toBe(true);
    expect(isNorthCarolina("North Carolina", "")).toBe(true);
    expect(isNorthCarolina(null, "Example, SC")).toBe(false);
    expect(view({ propertyState: "SC" }).textContent).not.toContain(NC_SUMMARY_DEFAULT_STATEMENT);
    expect(view({ reportTier: "light_commercial" }).querySelector("[data-residential-summary]")).toBeNull();
    expect(view({ sections: [] }).textContent).toContain(NC_SUMMARY_DEFAULT_STATEMENT);
  });
});
