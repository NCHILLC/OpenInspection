import { getIncludedSet, type ItemTabs } from "../editor-shared/item-tab-projections";

/** Count the same item and included-defect attachments the report can show, including queued photos. */
export function checklistPhotoCount(tabs: ItemTabs, result: Record<string, unknown>): number {
    const count = (value: unknown) => Array.isArray(value) ? value.length : 0;
    const included = getIncludedSet(tabs, result, "defects");
    const canned = (result.tabs as { defects?: Array<{ cannedId: string; photos?: unknown[] }> } | undefined)?.defects ?? [];
    const custom = (result.customComments as { defects?: Array<{ included?: boolean; photos?: unknown[] }> } | undefined)?.defects ?? [];
    return count(result.photos)
        + canned.reduce((n, d) => n + (included.has(d.cannedId) ? count(d.photos) : 0), 0)
        + custom.reduce((n, d) => n + (d.included !== false ? count(d.photos) : 0), 0);
}

/** The editor indexes a result by both item ID and finding key. Count each stored photo once. */
export function countInspectionPhotos(results: Record<string, Record<string, unknown>>): number {
    const keys = new Set<string>();
    function collect(photos: unknown) {
        if (!Array.isArray(photos)) return;
        for (const photo of photos) {
            const key = typeof photo === "string" ? photo : photo?.key;
            if (typeof key === "string" && key && photo?.mediaType !== "video") keys.add(key);
        }
    }

    for (const result of Object.values(results)) {
        collect(result?.photos);
        for (const tabs of [result?.tabs, result?.customComments]) {
            if (!tabs || typeof tabs !== "object") continue;
            for (const rows of Object.values(tabs)) {
                if (!Array.isArray(rows)) continue;
                for (const row of rows) {
                    if (row?.included !== false) collect(row?.photos);
                }
            }
        }
    }
    return keys.size;
}
