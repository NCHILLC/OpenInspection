/**
 * Offline media upload queue / drain engine (#181 PR-G infra).
 *
 * Pure orchestration over the local blob store (media-pending-store.ts). The
 * actual network upload is INJECTED via a `MediaUploader`, so unit tests drive
 * the full happy/failure paths with no server.
 *
 * Design:
 *  - `enqueueMedia` persists the record and returns its `pendingId`. The caller
 *    records `pendingUpload: true` + `pendingId` on the doc entry.
 *  - `drainMediaQueue` lists the inspection's pending records oldest-first and
 *    uploads each via the injected uploader. On success it calls `onUploaded`
 *    (so the caller swaps the doc entry pending→real key) THEN deletes the
 *    record, unless `onUploaded` says the key could not be placed yet: then the
 *    record keeps the key and the next drain places it. On failure it leaves the record queued and counts it — there is NO
 *    retry loop here: the trigger (G2: reconnect / `online` event) re-invokes
 *    `drainMediaQueue`, so we must only ensure items are never lost.
 *  - An in-flight guard (a module-level set keyed by inspectionId) prevents two
 *    concurrent drains for the same inspection from double-uploading a record.
 *
 * No React imports.
 */

import {
    putPendingMedia,
    getPendingMedia,
    listPendingMedia,
    deletePendingMedia,
    type PendingMediaRecord,
} from './media-pending-store';

// ─── Injected upload contract ──────────────────────────────────────────────────

/** The real R2 key(s) produced by uploading one pending record. */
export interface UploadResult {
    /** photo upload → the new R2 photo key. */
    key?:          string;
    /** crop upload → the new R2 cropped-derivative key. */
    croppedKey?:   string;
    /** annotate upload → the new R2 annotated-derivative key. */
    annotatedKey?: string;
}

/** The server refused the bytes for good: the drain marks the record and stops retrying it. */
export class UploadRefusedError extends Error {
    constructor(readonly reason: 'too_large' | 'refused') {
        super(`upload refused: ${reason}`);
    }
}

export interface MediaUploader {
    /**
     * Upload the blob for one record and return its real R2 key(s).
     * Throws (rejects) on failure — the drain leaves the record queued.
     */
    upload(rec: PendingMediaRecord): Promise<UploadResult>;
}

export interface DrainDeps {
    inspectionId: string;
    uploader:     MediaUploader;
    /**
     * Called after a successful upload, BEFORE the record is deleted, so the
     * caller can swap the doc entry pending→real key. Returning false means the
     * result could not be placed yet: the record is kept with the result on it,
     * and the next drain calls this again without uploading the bytes again.
     */
    onUploaded: (rec: PendingMediaRecord, result: UploadResult) => boolean | void;
    /** Called once when the server refuses a record for good (see `UploadRefusedError`). */
    onRefused?: (rec: PendingMediaRecord, reason: 'too_large' | 'refused') => void;
}

export interface DrainSummary {
    uploaded: number;
    failed:   number;
    refused?: number;
}

// ─── In-flight guard ────────────────────────────────────────────────────────────

/**
 * Inspections with a drain currently in progress. A second `drainMediaQueue`
 * for the same inspection returns an empty summary immediately rather than
 * racing the first (which would let both read the same pending record and upload
 * it twice). Keyed by inspectionId so distinct inspections drain in parallel.
 */
const draining = new Set<string>();
/** Asked for while a drain ran: the running drain lists the queue again before it ends, so a photo taken meanwhile is not left waiting. */
const drainAgain = new Set<string>();

let persistAsked = false;

/**
 * Ask the browser not to evict the queue under storage pressure. Un-persisted
 * IndexedDB is best-effort and a full-size photo set is the largest thing this
 * app stores. Once per page; the answer is not acted on (a refusal changes
 * nothing we can do), and unsupported browsers simply skip it.
 */
function requestPersistentStorage(): void {
    if (persistAsked) return;
    persistAsked = true;
    try {
        void navigator.storage?.persist?.().catch(() => {});
    } catch {
        /* storage API unavailable */
    }
}

// ─── Public API ─────────────────────────────────────────────────────────────────

/**
 * Persist a pending-media record and return its `pendingId`. The caller then
 * records `pendingUpload: true` + this id on the corresponding doc photo entry.
 *
 * Rejects if the underlying write fails (see putPendingMedia) — the caller must
 * not mark the doc entry pending when the blob did not land.
 */
export async function enqueueMedia(rec: PendingMediaRecord): Promise<string> {
    await putPendingMedia(rec);
    requestPersistentStorage();
    return rec.pendingId;
}

/**
 * Drain all pending media for one inspection (oldest first).
 *
 * For each record: `await uploader.upload(rec)`; on success call
 * `onUploaded(rec, result)` then `deletePendingMedia(rec.pendingId)`; on a
 * failed upload, leave the record queued and continue. Returns counts of
 * uploaded vs failed. Concurrent drains for the same inspection are coalesced
 * (the second returns `{ uploaded: 0, failed: 0 }`).
 */
export async function drainMediaQueue(deps: DrainDeps): Promise<DrainSummary> {
    const { inspectionId, uploader, onUploaded, onRefused } = deps;

    if (draining.has(inspectionId)) {
        // Another drain owns this inspection's queue right now; it takes one more pass for this call.
        drainAgain.add(inspectionId);
        return { uploaded: 0, failed: 0 };
    }
    draining.add(inspectionId);

    let uploaded = 0;
    let failed = 0;
    let refused = 0;
    try {
        do {
            drainAgain.delete(inspectionId);
            const pending = await listPendingMedia(inspectionId);
            for (const rec of pending) {
                if (rec.refused) continue;
                let result = rec.uploaded;
                if (!result) {
                    try {
                        result = await uploader.upload(rec);
                    } catch (err) {
                        if (!(err instanceof UploadRefusedError)) {
                            // Upload failed — leave the record queued for the next drain.
                            failed += 1;
                            continue;
                        }
                        onRefused?.(rec, err.reason);
                        refused += 1;
                        if (rec.kind === 'photo') {
                            const latest = await getPendingMedia(rec.pendingId);
                            if (latest) await putPendingMedia({ ...latest, refused: err.reason });
                            continue;
                        }
                        // A crop or markup the server will not take is dropped, as if it
                        // came back empty: the photo goes back to its saved version.
                        result = {};
                    }
                    // Deleted while it uploaded: the inspector removed the photo.
                    if (!(await getPendingMedia(rec.pendingId))) continue;
                }
                // Upload succeeded — swap the doc entry, then drop the local blob.
                if (onUploaded(rec, result) === false) {
                    // Keep the bytes and the key: deleting here is how an uploaded
                    // photo used to end up on no item at all.
                    const latest = await getPendingMedia(rec.pendingId);
                    if (latest) await putPendingMedia({ ...latest, uploaded: result });
                    failed += 1;
                    continue;
                }
                await deletePendingMedia(rec.pendingId);
                uploaded += 1;
            }
        } while (drainAgain.has(inspectionId));
    } finally {
        draining.delete(inspectionId);
        drainAgain.delete(inspectionId);
    }

    return { uploaded, failed, refused };
}
