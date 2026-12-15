import type * as Y from 'yjs';
import { pushToast } from '~/hooks/useToast';
import { m } from '~/paraglide/messages';
import type { PhotoEntry } from '../../../server/lib/collab/results-doc.types';
import { markDefectPhotoPending } from './defect-photo-binding';
import type { PendingMediaRecord } from './media-pending-store';
import { enqueueMedia } from './media-upload-queue';
import { markPhotoPending } from './results-binding';

type DerivativeJob = Pick<PendingMediaRecord, 'inspectionId' | 'findingKey' | 'defectTarget' | 'blob'> & {
    kind: 'crop' | 'annotate';
    /** The base photo's key: what the crop or markup was made from. */
    photoKey: string;
    crop?: PhotoEntry['crop'];
    nodesJson?: string;
};

/**
 * Save a cropped or marked-up photo through the media queue, online included.
 * A direct POST lost the edit, with an unhandled TypeError, when the request
 * dropped on a weak signal. Queued, the bytes wait on the device until they
 * upload, and the report keeps the base photo meanwhile.
 */
export async function queueDerivative(doc: Y.Doc, job: DerivativeJob, drain: () => void): Promise<void> {
    const { findingKey, defectTarget, photoKey, kind } = job;
    const pendingId = crypto.randomUUID();
    try {
        await enqueueMedia({ ...job, pendingId, enqueuedAt: Date.now() });
    } catch {
        pushToast({ message: m.editor_route_photo_upload_failed(), variant: 'error', durationMs: 8000 });
        return;
    }
    const extra = {
        ...(job.crop ? { crop: job.crop } : {}),
        ...(job.nodesJson !== undefined ? { annotationsJson: job.nodesJson } : {}),
    };
    if (defectTarget) markDefectPhotoPending(doc, findingKey, defectTarget, photoKey, pendingId, kind, extra);
    else markPhotoPending(doc, findingKey, photoKey, pendingId, kind, extra);
    drain();
}
