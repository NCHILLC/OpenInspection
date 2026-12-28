/**
 * Meta keys (`_inspector_signature`) are not findings: the results document never
 * holds them, and a persist must not replace them in the blob.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as Y from 'yjs';
import { eq } from 'drizzle-orm';
import { isMetaKey } from '../../../server/lib/finding-key';
import { loadResultsProjection, projectResults, seedResultsDoc } from '../../../server/lib/collab/results-doc';
import type { ResultsProjection } from '../../../server/lib/collab/results-doc.types';
import { persistReportResults } from '../../../server/lib/inspection/report-results';
import { inspections, inspectionResults, tenants } from '../../../server/lib/db/schema';
import { createTestDb, setupSchema } from '../db';
import type { TestDb } from '../helpers/test-db';

const SIGNATURE = { signatureBase64: 'sig', signedAt: 1 };

describe('isMetaKey', () => {
    it.each([
        ['_inspector_signature', true],
        ['_anything', true],
        ['_', true],
        ['_default:s:i', false],
        ['_default:_unknown:x', false],
        ['unit-1:s:i', false],
        ['roof', false],
        ['', false],
        ['s:i', false],
        ['_s:i', true],
    ])('%j -> %s', (key, expected) => {
        expect(isMetaKey(key)).toBe(expected);
    });
});

describe('the results document and meta keys', () => {
    it('does not seed an item map for a meta key when it imports a blob, and still imports the findings', () => {
        const doc = new Y.Doc();
        loadResultsProjection(doc, {
            _inspector_signature: SIGNATURE,
            _other_meta: { a: 1 },
            '_default:s1:roof': { rating: 'D' },
        } as unknown as ResultsProjection);

        expect([...doc.getMap('results').keys()]).toEqual(['_default:s1:roof']);
        expect(projectResults(doc)).toEqual({ '_default:s1:roof': { rating: 'D' } });
    });

    it('does not project an empty item map a document already holds for a meta key', () => {
        const doc = new Y.Doc();
        seedResultsDoc(doc, [{ findingKey: '_default:s1:roof' }]);
        doc.getMap<unknown>('results').set('_inspector_signature', new Y.Map<unknown>());

        expect(projectResults(doc)).toEqual({ '_default:s1:roof': {} });
    });
});

describe('persistReportResults keeps the row meta keys (#187)', () => {
    let db: TestDb;
    let sqlite: any;

    beforeEach(async () => {
        const setup = createTestDb();
        db = setup.db;
        sqlite = setup.sqlite;
        await setupSchema(sqlite);
        await db.insert(tenants).values({ id: 't1', slug: 't1', createdAt: new Date() } as any);
        await db.insert(inspections).values({ id: 'i1', tenantId: 't1', propertyAddress: '1 A St', date: '2026-01-01', status: 'requested', createdAt: new Date() } as any);
    });

    afterEach(() => sqlite.close());

    it('a persist of the document leaves the signature in the blob', async () => {
        await db.insert(inspectionResults).values({
            id: 'ir1', tenantId: 't1', inspectionId: 'i1', reportId: 'r1',
            data: { _inspector_signature: SIGNATURE, '_default:s1:roof': { rating: 'S' } },
            lastSyncedAt: new Date(0),
        } as any);

        await persistReportResults(db as any, 't1', 'i1', 'r1', { ydocState: new Uint8Array([1]), data: { '_default:s1:roof': { rating: 'D' } } });

        const row = await db.select().from(inspectionResults).where(eq(inspectionResults.id, 'ir1')).get();
        expect(row!.data).toEqual({ _inspector_signature: SIGNATURE, '_default:s1:roof': { rating: 'D' } });
    });
});
