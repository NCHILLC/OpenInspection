// @vitest-environment happy-dom
/**
 * An uploaded photo always ends up on its item. On a weak connection the upload
 * can take long enough for the inspector to leave the editor and come back, and
 * the "uploading" entry can be gone by the time the server answers; neither may
 * cost the photo (2026-12-14 field report: uploaded, never on its item).
 */
import 'fake-indexeddb/auto';
import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { pushPendingPhoto, seedResultsDoc } from '../../server/lib/collab/results-doc';
import { enqueueMedia } from '~/lib/collab/media-upload-queue';
import { getPendingMedia } from '~/lib/collab/media-pending-store';
import { photosAt } from '~/lib/collab/photo-destination';
import { useMediaDrain } from './useMediaDrain';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const at = { findingKey: '_default:sec:item' };

async function setup() {
    const inspectionId = crypto.randomUUID();
    const pendingId = crypto.randomUUID();
    const doc = new Y.Doc();
    seedResultsDoc(doc, [at]);
    await enqueueMedia({ pendingId, inspectionId, findingKey: at.findingKey, kind: 'photo', blob: new Blob(['image'], { type: 'image/jpeg' }), enqueuedAt: Date.now() });
    pushPendingPhoto(doc, at.findingKey, { key: '', pendingUpload: true, pendingId, pendingKind: 'photo', mediaType: 'photo' });
    let finish!: () => void;
    const fetcher = vi.fn(() => new Promise<Response>(resolve => {
        finish = () => resolve(new Response(JSON.stringify({ data: { key: 'uploaded' } }), { status: 200 }));
    }));
    vi.stubGlobal('fetch', fetcher);
    const editor = renderHook(() => useMediaDrain(inspectionId, doc));
    act(() => editor.result.current.drain());
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    /** The doc a reopened editor loads: the same saved state, a new object. */
    const reopened = (): Y.Doc => {
        const next = new Y.Doc();
        Y.applyUpdate(next, Y.encodeStateAsUpdate(doc));
        return next;
    };
    return { inspectionId, pendingId, doc, editor, fetcher, finish: () => act(async () => finish()), reopened };
}

describe('an uploaded photo is never left off its item', () => {
    it('lands in the reopened editor when the editor was closed and reopened during the upload', async () => {
        const s = await setup();
        const next = s.reopened();
        s.editor.unmount();
        renderHook(() => useMediaDrain(s.inspectionId, next));
        await s.finish();
        await waitFor(() => expect(photosAt(next, at)).toEqual([expect.objectContaining({ key: 'uploaded' })]));
        expect(photosAt(next, at)[0]).not.toHaveProperty('pendingUpload');
        await waitFor(async () => expect(await getPendingMedia(s.pendingId)).toBeUndefined());
    });

    it('is added to its item when its uploading entry is gone', async () => {
        const s = await setup();
        const item = s.doc.getMap<Y.Map<unknown>>('results').get(at.findingKey)!;
        (item.get('photos') as Y.Array<unknown>).delete(0, 1);
        await s.finish();
        await waitFor(() => expect(photosAt(s.doc, at)).toEqual([{ key: 'uploaded' }]));
        await waitFor(async () => expect(await getPendingMedia(s.pendingId)).toBeUndefined());
    });

    it('is kept with its key while no editor is open, then linked without a second upload', async () => {
        const s = await setup();
        const next = s.reopened();
        s.editor.unmount();
        await s.finish();
        await waitFor(async () => expect((await getPendingMedia(s.pendingId))?.uploaded).toEqual({ key: 'uploaded' }));

        const back = renderHook(() => useMediaDrain(s.inspectionId, next));
        act(() => back.result.current.drain());
        await waitFor(() => expect(photosAt(next, at)).toEqual([expect.objectContaining({ key: 'uploaded' })]));
        await waitFor(async () => expect(await getPendingMedia(s.pendingId)).toBeUndefined());
        expect(s.fetcher).toHaveBeenCalledTimes(1);
    });
});
