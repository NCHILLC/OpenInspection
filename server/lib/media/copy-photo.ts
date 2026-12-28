import { r2Keys } from '../r2-keys';
import { r2Delete, r2Get, r2Put } from '../r2/objects';
import { Errors } from '../errors';

/** The stored files behind one photo entry: the original and, when edited, its crop and markup. */
export interface PhotoFiles {
    key: string;
    croppedKey?: string | undefined;
    annotatedKey?: string | undefined;
}

/**
 * Copy a photo's stored files under a new media id, for reusing a photo in a second place.
 *
 * A copy gets files of its own rather than pointing at the same ones: crop and markup save
 * to keys derived from the media id (`{mediaId}.cropped.jpg`, `{mediaId}.annotated.png`), so
 * two entries sharing a key would overwrite each other's edits. With its own files, deleting,
 * cropping or marking up one copy never touches the other, and the orphan sweep treats each
 * file on its own references.
 *
 * Only files directly in this inspection's photos folder are accepted: a key outside it, or a
 * missing file, is a 404 (keys are checked before anything is read or written). A copy that
 * fails part way deletes the files it already wrote. Files are read whole: R2 refuses a
 * stream of unknown length on put.
 */
export async function copyPhotoFiles(
    bucket: R2Bucket,
    tenantId: string,
    inspectionId: string,
    source: PhotoFiles,
    mediaId: string = crypto.randomUUID(),
): Promise<PhotoFiles> {
    const folder = r2Keys.inspectionPhotosPrefix(tenantId, inspectionId);
    const name = (k: string) => (k.startsWith(folder) ? k.slice(folder.length) : '');
    const ext = /^[^/.]+\.([a-z0-9]+)$/i.exec(name(source.key))?.[1]?.toLowerCase();
    const notFound = () => Errors.NotFound('Photo not found');
    if (!ext) throw notFound();
    const plan: Array<[keyof PhotoFiles, string, string]> = [
        ['key', source.key, r2Keys.inspectionPhoto(tenantId, inspectionId, mediaId, ext)],
    ];
    if (source.croppedKey) plan.push(['croppedKey', source.croppedKey, r2Keys.inspectionPhotoCropped(tenantId, inspectionId, mediaId)]);
    if (source.annotatedKey) plan.push(['annotatedKey', source.annotatedKey, r2Keys.inspectionPhotoAnnotated(tenantId, inspectionId, mediaId)]);
    if (plan.some(([, from]) => !/^[^/]+$/.test(name(from)))) throw notFound();

    const copied: PhotoFiles = { key: '' };
    const written: string[] = [];
    try {
        for (const [field, from, to] of plan) {
            const object = await r2Get(bucket, from);
            if (!object) throw notFound();
            await r2Put(bucket, to, await object.arrayBuffer(), {
                ...(object.httpMetadata ? { httpMetadata: object.httpMetadata } : {}),
                ...(object.customMetadata ? { customMetadata: object.customMetadata } : {}),
            });
            written.push(to);
            copied[field] = to;
        }
    } catch (err) {
        // A copy that stops part way leaves no files behind; the cleanup failing must not hide the cause.
        if (written.length) await r2Delete(bucket, written).catch(() => undefined);
        throw err;
    }
    return copied;
}
