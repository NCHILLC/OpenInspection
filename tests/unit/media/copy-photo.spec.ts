import { describe, it, expect } from 'vitest';
import { copyPhotoFiles } from '../../../server/lib/media/copy-photo';

/** In-memory R2 with the get/put surface the copy uses. */
function fakeBucket(seed: Record<string, string>) {
    const store = new Map(Object.entries(seed).map(([k, v]) => [k, { bytes: new TextEncoder().encode(v), type: 'image/jpeg' }]));
    const bucket = {
        async get(key: string) {
            const o = store.get(key);
            return o ? { arrayBuffer: async () => o.bytes.buffer.slice(0), httpMetadata: { contentType: o.type }, customMetadata: {} } : null;
        },
        async put(key: string, value: ArrayBuffer, opts?: { httpMetadata?: { contentType?: string } }) {
            store.set(key, { bytes: new Uint8Array(value), type: opts?.httpMetadata?.contentType ?? '' });
            return {};
        },
        async delete(keys: string | string[]) {
            for (const k of [keys].flat()) store.delete(k);
        },
    };
    const read = (k: string) => { const o = store.get(k); return o ? new TextDecoder().decode(o.bytes) : undefined; };
    return { bucket: bucket as unknown as R2Bucket, store, read };
}

const folder = 't1/inspections/insp1/photos/';

describe('copyPhotoFiles', () => {
    it('copies the original, crop and markup to new files under one new media id, leaving the source files untouched', async () => {
        const { bucket, read } = fakeBucket({
            [`${folder}m1.jpg`]: 'original',
            [`${folder}m1.cropped.jpg`]: 'crop',
            [`${folder}m1.annotated.png`]: 'markup',
        });
        const copy = await copyPhotoFiles(bucket, 't1', 'insp1', {
            key: `${folder}m1.jpg`, croppedKey: `${folder}m1.cropped.jpg`, annotatedKey: `${folder}m1.annotated.png`,
        }, 'm2');
        expect(copy).toEqual({
            key: `${folder}m2.jpg`, croppedKey: `${folder}m2.cropped.jpg`, annotatedKey: `${folder}m2.annotated.png`,
        });
        expect([read(copy.key), read(copy.croppedKey!), read(copy.annotatedKey!)]).toEqual(['original', 'crop', 'markup']);
        expect(read(`${folder}m1.jpg`)).toBe('original');
    });

    it('gives each copy its own files, so a later markup on the copy cannot overwrite the original\'s', async () => {
        const { bucket } = fakeBucket({ [`${folder}m1.jpg`]: 'original' });
        const a = await copyPhotoFiles(bucket, 't1', 'insp1', { key: `${folder}m1.jpg` });
        const b = await copyPhotoFiles(bucket, 't1', 'insp1', { key: `${folder}m1.jpg` });
        expect(a.key).not.toBe(`${folder}m1.jpg`);
        expect(a.key).not.toBe(b.key);
        expect(a.croppedKey).toBeUndefined();
    });

    it.each([
        ['another inspection', 't1/inspections/other/photos/m1.jpg'],
        ['another tenant', 't2/inspections/insp1/photos/m1.jpg'],
        ['a subfolder', `${folder}x/m1.jpg`],
        ['the older layout', 't1/insp1/m1.jpg'],
    ])('refuses a key in %s and writes nothing', async (_label, key) => {
        const { bucket, store } = fakeBucket({ [key]: 'secret' });
        await expect(copyPhotoFiles(bucket, 't1', 'insp1', { key })).rejects.toThrow('Photo not found');
        expect(store.size).toBe(1);
    });

    it('refuses a derivative outside the folder even when the original is inside it', async () => {
        const { bucket, store } = fakeBucket({ [`${folder}m1.jpg`]: 'original', 't2/inspections/x/photos/m9.annotated.png': 'secret' });
        await expect(copyPhotoFiles(bucket, 't1', 'insp1', { key: `${folder}m1.jpg`, annotatedKey: 't2/inspections/x/photos/m9.annotated.png' })).rejects.toThrow('Photo not found');
        expect(store.size).toBe(2);
    });

    it('deletes the files it already copied when a later file is missing', async () => {
        const { bucket, store } = fakeBucket({ [`${folder}m1.jpg`]: 'original', [`${folder}m1.cropped.jpg`]: 'crop' });
        await expect(copyPhotoFiles(bucket, 't1', 'insp1', {
            key: `${folder}m1.jpg`, croppedKey: `${folder}m1.cropped.jpg`, annotatedKey: `${folder}m1.annotated.png`,
        }, 'm2')).rejects.toThrow('Photo not found');
        expect([...store.keys()].sort()).toEqual([`${folder}m1.cropped.jpg`, `${folder}m1.jpg`]);
    });

    it('answers not found for a missing file', async () => {
        const { bucket } = fakeBucket({});
        await expect(copyPhotoFiles(bucket, 't1', 'insp1', { key: `${folder}gone.jpg` })).rejects.toThrow('Photo not found');
    });
});
