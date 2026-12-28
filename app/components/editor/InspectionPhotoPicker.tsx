import { useEffect, useMemo, useState } from "react";
import type * as Y from "yjs";
import { bindResultMap, readResultMap } from "~/lib/collab/results-binding";
import { addPhotoEntries, photoIdentity, type PhotoRecord } from "~/lib/collab/photo-destination";
import { resolvePhotoDisplayKey } from "~/components/media-studio/photo-display-key";
import { pushToast } from "~/hooks/useToast";
import { noteUnauthorized } from "~/lib/session-lapse";
import { m } from "~/paraglide/messages";
import { findingKey } from "../../../server/lib/finding-key";
import type { ItemTabs } from "../editor-shared/item-tab-projections";
import { prepareDefectPhotoMove } from "./defect-photo-move-targets";
import { copiedPhotoEntry, inspectionPhotoGroups } from "./inspection-photo-groups";

/** Where the picked photos go: an item, or one of its defect rows. */
export interface PhotoReuseDestination {
    itemId: string;
    sectionId: string;
    unitId: string | null;
    defect: { kind: "canned" | "custom"; id: string } | null;
    tabs: ItemTabs;
}

/** The destination for the item the chooser was opened on, with its template tabs (a canned defect row may need seeding). */
export function photoReuseDestination(
    sections: Array<{ id: string; items?: Array<{ id: string; tabs?: unknown }> }>,
    itemId: string,
    sectionId: string | undefined,
    unitId: string | null,
    defect: PhotoReuseDestination["defect"],
): PhotoReuseDestination | null {
    const item = sections.find((s) => s.id === sectionId)?.items?.find((it) => it.id === itemId);
    return sectionId && item ? { itemId, sectionId, unitId, defect, tabs: (item.tabs ?? {}) as ItemTabs } : null;
}

interface Props {
    doc: Y.Doc;
    inspectionId: string;
    sections: Array<{ id: string; title: string; items?: Array<{ id: string; label?: string; name?: string }> }>;
    destination: PhotoReuseDestination;
    onClose: () => void;
}

/** Copy each picked photo's files on the server; a photo whose copy fails is left out and counted. */
async function copyPhotos(inspectionId: string, picked: PhotoRecord[]): Promise<{ copies: PhotoRecord[]; failed: number }> {
    const copies: PhotoRecord[] = [];
    let failed = 0;
    for (const photo of picked) {
        try {
            const res = await fetch(`/api/inspections/${inspectionId}/photos/copy`, {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ key: photo.key, croppedKey: photo.croppedKey, annotatedKey: photo.annotatedKey }),
            });
            noteUnauthorized(res);
            const body = (await res.json().catch(() => null)) as { data?: { key?: string; croppedKey?: string; annotatedKey?: string } } | null;
            if (!res.ok || !body?.data?.key) { failed++; continue; }
            copies.push(copiedPhotoEntry(photo, { ...body.data, key: body.data.key }));
        } catch {
            failed++;
        }
    }
    return { copies, failed };
}

/**
 * "From this inspection": every photo already on the inspection, grouped by section and
 * item. The picked ones are added to the destination as copies with their own stored
 * files, so the original stays where it was and deleting either never removes the other.
 */
export function InspectionPhotoPicker({ doc, inspectionId, sections, destination, onClose }: Props) {
    // The doc object keeps its identity across edits: follow its results so new or moved photos show.
    const [results, setResults] = useState(() => readResultMap(doc));
    useEffect(() => {
        setResults(readResultMap(doc));
        return bindResultMap(doc, setResults);
    }, [doc]);
    const groups = useMemo(
        () => inspectionPhotoGroups(results, sections, destination.unitId, inspectionId),
        [results, sections, destination.unitId, inspectionId],
    );
    const [picked, setPicked] = useState<PhotoRecord[]>([]);
    const [busy, setBusy] = useState(false);
    const isPicked = (p: PhotoRecord) => picked.some((q) => q.key === p.key);
    const toggle = (p: PhotoRecord) => setPicked((cur) => (isPicked(p) ? cur.filter((q) => q.key !== p.key) : [...cur, p]));

    const add = async () => {
        const { itemId, sectionId, unitId, defect, tabs } = destination;
        const fk = findingKey(unitId, sectionId, itemId);
        // Check the destination before copying, so a refused one leaves no copied files behind.
        if (defect && !prepareDefectPhotoMove(doc, fk, defect, tabs)) {
            pushToast({ message: m.editor_photoreuse_defect_gone(), variant: "error", durationMs: 8000 });
            onClose();
            return;
        }
        setBusy(true);
        const { copies, failed } = await copyPhotos(inspectionId, picked);
        const added = addPhotoEntries(doc, { findingKey: fk, ...(defect ? { defectTarget: defect } : {}) }, copies) ? copies.length : 0;
        setBusy(false);
        if (added) pushToast({ message: m.editor_photoreuse_added({ count: added }), variant: "success", durationMs: 3000 });
        if (failed || added < copies.length) pushToast({ message: m.editor_photoreuse_failed(), variant: "error", durationMs: 8000 });
        onClose();
    };

    return (
        <div className="fixed inset-0 z-50 flex flex-col bg-ih-bg-card" role="dialog" aria-modal="true" aria-label={m.editor_photoreuse_title()}>
            <div className="flex items-center gap-2 border-b border-ih-border px-4 py-3">
                <h2 className="flex-1 text-[16px] font-bold text-ih-fg-1">{m.editor_photoreuse_title()}</h2>
                <button type="button" onClick={onClose} className="min-h-[44px] px-3 text-[16px] font-bold text-ih-fg-2">
                    {m.common_close()}
                </button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 pb-4">
                <p className="py-3 text-[14px] text-ih-fg-3">{groups.length ? m.editor_photoreuse_hint() : m.editor_photoreuse_empty()}</p>
                {groups.map((g, gi) => (
                    <section key={`${g.sectionId}:${g.itemId}`} className="mb-4">
                        {g.sectionId !== groups[gi - 1]?.sectionId && (
                            <h3 className="sticky top-0 bg-ih-bg-card py-2 text-[14px] font-bold uppercase tracking-[0.08em] text-ih-fg-3">{g.sectionTitle}</h3>
                        )}
                        <p className="mb-2 text-[15px] font-bold text-ih-fg-1">{g.itemLabel}</p>
                        <div className="grid grid-cols-3 gap-2">
                            {g.photos.map((p, i) => (
                                <button
                                    key={photoIdentity(p)}
                                    type="button"
                                    aria-pressed={isPicked(p)}
                                    aria-label={m.editor_photoreuse_select_photo({ number: i + 1, item: g.itemLabel })}
                                    onClick={() => toggle(p)}
                                    className={`relative aspect-square overflow-hidden rounded-md border-2 ${isPicked(p) ? "border-ih-primary" : "border-transparent"}`}
                                >
                                    <img
                                        src={`/api/inspections/${inspectionId}/photo?key=${encodeURIComponent(resolvePhotoDisplayKey(p as { key: string }))}&w=320`}
                                        alt=""
                                        loading="lazy"
                                        className="h-full w-full object-cover"
                                    />
                                    {isPicked(p) && (
                                        <span className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-ih-primary text-[14px] font-bold text-ih-primary-fg">
                                            {picked.findIndex((q) => q.key === p.key) + 1}
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>
                    </section>
                ))}
            </div>
            <div className="border-t border-ih-border p-4">
                <button
                    type="button"
                    disabled={!picked.length || busy}
                    onClick={() => void add()}
                    className="min-h-[48px] w-full rounded-xl bg-ih-primary text-[16px] font-bold text-ih-primary-fg disabled:opacity-40"
                >
                    {m.editor_photoreuse_add({ count: picked.length })}
                </button>
            </div>
        </div>
    );
}
