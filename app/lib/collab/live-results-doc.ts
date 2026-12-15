import type * as Y from 'yjs';

/**
 * The results doc the open editor is using, per inspection.
 *
 * A queued upload can outlive the editor that started it: on a slow phone
 * connection the inspector leaves the editor and comes back while the upload
 * is still running, and the editor that comes back has a new doc. The upload's
 * result must land in the doc on screen now, never in the closed one, which no
 * longer saves anywhere.
 */
const docs = new Map<string, Y.Doc>();

/** Returns the unregister, which leaves a newer editor's doc in place. */
export function registerLiveResultsDoc(inspectionId: string, doc: Y.Doc): () => void {
    docs.set(inspectionId, doc);
    return () => {
        if (docs.get(inspectionId) === doc) docs.delete(inspectionId);
    };
}

export function liveResultsDoc(inspectionId: string): Y.Doc | null {
    return docs.get(inspectionId) ?? null;
}
