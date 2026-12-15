// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import * as Y from 'yjs';
import { seedResultsDoc, appendPhoto, projectResults, upsertCustomComment, removePhoto } from '../../../server/lib/collab/results-doc';
import { assignPhotoNumbers } from '../../../server/lib/report-photos';
import { readResultMap } from '~/lib/collab/results-binding';
import { addPhotoEntries, photosAt, type PhotoRecord } from '~/lib/collab/photo-destination';
import { copiedPhotoEntry, inspectionPhotoGroups } from './inspection-photo-groups';
import { prepareDefectPhotoMove } from './defect-photo-move-targets';
vi.mock('~/lib/collab/media-pending-store', () => ({ rebindPendingMedia: vi.fn(async () => {}) }));

const dir = 't1/inspections/insp1/photos/';
const ROOF = '_default:roof:covering';
const ATTIC = '_default:attic:framing';
const sections = [
    { id: 'roof', title: 'Roof', items: [{ id: 'covering', label: 'Covering', tabs: { defects: [{ id: 'cd1', title: 'Missing shingles' }] } }] },
    { id: 'attic', title: 'Attic', items: [{ id: 'framing', label: 'Framing', tabs: {} }] },
];
const original = { key: `${dir}m1.jpg`, croppedKey: `${dir}m1.cropped.jpg`, crop: { aspect: 'free', orientation: 'landscape' as const, x: 0, y: 0, width: 5, height: 5 }, caption: 'Stain' };
/** What the server's copy endpoint returns for `original`. */
const copyKeys = { key: `${dir}m2.jpg`, croppedKey: `${dir}m2.cropped.jpg` };

function freshDoc(): Y.Doc {
    const doc = new Y.Doc();
    seedResultsDoc(doc, [{ findingKey: ROOF }, { findingKey: ATTIC }]);
    appendPhoto(doc, ROOF, original);
    return doc;
}

/** The report's item/defect photo lists, built from the persisted projection the way getReportData maps them. */
function reportSections(doc: Y.Doc) {
    const results = projectResults(doc) as Record<string, { photos?: PhotoRecord[]; customComments?: { defects?: Array<{ photos?: PhotoRecord[] }> } }>;
    const photo = (p: PhotoRecord) => ({ key: (p.annotatedKey || p.croppedKey || p.key) as string, url: `/p/${p.key}`, caption: null });
    const shown = (list?: PhotoRecord[]) => (list ?? []).filter((p) => !p.pendingUpload).map(photo);
    return sections.map((s) => ({
        id: s.id, title: s.title,
        items: s.items.map((it) => {
            const r = results[`_default:${s.id}:${it.id}`] ?? {};
            return {
                id: it.id, label: it.label, photos: shown(r.photos),
                resolvedTabs: { defects: (r.customComments?.defects ?? []).map((d) => ({ defectPhotos: shown(d.photos) })) },
            };
        }),
    }));
}

describe('reuse a photo from this inspection', () => {
    it('lists copyable photos by section and item, leaving out videos, uploads in progress and other folders', () => {
        const doc = freshDoc();
        appendPhoto(doc, ROOF, { key: `${dir}v1.mp4`, mediaType: 'video' });
        appendPhoto(doc, ROOF, { key: `${dir}m3.jpg`, pendingId: 'p1' });
        appendPhoto(doc, ATTIC, { key: 't1/insp1/legacy.jpg' });
        const groups = inspectionPhotoGroups(readResultMap(doc), sections, null, 'insp1');
        expect(groups.map((g) => [g.sectionTitle, g.itemLabel, g.photos.map((p) => p.key)])).toEqual([
            ['Roof', 'Covering', [original.key]],
        ]);
    });

    it('adds the copy to another item with its own keys, keeping the caption and crop, and the original stays put', () => {
        const doc = freshDoc();
        const copy = copiedPhotoEntry(original, copyKeys);
        expect(addPhotoEntries(doc, { findingKey: ATTIC }, [copy])).toBe(true);
        expect(photosAt(doc, { findingKey: ATTIC })).toEqual([{ ...original, ...copyKeys }]);
        expect(photosAt(doc, { findingKey: ROOF })).toEqual([original]);
    });

    it('adds the copy to a defect row of the same item', () => {
        const doc = freshDoc();
        upsertCustomComment(doc, ROOF, 'defects', { id: 'leak', included: true, title: 'Leak' });
        const to = { findingKey: ROOF, defectTarget: { kind: 'custom' as const, id: 'leak' } };
        expect(prepareDefectPhotoMove(doc, ROOF, to.defectTarget, sections[0].items[0].tabs as never)).toBe(true);
        expect(addPhotoEntries(doc, to, [copiedPhotoEntry(original, copyKeys)])).toBe(true);
        expect(photosAt(doc, to).map((p) => p.key)).toEqual([copyKeys.key]);
        expect(photosAt(doc, { findingKey: ROOF })).toEqual([original]);
    });

    it('deleting either copy leaves the other', () => {
        const doc = freshDoc();
        addPhotoEntries(doc, { findingKey: ATTIC }, [copiedPhotoEntry(original, copyKeys)]);
        removePhoto(doc, ATTIC, copyKeys.key);
        expect(photosAt(doc, { findingKey: ROOF })).toEqual([original]);

        const again = freshDoc();
        addPhotoEntries(again, { findingKey: ATTIC }, [copiedPhotoEntry(original, copyKeys)]);
        removePhoto(again, ROOF, original.key);
        expect(photosAt(again, { findingKey: ATTIC }).map((p) => p.key)).toEqual([copyKeys.key]);
    });

    it('prints the photo in both places in the published report', () => {
        const doc = freshDoc();
        upsertCustomComment(doc, ATTIC, 'defects', { id: 'leak', included: true, title: 'Leak' });
        addPhotoEntries(doc, { findingKey: ATTIC }, [copiedPhotoEntry(original, copyKeys)]);
        addPhotoEntries(doc, { findingKey: ATTIC, defectTarget: { kind: 'custom', id: 'leak' } },
            [copiedPhotoEntry(original, { key: `${dir}m4.jpg`, croppedKey: `${dir}m4.cropped.jpg` })]);
        const { appendix } = assignPhotoNumbers(reportSections(doc) as never);
        expect(appendix.map((p) => [p.itemLabel, p.photoNo, p.key])).toEqual([
            ['Covering', 1, original.croppedKey],
            ['Framing', 2, copyKeys.croppedKey],
            ['Framing', 3, `${dir}m4.cropped.jpg`],
        ]);
    });

    it('refuses a defect row that is not included, adding nothing', () => {
        const doc = freshDoc();
        upsertCustomComment(doc, ATTIC, 'defects', { id: 'off', included: false, title: 'Off' });
        const to = { findingKey: ATTIC, defectTarget: { kind: 'custom' as const, id: 'off' } };
        expect(addPhotoEntries(doc, to, [copiedPhotoEntry(original, copyKeys)])).toBe(false);
        expect(photosAt(doc, to)).toEqual([]);
    });
});
