/**
 * The writes `useFindings` holds until the results doc is ready, kept on the
 * device as they are made so a reload does not lose them. localStorage, not
 * IndexedDB: the write finishes before the tap returns, so a tab the phone
 * discards right after still has it.
 * shortcut: one slot per inspection, so two tabs queueing on the same inspection
 * overwrite each other; key it per tab if that is ever a real case.
 */
import type * as Y from 'yjs';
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
 * Controlled fields read the result map on every keystroke and remount. Apply
 * the same pending changes on a fresh edit and after a reload, without seeding
 * the Y.Doc before its first sync (#143).
 */
export function echoQueuedWrite(
    setResults: CollabFindingsDeps['setResults'],
    { unit, name, args }: QueuedWrite,
): void {
    switch (name) {
        case 'commitNotes':
            return echoFinding(setResults, unit, args[0], args[1], { notes: args[2] });
        case 'setRating':
            return echoFinding(setResults, unit, args[0], args[1], { rating: args[2] });
        case 'setItemValue':
            return echoFinding(setResults, unit, args[0], args[1], { value: args[2] });
        case 'setItemAttribute': {
            const [section, item, field, value] = args;
            return echoFinding(setResults, unit, section, item, ({ attributes }) => ({
                attributes: { ...attributes, [field]: value },
            }));
        }
        case 'setDefectFields': {
            const [section, item, cannedId, patch] = args;
            return echoFinding(setResults, unit, section, item, ({ tabs }) => {
                const rows = tabs?.defects ?? [];
                // A template can include a defect before it has a saved row.
                const defects = rows.some(row => row.cannedId === cannedId)
                    ? rows.map(row => row.cannedId === cannedId ? { ...row, ...patch } : row)
                    : [...rows, { cannedId, included: true, ...patch }];
                return { tabs: { ...tabs, defects } };
            });
        }
    }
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
