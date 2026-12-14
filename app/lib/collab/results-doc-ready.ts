import type { ResultsDocHandle } from './results-doc-connection';

/**
 * Safe to write: the doc holds the server-seeded finding structure, from the
 * server itself or from an earlier session's IndexedDB copy. A write before that
 * seeds a rival structure for the same finding, and the Yjs merge keeps one of
 * the two whole, so about half the time it drops the finding's ratings, notes
 * and photos.
 */
export function isResultsDocReady(handle: ResultsDocHandle): boolean {
    return handle.synced || (handle.persistenceSynced && handle.doc.getMap('results').size > 0);
}
