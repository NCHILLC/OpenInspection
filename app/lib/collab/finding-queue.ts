/**
 * The writes `useFindings` holds until the results doc is ready, kept on the
 * device as they are made so a reload does not lose them. localStorage, not
 * IndexedDB: the write finishes before the tap returns, so a tab the phone
 * discards right after still has it.
 * shortcut: one slot per inspection, so two tabs queueing on the same inspection
 * overwrite each other; key it per tab if that is ever a real case.
 */
import * as Y from 'yjs';
import { loadResultsProjection, projectResults } from '../../../server/lib/collab/results-doc';
import { findingKey } from '~/hooks/findings/shared';
import { buildCollabFindingsApi, type CollabFindingsApi, type CollabFindingsDeps } from './collab-findings-api';
import { appendPendingPhotoToDefect } from './defect-photo-binding';
import { echoFinding } from './finding-notes';
import { appendPendingPhoto } from './results-binding';

/** Everything that can wait in the queue: the findings writes plus a captured photo. */
export interface QueueableApi extends CollabFindingsApi {
    /** `target` null = the item itself; the bytes are in the local upload queue under `pendingId`. */
    addPendingPhoto: (
        sectionId: string,
        itemId: string,
        target: { kind: 'canned' | 'custom'; id: string } | null,
        pendingId: string,
    ) => void;
}

export function buildQueueableApi(doc: Y.Doc, deps: CollabFindingsDeps): QueueableApi {
    const unit = deps.activeUnitId ?? null;
    return {
        ...buildCollabFindingsApi(doc, deps),
        addPendingPhoto: (sectionId, itemId, target, pendingId) => {
            if (target) appendPendingPhotoToDefect(doc, sectionId, itemId, target, pendingId, unit);
            else appendPendingPhoto(doc, findingKey(unit, sectionId, itemId), pendingId);
        },
    };
}

const keyOf = (inspectionId: string): string => `oi:finding-queue:${inspectionId}`;

export type QueuedWrite = {
    [K in keyof QueueableApi]: { unit: string | null; name: K; args: Parameters<QueueableApi[K]> };
}[keyof QueueableApi];

/**
 * Show a queued write in `results` now, without seeding the Y.Doc before its first
 * sync (#143). The plain fields are patched; every other write runs on a throwaway
 * doc holding only its finding, so it shows exactly what the replay will save.
 */
export function echoQueuedWrite(
    setResults: CollabFindingsDeps['setResults'],
    sectionIdForItem: CollabFindingsDeps['sectionIdForItem'],
    { unit, name, args }: QueuedWrite,
): void {
    switch (name) {
        case 'commitNotes':
            return echoFinding(setResults, unit, args[0], args[1], { notes: args[2] });
        case 'setRating':
            if (args[3] === "ifBlank") {
                return echoFinding(setResults, unit, args[0], args[1], current =>
                    current.rating || !args[2] ? current : { ...current, rating: args[2] });
            }
            return echoFinding(setResults, unit, args[0], args[1], { rating: args[2] });
        case 'setItemValue':
            return echoFinding(setResults, unit, args[0], args[1], { value: args[2] });
    }
    // These four take the item first and look its section up themselves.
    const itemFirst = ['addPhotoToItem', 'addPhotoToDefect', 'attachRepairItem', 'detachRepairItem'].includes(name);
    const itemId = args[itemFirst ? 0 : 1] as string;
    const sectionId = itemFirst ? sectionIdForItem(itemId) : (args[0] as string);
    if (!itemId || !sectionId) return;
    const key = findingKey(unit, sectionId, itemId);
    const ignore = () => {};
    echoFinding(setResults, unit, sectionId, itemId, (current) => {
        try {
            const copy = new Y.Doc();
            loadResultsProjection(copy, { [key]: current });
            const api = buildQueueableApi(copy, {
                getResult: () => ({}), sectionIdForItem: () => sectionId, activeUnitId: unit,
                setResults: ignore, setDirty: ignore, setSaveStatus: ignore,
            });
            (api[name] as (...a: unknown[]) => unknown)(...args);
            return projectResults(copy)[key] ?? current;
        } catch {
            // Saved by an older version and no longer runnable: the replay skips it too.
            return current;
        }
    });
}

export function readFindingQueue(inspectionId: string): QueuedWrite[] {
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(keyOf(inspectionId)) ?? '[]');
        return Array.isArray(stored) ? (stored as QueuedWrite[]) : [];
    } catch {
        return [];
    }
}

/** An empty queue removes the slot. */
export function saveFindingQueue(inspectionId: string, queue: QueuedWrite[]): void {
    try {
        if (queue.length === 0) localStorage.removeItem(keyOf(inspectionId));
        else localStorage.setItem(keyOf(inspectionId), JSON.stringify(queue));
    } catch {
        // Storage full or blocked: the queue still runs from memory.
    }
}
