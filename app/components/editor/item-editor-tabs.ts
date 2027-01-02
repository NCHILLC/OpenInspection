import { CANNED_TAB_IDS, type CannedTabId } from "../editor-shared/canned-comment-types";

/**
 * The canned tabs an item shows: each tab with entries, and Defects whenever the inspector can add a
 * defect, because the whole-library search and the custom defect live there (owner, 2026-12-29: always
 * show Defects). Hidden, an item with no prebuilt defects could not take one, and a phone, which opens
 * on Defects, showed that panel under no tab, with no way back once another tab was picked (#164).
 */
export function shownTabIds(tabs: Partial<Record<CannedTabId, readonly unknown[]>>, canAddDefect: boolean): CannedTabId[] {
    return CANNED_TAB_IDS.filter((id) => (tabs[id]?.length ?? 0) > 0 || (id === "defects" && canAddDefect));
}

/** The tab to show: the one asked for when the strip has it, else the strip's first, in the strip's order. */
export function resolveTab(requested: CannedTabId, strip: readonly { id: CannedTabId }[]): CannedTabId {
    return strip.some((t) => t.id === requested) ? requested : (strip[0]?.id ?? requested);
}
