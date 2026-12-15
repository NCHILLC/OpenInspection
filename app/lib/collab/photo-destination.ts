import * as Y from 'yjs';
import { rebindPendingMedia } from './media-pending-store';
import { appendPhoto as docAppendPhoto } from '../../../server/lib/collab/results-doc';
import type { PhotoEntry } from '../../../server/lib/collab/results-doc.types';

export type PhotoDestination = {
    itemId: string;
    sectionId?: string;
    unitId?: string | null;
    kind?: 'item';
} | {
    kind: 'defect';
    itemId: string;
    sectionId: string;
    unitId: string | null;
    defect: { kind: 'canned' | 'custom'; id: string };
};
export type PhotoMoveTarget = PhotoDestination & { label: string };
export type PhotoRecord = { key: string; pendingId?: string } & Record<string, unknown>;
export type PhotoAddress = { findingKey: string; defectTarget?: { kind: 'canned' | 'custom'; id: string } };
export const photoIdentity = (p: { key: string; pendingId?: string }): string => p.pendingId || p.key;
export const destinationIdentity = (t: PhotoDestination): string =>
    JSON.stringify([t.unitId ?? null, t.sectionId, t.itemId, t.kind === 'defect' ? t.defect : null]);

function bucket(doc: Y.Doc, at: PhotoAddress): Y.Map<unknown> | undefined {
    const item = doc.getMap<Y.Map<unknown>>('results').get(at.findingKey);
    if (!item || !at.defectTarget) return item;
    const ref = at.defectTarget;
    const tabs = item.get(ref.kind === 'canned' ? 'tabs' : 'customComments') as Y.Map<unknown>;
    const rows = tabs?.get('defects') as Y.Array<Y.Map<unknown>>;
    return rows?.toArray().find(r => r.get(ref.kind === 'canned' ? 'cannedId' : 'id') === ref.id);
}
function destinationExists(doc: Y.Doc, at: PhotoAddress, requireIncluded = false): boolean {
    const row = bucket(doc, at);
    return !!row && (!at.defectTarget || !requireIncluded || row.get('included') === true);
}
export function photosAt(doc: Y.Doc, at: PhotoAddress): PhotoRecord[] {
    const value = bucket(doc, at)?.get('photos');
    return value instanceof Y.Array ? value.toJSON() as PhotoRecord[] : (value as PhotoRecord[] | undefined) ?? [];
}
function writePhotos(doc: Y.Doc, at: PhotoAddress, next: PhotoRecord[]): void {
    const row = bucket(doc, at);
    if (!row) return;
    if (at.defectTarget) { row.set('photos', next); return; }
    const arr = row.get('photos') as Y.Array<Y.Map<unknown>>;
    // Preserve existing Y.Maps so unrelated concurrent edits keep their identity.
    for (let i = arr.length - 1; i >= 0; i--) {
        const id = photoIdentity(arr.get(i).toJSON() as PhotoRecord);
        if (!next.some(p => photoIdentity(p) === id)) arr.delete(i, 1);
    }
    next.forEach((p, i) => {
        if (arr.toArray().some(v => photoIdentity(v.toJSON() as PhotoRecord) === photoIdentity(p))) return;
        const el = new Y.Map<unknown>();
        Object.entries(p).forEach(([k, v]) => el.set(k, v));
        arr.insert(Math.min(i, arr.length), [el]);
    });
}

/** Locate by pending identity in the live doc, including after a move in another tab. */
export function pendingPhotoAddress(doc: Y.Doc, pendingId: string): PhotoAddress | undefined {
    for (const [findingKey, item] of doc.getMap<Y.Map<unknown>>('results')) {
        const at = { findingKey };
        if (photosAt(doc, at).some(p => p.pendingId === pendingId)) return at;
        for (const kind of ['canned', 'custom'] as const) {
            const tabs = item.get(kind === 'canned' ? 'tabs' : 'customComments') as Y.Map<unknown>;
            const rows = tabs?.get('defects') as Y.Array<Y.Map<unknown>>;
            for (const row of rows?.toArray() ?? []) {
                const id = row.get(kind === 'canned' ? 'cannedId' : 'id') as string;
                const dest = { findingKey, defectTarget: { kind, id } };
                if (photosAt(doc, dest).some(p => p.pendingId === pendingId)) return dest;
            }
        }
    }
}

/** Rewrite one pending entry wherever it is (item or defect row); `edit` null removes it. */
function editPendingEntry(doc: Y.Doc, pendingId: string, edit: ((p: PhotoRecord) => PhotoRecord) | null): boolean {
    const at = pendingPhotoAddress(doc, pendingId);
    const row = at && bucket(doc, at);
    if (!at || !row) return false;
    doc.transact(() => {
        if (at.defectTarget) {
            const photos = photosAt(doc, at);
            row.set('photos', edit
                ? photos.map(p => (p.pendingId === pendingId ? edit(p) : p))
                : photos.filter(p => p.pendingId !== pendingId));
            return;
        }
        const arr = row.get('photos') as Y.Array<Y.Map<unknown>>;
        const i = arr.toArray().findIndex(el => el.get('pendingId') === pendingId);
        if (i < 0) return;
        if (!edit) { arr.delete(i, 1); return; }
        const next = edit(arr.get(i).toJSON() as PhotoRecord);
        Object.entries(next).forEach(([k, v]) => arr.get(i).set(k, v));
    });
    return true;
}

/** Show on the photo that the server refused its upload. */
export function markPendingUploadRefused(doc: Y.Doc, pendingId: string, reason: 'too_large' | 'refused'): boolean {
    const at = pendingPhotoAddress(doc, pendingId);
    if (at && photosAt(doc, at).some(p => p.pendingId === pendingId && p.uploadRefused === reason)) return true;
    return editPendingEntry(doc, pendingId, p => ({ ...p, uploadRefused: reason }));
}

/** Remove a photo that is still uploading or was refused, wherever it sits. */
export function removePendingPhotoEntry(doc: Y.Doc, pendingId: string): boolean {
    return editPendingEntry(doc, pendingId, null);
}

type CompletedUpload = { key?: string; croppedKey?: string; annotatedKey?: string };
const completed = new WeakMap<Y.Doc, Map<string, CompletedUpload>>();
export function rememberPendingMediaUpload(doc: Y.Doc, pendingId: string, result: CompletedUpload): void {
    let keys = completed.get(doc);
    if (!keys) { keys = new Map(); completed.set(doc, keys); }
    keys.set(pendingId, result);
}

/** Move complete entries in one collaboration transaction. Undo reads live entries. */
export function movePhotoEntries(doc: Y.Doc, from: PhotoAddress, to: PhotoAddress,
    selected: PhotoRecord[]): (() => void) | undefined {
    if (JSON.stringify(from) === JSON.stringify(to)) return;
    if (!destinationExists(doc, from) || !destinationExists(doc, to, true)) return;
    const source = photosAt(doc, from);
    const destinationIds = new Set(photosAt(doc, to).map(photoIdentity));
    const ids = new Set(selected.map(photoIdentity).filter(id => id && !destinationIds.has(id)));
    const moved = source.map((entry, index) => ({ entry, index })).filter(v => ids.has(photoIdentity(v.entry)));
    if (!moved.length) return;
    const transfer = (src: PhotoAddress, dst: PhotoAddress, entries: Array<{ entry: PhotoRecord; index: number }>) => {
        const remaining = photosAt(doc, src);
        const target = [...photosAt(doc, dst)];
        entries = entries.filter(v => !target.some(p => photoIdentity(p) === photoIdentity(v.entry)));
        for (const { entry, index } of entries) {
            if (!target.some(p => photoIdentity(p) === photoIdentity(entry))) target.splice(Math.min(index, target.length), 0, entry);
        }
        writePhotos(doc, dst, target);
        writePhotos(doc, src, remaining.filter(p => !entries.some(v => photoIdentity(v.entry) === photoIdentity(p))));
        for (const { entry } of entries) if (entry.pendingId) void rebindPendingMedia(entry.pendingId, dst).catch(() => {});
    };
    doc.transact(() => transfer(from, to, moved.map(v => ({ ...v, index: photosAt(doc, to).length + v.index }))));
    let undone = false;
    return () => {
        if (undone || !destinationExists(doc, from)) return;
        undone = true;
        const current = photosAt(doc, to);
        const restore = moved.flatMap(v => {
            // Upload completion changes the key and clears pendingId; the drain
            // remembers the resolved key so Undo reads the latest full entry.
            const entry = current.find(p => photoIdentity(p) === photoIdentity(v.entry) || (v.entry.pendingId && p.key === (completed.get(doc)?.get(v.entry.pendingId)?.key || v.entry.key) && !!p.key));
            if (entry) return [{ entry, index: v.index }];
            // Removing the destination defect must not make Undo discard the photo.
            if (!destinationExists(doc, to)) {
                const result = v.entry.pendingId ? completed.get(doc)?.get(v.entry.pendingId) : undefined;
                if (!result) return [v];
                const { pendingId: _id, pendingUpload: _u, pendingKind: _k, ...keep } = v.entry;
                void _id; void _u; void _k;
                return [{ entry: { ...keep, ...result }, index: v.index }];
            }
            return [];
        });
        doc.transact(() => transfer(to, from, restore));
    };
}

/**
 * Add photo copies to an item or an included defect row in one transaction. Each entry
 * must already carry keys of its own (see `copyPhotoFiles` on the server), so removing it
 * later, by key within this one place, cannot reach the photo it was copied from.
 * An item that has no results yet is seeded; a defect row must exist and be included.
 */
export function addPhotoEntries(doc: Y.Doc, to: PhotoAddress, entries: PhotoRecord[]): boolean {
    if (!entries.length) return false;
    if (!to.defectTarget) {
        doc.transact(() => entries.forEach(entry => docAppendPhoto(doc, to.findingKey, entry as PhotoEntry)));
        return true;
    }
    if (!destinationExists(doc, to, true)) return false;
    doc.transact(() => {
        const current = photosAt(doc, to);
        writePhotos(doc, to, [...current, ...entries.filter(e => !current.some(p => p.key === e.key))]);
    });
    return true;
}

/** Every photo still uploading, in the doc or in `shown`: edits waiting for the first sync are only in `shown`. */
export function pendingPhotoIds(doc: Y.Doc, shown: Record<string, Record<string, unknown>> = {}): Set<string> {
    const ids = new Set<string>();
    const saved = [...doc.getMap<Y.Map<unknown>>('results').values()].map(item => item.toJSON() as Record<string, unknown>);
    for (const raw of [...saved, ...Object.values(shown)]) {
        const gather = (photos: PhotoRecord[]) => photos.forEach(p => { if (p.pendingId) ids.add(p.pendingId); });
        gather((raw.photos as PhotoRecord[]) ?? []);
        for (const key of ['tabs', 'customComments']) {
            const rows = (raw[key] as { defects?: Array<{ photos?: PhotoRecord[] }> } | undefined)?.defects ?? [];
            rows.forEach(row => gather(row.photos ?? []));
        }
    }
    return ids;
}
