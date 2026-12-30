import { m } from "~/paraglide/messages";
import { sectionsForFilter } from "~/lib/report-helpers";
import { ReportDefectCard, type ReportDefectCardProps } from "./ReportDefectCard";
import type { ReportSection } from "./types";

// G.S. 143-151.58(a1), English record only. Keep the statutory wording verbatim.
export const NC_SUMMARY_DEFAULT_STATEMENT =
  "This summary page is not the entire report. The complete report may include additional information of interest or concern to you. It is strongly recommended that you promptly read the complete report. For information regarding the negotiability of any item in this report under the real estate purchase contract, contact your North Carolina real estate agent or an attorney.";

export function isNorthCarolina(state: string | null | undefined, address: string) {
  if (state?.trim()) return /^(NC|North Carolina)$/i.test(state.trim());
  // Older inspections can have just the formatted address.
  return /(?:^|,\s*|\s+)(?:NC|North Carolina)(?:\s+\d{5}(?:-\d{4})?)?(?:,\s*(?:USA|United States))?$/i.test(address.trim());
}

function priority(category?: string) {
  const label = category?.replace(/\s/g, "").toLowerCase();
  if (label === "safety/major" || label === "safety") return 0;
  return label === "recommendation" ? 1 : 2;
}

type Props = Omit<ReportDefectCardProps, "item"> & {
  sections: ReportSection[];
  notice: boolean;
  standalone: boolean;
};

export function ResidentialSummary({ sections, notice, standalone, ...media }: Props) {
  // Sort findings, not items. A single item can contribute to both groups.
  const findings = sectionsForFilter(sections, "summary").flatMap(section =>
    section.items.flatMap(item => (item.resolvedTabs?.defects ?? []).map(defect => ({ section, item, defect })))
  ).sort((a, b) => priority(a.defect.effectiveCategory) - priority(b.defect.effectiveCategory));

  return (
    <section data-residential-summary className={standalone ? "mb-8" : "mb-8 print:break-after-page"}>
      <header className="mb-5 print:mb-3 print:break-after-avoid">
        <h2 className="text-2xl font-bold text-ih-fg-1">{m.report_view_filter_summary()} ({findings.length})</h2>
        {notice && (
          <p lang="en" className="mt-3 border-l-4 border-ih-primary pl-4 text-sm leading-relaxed text-ih-fg-1">
            {NC_SUMMARY_DEFAULT_STATEMENT}
          </p>
        )}
      </header>
      {findings.map(({ section, item, defect }) => (
        <div key={JSON.stringify([section.id, item.id, defect.id])} className="mb-5 print:mb-2 print:break-inside-avoid print:[&>div]:mt-1">
          <h3 className="text-sm font-semibold text-ih-fg-2 print:break-after-avoid">{section.title} / {item.label}</h3>
          <ReportDefectCard {...media} item={{ ...item, resolvedTabs: { defects: [defect] } }} />
        </div>
      ))}
    </section>
  );
}
