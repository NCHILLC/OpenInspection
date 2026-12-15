import type { PendingMediaRecord } from './media-pending-store';

/**
 * The records still on their way to the server: a refused one is not uploading.
 * Apart from the store so the tests that stub the store keep working.
 */
export function waitingToUpload<T extends Pick<PendingMediaRecord, 'refused'>>(rows: T[]): T[] {
    return rows.filter((r) => !r.refused);
}
