// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { seedResultsDoc, appendPhoto, upsertCanned } from '../../server/lib/collab/results-doc';
import { listPendingMedia } from '~/lib/collab/media-pending-store';
import { photosAt } from '~/lib/collab/photo-destination';
import { queueDerivative } from '~/lib/collab/queue-derivative';
import { useMediaDrain } from './useMediaDrain';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

// A marked-up or cropped photo used to be POSTed directly: on a weak signal the
// fetch rejected with an unhandled TypeError and the edit was gone.
describe.each(['item', 'defect'] as const)('%s photo markup on a dropped connection', where => {
    it.each(['annotate', 'crop'] as const)('%s stays queued and lands on a later try', async kind => {
        const doc = new Y.Doc();
        const findingKey = 'u:s:i';
        const inspectionId = crypto.randomUUID();
        const defectTarget = where === 'defect' ? { kind: 'canned' as const, id: 'd' } : undefined;
        seedResultsDoc(doc, [{ findingKey }]);
        if (defectTarget) upsertCanned(doc, findingKey, 'defects', { cannedId: 'd', included: true, photos: [{ key: 'base' }] });
        else appendPhoto(doc, findingKey, { key: 'base' });
        const at = { findingKey, ...(defectTarget ? { defectTarget } : {}) };
        const fetcher = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
        vi.stubGlobal('fetch', fetcher);
        const { result } = renderHook(() => useMediaDrain(inspectionId, doc));

        await act(() => queueDerivative(doc, {
            inspectionId, findingKey, defectTarget, kind, photoKey: 'base', blob: new Blob(['x'], { type: 'image/jpeg' }),
        }, result.current.drain));
        await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));

        expect(await listPendingMedia(inspectionId)).toHaveLength(1);
        expect(photosAt(doc, at)).toMatchObject([{ key: 'base', pendingKind: kind }]);

        fetcher.mockResolvedValue(new Response(JSON.stringify({ data: { key: 'baked' } }), { status: 200 }));
        act(() => result.current.drain());

        await waitFor(async () => expect(await listPendingMedia(inspectionId)).toHaveLength(0));
        expect(photosAt(doc, at)).toEqual([{ key: 'base', [kind === 'crop' ? 'croppedKey' : 'annotatedKey']: 'baked' }]);
    });
});
