import type * as Y from 'yjs';
import { appendPhoto } from '../../../server/lib/collab/results-doc';
import { logFieldEvent } from '~/lib/field-log';
import type { PendingMediaRecord } from './media-pending-store';
import type { UploadResult } from './media-upload-queue';
import { pendingPhotoAddress, rememberPendingMediaUpload } from './photo-destination';
import { resolvePendingPhoto } from './results-binding';
import { resolvePendingDefectPhoto, resolvePendingDefectDerivative } from './defect-photo-binding';

/**
 * Put an uploaded file's key into the doc in place of its "uploading" entry.
 *
 * Returns false when it could not be placed yet: no editor is open on this
 * inspection, or the doc does not hold the photo's item yet. The drain then
 * keeps the record and its key, and the next drain tries again without
 * uploading the bytes a second time.
 *
 * A new photo whose "uploading" entry is gone is added to its item rather than
 * dropped: the server already holds it and nothing else refers to it. It goes on
 * the item even when it was taken for a defect, because that defect may be gone
 * too; the inspector can move it from there.
 */
export function linkUploadedMedia(doc: Y.Doc | null, rec: PendingMediaRecord, result: UploadResult): boolean {
    if (!doc) return false;
    // Remembered either way: an Undo of a move restores the uploaded entry from it.
    rememberPendingMediaUpload(doc, rec.pendingId, result);
    const live = pendingPhotoAddress(doc, rec.pendingId);
    if (!live) return addWithoutPlaceholder(doc, rec, result);
    const at = { ...rec, ...live, defectTarget: live.defectTarget };
    // A defect-scoped photo lives in that defect row's own `photos` array, not
    // the item's, so it needs the defect-row resolver.
    if (at.defectTarget && at.kind === 'photo') {
        if (result.key) resolvePendingDefectPhoto(doc, at.findingKey, at.defectTarget, at.pendingId, result.key);
    } else if (at.defectTarget) {
        resolvePendingDefectDerivative(doc, at.findingKey, at.defectTarget, at.pendingId, result);
    } else {
        resolvePendingPhoto(doc, at.findingKey, at.pendingId, at.kind, at.photoKey, result);
    }
    return true;
}

function addWithoutPlaceholder(doc: Y.Doc, rec: PendingMediaRecord, result: UploadResult): boolean {
    if (rec.kind !== 'photo' || !result.key) {
        // A crop or markup whose photo was deleted or edited again: the original
        // photo is untouched, so there is nothing to keep.
        logFieldEvent('action', `media_link_dropped:${rec.kind}`);
        return true;
    }
    // Seeding an item the doc has not loaded yet would start a rival copy of it
    // that the next sync can drop whole (see `isResultsDocReady`).
    if (!doc.getMap('results').has(rec.findingKey)) return false;
    appendPhoto(doc, rec.findingKey, { key: result.key });
    logFieldEvent('action', 'photo_relinked');
    return true;
}
