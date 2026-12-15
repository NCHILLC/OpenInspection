import type * as Y from 'yjs';
import { noteUnauthorized } from '~/lib/session-lapse';
import type { MediaUploader } from './media-upload-queue';
import { pendingPhotoAddress } from './photo-destination';

/** Pending derivatives already contain baked bytes. The binary upload door avoids
 * index-based bake routes reading an old D1 projection after a move (or another unit). */
export function buildPendingMediaUploader(inspectionId: string, doc: Y.Doc | (() => Y.Doc | null)): MediaUploader {
    return {
        async upload(rec) {
            // A getter reads the doc of the editor open NOW: the one that started the drain may be closed.
            const current = typeof doc === 'function' ? doc() : doc;
            const live = current ? pendingPhotoAddress(current, rec.pendingId) : undefined;
            if (!live) throw new Error('pending photo no longer present');
            const fd = new FormData();
            const isAnnotation = rec.kind === 'annotate';
            // The server names the stored file after this one. Markup queued by an older build is a PNG.
            const type = rec.blob.type || 'image/jpeg';
            const name = !isAnnotation ? 'photo.jpg' : type === 'image/png' ? 'annotated.png' : 'annotated.jpg';
            fd.append('file', new File([rec.blob], name, { type }));
            fd.append('itemId', live.findingKey.split(':').at(-1) ?? '');
            const res = await fetch(`/api/inspections/${inspectionId}/upload`, {
                method: 'POST', credentials: 'include', body: fd,
            });
            noteUnauthorized(res);
            if (!res.ok) throw new Error(`upload failed: ${res.status}`);
            const body = await res.json() as { data?: { key?: string } };
            const key = body.data?.key;
            if (!key) throw new Error('upload returned no key');
            return rec.kind === 'crop' ? { croppedKey: key }
                : rec.kind === 'annotate' ? { annotatedKey: key } : { key };
        },
    };
}
