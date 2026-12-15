import type * as Y from 'yjs';
import { noteUnauthorized } from '~/lib/session-lapse';
import { MAX_PHOTO_BYTES } from '../../../server/lib/media/limits';
import { readFindingQueue } from './finding-queue';
import type { PendingMediaRecord } from './media-pending-store';
import { UploadRefusedError, type MediaUploader } from './media-upload-queue';
import { pendingPhotoAddress } from './photo-destination';

/** Pending derivatives already contain baked bytes. The binary upload door avoids
 * index-based bake routes reading an old D1 projection after a move (or another unit). */
export function buildPendingMediaUploader(inspectionId: string, doc: Y.Doc | (() => Y.Doc | null)): MediaUploader {
    return {
        async upload(rec) {
            // A getter reads the doc of the editor open NOW: the one that started the drain may be closed.
            const current = typeof doc === 'function' ? doc() : doc;
            const findingKey = current
                ? pendingPhotoAddress(current, rec.pendingId)?.findingKey ?? orphanFindingKey(inspectionId, current, rec)
                : undefined;
            if (!findingKey) {
                // A crop or markup whose photo was deleted or edited again, in a doc that holds its item: nothing will
                // ever take it, so skip the upload and let the link step drop it rather than retry it forever.
                if (current && rec.kind !== 'photo' && current.getMap('results').has(rec.findingKey)) return {};
                throw new Error('pending photo no longer present');
            }
            const fd = new FormData();
            const isAnnotation = rec.kind === 'annotate';
            // The server names the stored file after this one. Markup queued by an older build is a PNG.
            const type = rec.blob.type || 'image/jpeg';
            const name = !isAnnotation ? 'photo.jpg' : type === 'image/png' ? 'annotated.png' : 'annotated.jpg';
            fd.append('file', new File([rec.blob], name, { type }));
            fd.append('itemId', findingKey.split(':').at(-1) ?? '');
            const res = await fetch(`/api/inspections/${inspectionId}/upload`, {
                method: 'POST', credentials: 'include', body: fd,
            });
            noteUnauthorized(res);
            if (refusesForGood(res.status)) {
                throw new UploadRefusedError(res.status === 413 || rec.blob.size > MAX_PHOTO_BYTES ? 'too_large' : 'refused');
            }
            if (!res.ok) throw new Error(`upload failed: ${res.status}`);
            const body = await res.json() as { data?: { key?: string } };
            const key = body.data?.key;
            if (!key) throw new Error('upload returned no key');
            return rec.kind === 'crop' ? { croppedKey: key }
                : rec.kind === 'annotate' ? { annotatedKey: key } : { key };
        },
    };
}

/**
 * A photo whose tile is gone though its record is still here: the placeholder
 * was written to a doc that closed before it synced. Its item is in the doc, so
 * upload it and let the drain add it there. Not while the tile still waits in
 * the finding queue (it shows up once the doc is ready), and not for a crop or
 * markup, which has no photo left to attach to.
 */
function orphanFindingKey(inspectionId: string, doc: Y.Doc, rec: PendingMediaRecord): string | undefined {
    if (rec.kind !== 'photo' || !doc.getMap('results').has(rec.findingKey)) return undefined;
    const queued = readFindingQueue(inspectionId)
        .some((w) => w.name === 'addPendingPhoto' && w.args[3] === rec.pendingId);
    return queued ? undefined : rec.findingKey;
}

/**
 * A 4xx the same bytes will get again: too large, not an image, a bad form.
 * Not 401/403 (a lapsed sign-in, fixed by signing in), 408 or 429 (try later).
 */
function refusesForGood(status: number): boolean {
    return status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status);
}
