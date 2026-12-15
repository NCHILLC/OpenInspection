// @vitest-environment happy-dom
/**
 * A photo the server refuses for good (too large, not an image) stops retrying,
 * says so on its tile and can be deleted; deleting it takes the queued copy with
 * it, so the "Uploading" count clears (2026-12-14 field report: "Uploading 1"
 * stayed on after the photo was deleted).
 */
import 'fake-indexeddb/auto';
import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { appendPhoto, projectResults, pushPendingPhoto, seedResultsDoc, upsertCanned } from '../../server/lib/collab/results-doc';
import { appendPendingPhotoToDefect } from '~/lib/collab/defect-photo-binding';
import { markPhotoPending } from '~/lib/collab/results-binding';
import { enqueueMedia } from '~/lib/collab/media-upload-queue';
import { getPendingMedia, listPendingMedia } from '~/lib/collab/media-pending-store';
import { waitingToUpload } from '~/lib/collab/waiting-to-upload';
import { pendingPhotoAddress, photosAt } from '~/lib/collab/photo-destination';
import { deletePendingPhoto } from './photo-delete-undo';
import { useDefectPhotoOps } from './useDefectPhotoOps';
import { useMediaDrain } from './useMediaDrain';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const at = { findingKey: '_default:sec:item' };
const defect = { kind: 'canned' as const, id: 'c1' };
/** `drain()` returns nothing: give its IndexedDB and fetch steps time to finish. */
const settle = () => act(() => new Promise<void>(r => setTimeout(r, 50)));
const ok = () => new Response(JSON.stringify({ data: { key: 'uploaded' } }), { status: 200 });

async function setup(opts: { status?: number; defect?: boolean; placeholder?: boolean } = {}) {
    const inspectionId = crypto.randomUUID();
    const pendingId = crypto.randomUUID();
    const doc = new Y.Doc();
    seedResultsDoc(doc, [at]);
    await enqueueMedia({
        pendingId, inspectionId, findingKey: at.findingKey, kind: 'photo',
        blob: new Blob(['image'], { type: 'image/jpeg' }), enqueuedAt: Date.now(),
        ...(opts.defect ? { defectTarget: defect } : {}),
    });
    if (opts.defect) {
        upsertCanned(doc, at.findingKey, 'defects', { cannedId: defect.id, photos: [] });
        appendPendingPhotoToDefect(doc, 'sec', 'item', defect, pendingId);
    }
    else if (opts.placeholder !== false) {
        pushPendingPhoto(doc, at.findingKey, { key: '', pendingUpload: true, pendingId, pendingKind: 'photo', mediaType: 'photo' });
    }
    const fetcher = vi.fn(async () => (opts.status ? new Response('{}', { status: opts.status }) : ok()));
    vi.stubGlobal('fetch', fetcher);
    const editor = renderHook(() => useMediaDrain(inspectionId, doc));
    const drain = async () => { act(() => editor.result.current.drain()); await settle(); };
    const entry = () => {
        const where = pendingPhotoAddress(doc, pendingId);
        return where ? photosAt(doc, where).find(p => p.pendingId === pendingId) : undefined;
    };
    const waiting = async () => waitingToUpload(await listPendingMedia(inspectionId)).length;
    return { inspectionId, pendingId, doc, fetcher, drain, entry, waiting };
}

describe('a photo the server refuses', () => {
    it('stops retrying, shows it is too large, and leaves the upload count', async () => {
        const s = await setup({ status: 413 });
        await s.drain();
        await waitFor(async () => expect((await getPendingMedia(s.pendingId))?.refused).toBe('too_large'));
        expect(s.entry()).toMatchObject({ uploadRefused: 'too_large', pendingUpload: true });
        expect(await s.waiting()).toBe(0);

        await s.drain();
        expect(s.fetcher).toHaveBeenCalledTimes(1);
    });

    it('says "refused" for any other lasting refusal, but keeps retrying after a lapsed sign-in', async () => {
        const s = await setup({ status: 400 });
        await s.drain();
        await waitFor(() => expect(s.entry()?.uploadRefused).toBe('refused'));

        const t = await setup({ status: 401 });
        await t.drain();
        expect((await getPendingMedia(t.pendingId))?.refused).toBeUndefined();
        expect(await t.waiting()).toBe(1);
    });

    it('is gone with its queued copy once deleted from the item', async () => {
        const s = await setup({ status: 413 });
        await s.drain();
        await waitFor(() => expect(s.entry()?.uploadRefused).toBe('too_large'));
        const patchItemPhotos = vi.fn();
        deletePendingPhoto({ collabDoc: s.doc, itemId: 'item', patchItemPhotos }, s.pendingId);
        expect(photosAt(s.doc, at)).toEqual([]);
        await waitFor(async () => expect(await getPendingMedia(s.pendingId)).toBeUndefined());
        expect(patchItemPhotos).toHaveBeenCalledWith('item', expect.any(Function));
    });

    it('is gone with its queued copy once deleted from the defect it was taken for', async () => {
        const s = await setup({ status: 413, defect: true });
        await s.drain();
        await waitFor(() => expect(s.entry()?.uploadRefused).toBe('too_large'));

        const ops = renderHook(() => useDefectPhotoOps({
            state: {
                inspection: { id: s.inspectionId }, currentSection: { id: 'sec' }, sectionIdForItem: () => 'sec',
            } as unknown as Parameters<typeof useDefectPhotoOps>[0]['state'],
            findings: {
                getResult: () => projectResults(s.doc)[at.findingKey] ?? {},
            } as unknown as Parameters<typeof useDefectPhotoOps>[0]['findings'],
            collabDoc: s.doc, activeUnitId: null, setRecropWarn: () => {}, drain: () => {},
        }));
        act(() => ops.result.current.onOpenDefectPhoto('item', defect, 0));
        const [photo] = ops.result.current.galleryPhotos('item', defect);
        act(() => ops.result.current.onAction('delete', photo!));

        expect(s.entry()).toBeUndefined();
        await waitFor(async () => expect(await getPendingMedia(s.pendingId)).toBeUndefined());
    });
});

describe('a crop the server refuses', () => {
    it('is dropped and the saved photo stays as it was, with no refused label', async () => {
        const inspectionId = crypto.randomUUID();
        const pendingId = crypto.randomUUID();
        const doc = new Y.Doc();
        seedResultsDoc(doc, [at]);
        appendPhoto(doc, at.findingKey, { key: 'saved' });
        await enqueueMedia({
            pendingId, inspectionId, findingKey: at.findingKey, kind: 'crop', photoKey: 'saved',
            blob: new Blob(['image'], { type: 'image/jpeg' }), enqueuedAt: Date.now(),
        });
        markPhotoPending(doc, at.findingKey, 'saved', pendingId, 'crop', {});
        vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 413 })));
        const editor = renderHook(() => useMediaDrain(inspectionId, doc));
        act(() => editor.result.current.drain());
        await waitFor(async () => expect(await getPendingMedia(pendingId)).toBeUndefined());
        expect(photosAt(doc, at)).toEqual([{ key: 'saved' }]);
    });
});

describe('a photo whose tile changed before its upload finished', () => {
    it('is not added back when it was deleted while uploading', async () => {
        const s = await setup();
        let finish!: () => void;
        s.fetcher.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = () => resolve(ok()); }));
        await s.drain();
        await waitFor(() => expect(s.fetcher).toHaveBeenCalledTimes(1));
        deletePendingPhoto({ collabDoc: s.doc, itemId: 'item', patchItemPhotos: () => {} }, s.pendingId);
        await waitFor(async () => expect(await getPendingMedia(s.pendingId)).toBeUndefined());
        finish();
        await settle();
        expect(photosAt(s.doc, at)).toEqual([]);
    });

    it('still reaches its item when its tile was lost before the upload started', async () => {
        const s = await setup({ placeholder: false });
        await s.drain();
        expect(s.fetcher).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(photosAt(s.doc, at)).toEqual([{ key: 'uploaded' }]));
        await waitFor(async () => expect(await getPendingMedia(s.pendingId)).toBeUndefined());
    });
});
