import { findingKey } from "../../../server/lib/finding-key";
import type { PhotoRecord } from "~/lib/collab/photo-destination";

type Section = { id: string; title: string; items?: Array<{ id: string; label?: string; name?: string }> };
type DefectRow = { photos?: PhotoRecord[] };

export interface InspectionPhotoGroup {
    sectionId: string;
    sectionTitle: string;
    itemId: string;
    itemLabel: string;
    photos: PhotoRecord[];
}

/**
 * Every photo on the inspection that can be copied, grouped by section and item in template
 * order: the item's own photos, then those on its defect rows, each stored key once.
 * Left out: videos, photos still uploading or with an edit still uploading (their files are
 * not all stored yet), and keys outside this inspection's photos folder, which the copy
 * endpoint refuses.
 */
export function inspectionPhotoGroups(
    results: Record<string, Record<string, unknown>>,
    sections: Section[],
    unitId: string | null,
    inspectionId: string,
): InspectionPhotoGroup[] {
    const folder = `/inspections/${inspectionId}/photos/`;
    const copyable = (p: PhotoRecord) =>
        !!p.key && p.key.includes(folder) && p.mediaType !== "video" && !p.pendingId && !p.pendingUpload;
    return sections.flatMap((section) => (section.items ?? []).flatMap((item) => {
        const result = results[findingKey(unitId, section.id, item.id)];
        if (!result) return [];
        const rows = (tab: unknown) => ((tab as { defects?: DefectRow[] } | undefined)?.defects ?? []);
        const all = [
            ...((result.photos as PhotoRecord[] | undefined) ?? []),
            ...[...rows(result.tabs), ...rows(result.customComments)].flatMap((row) => row.photos ?? []),
        ];
        const photos = all.filter((p, i) => copyable(p) && all.findIndex((q) => q.key === p.key) === i);
        return photos.length
            ? [{ sectionId: section.id, sectionTitle: section.title, itemId: item.id, itemLabel: item.label || item.name || item.id, photos }]
            : [];
    }));
}

/** The entry to add for a copy: the source's caption, crop and markup data, on the copy's own keys. */
export function copiedPhotoEntry(source: PhotoRecord, keys: { key: string; croppedKey?: string; annotatedKey?: string }): PhotoRecord {
    const { pendingId: _p, pendingUpload: _u, pendingKind: _k, croppedKey: _c, annotatedKey: _a, ...keep } = source;
    void _p; void _u; void _k; void _c; void _a;
    return {
        ...keep,
        key: keys.key,
        ...(keys.croppedKey ? { croppedKey: keys.croppedKey } : {}),
        ...(keys.annotatedKey ? { annotatedKey: keys.annotatedKey } : {}),
    };
}
