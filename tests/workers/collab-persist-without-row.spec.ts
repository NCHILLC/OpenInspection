/**
 * The collab document must land in D1 even when no `inspection_results` row
 * exists yet.
 *
 * persist() UPDATEs that row. An UPDATE that matches nothing is not an error —
 * it silently affects zero rows — and `createInspection` never inserts the row,
 * so for any inspection made through the New Inspection wizard every flush was a
 * no-op. The editor looked perfectly healthy the whole time: the socket said
 * "Connected", the rating pills filled in, the Issues counter moved. All of it
 * lived in the browser's IndexedDB and the DO's own storage; D1 held nothing,
 * and a published report carried no ratings at all.
 *
 * The existing suites never caught it because their helper is called
 * `ensureResultsRow` — the tests create the row first, so they assert the happy
 * path of a precondition production does not guarantee. This spec is the one
 * that does NOT create it.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { INSPECTION_RESULTS_TEST_DDL } from '../helpers/inline-ddl';
import { env, runInDurableObject } from 'cloudflare:test';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as encoding from 'lib0/encoding';
import type { InspectionDocDO } from '../../server/durable-objects/inspection-doc';
import { seedResultsDoc, applyItemPatch } from '../../server/lib/collab/results-doc';

const b = env as unknown as {
    DB: D1Database;
    INSPECTION_DOC: DurableObjectNamespace<InspectionDocDO>;
};

const TENANT = 'tenant-persist-no-row';
const FINDING_KEY = '_default:sec1:item1';
const MSG_SYNC = 0;

interface DOInternals {
    doc: Y.Doc;
    tenantId: string | null;
    inspectionId: string | null;
    reportId: string | null;
    identityPersisted: boolean;
    alarm(): Promise<void>;
    persist(): Promise<void>;
    webSocketMessage(ws: WebSocket, data: ArrayBuffer): Promise<void>;
    fetch(req: Request): Promise<Response>;
}

async function seedSchema(): Promise<void> {
    await b.DB.exec(INSPECTION_RESULTS_TEST_DDL);
    // Resolving which row is whose looks the inspection's primary report up.
    await b.DB.exec('CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, inspection_id TEXT NOT NULL, kind TEXT NOT NULL);');
}

async function clearResults(): Promise<void> {
    await b.DB.exec('DELETE FROM inspection_results;');
}

function encodeUpdate(update: Uint8Array): Uint8Array {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SYNC);
    syncProtocol.writeUpdate(enc, update);
    return encoding.toUint8Array(enc);
}

async function readRow(inspectionId: string) {
    return b.DB
        .prepare('SELECT data, ydoc_state FROM inspection_results WHERE tenant_id = ? AND inspection_id = ?')
        .bind(TENANT, inspectionId)
        .first<{ data: string; ydoc_state: ArrayBuffer | null }>();
}

describe('collab persistence with no pre-existing inspection_results row', () => {
    beforeAll(seedSchema);
    beforeEach(clearResults);

    it('creates the row and stores the projection instead of silently dropping the edit', async () => {
        const inspectionId = 'insp-no-row-' + crypto.randomUUID().slice(0, 8);
        // Deliberately NOT calling any ensureResultsRow helper: this is the state
        // an inspection is in right after the New Inspection wizard creates it.
        expect(await readRow(inspectionId)).toBeNull();

        const stub = b.INSPECTION_DOC.get(b.INSPECTION_DOC.idFromName(`${TENANT}:${inspectionId}`));
        await runInDurableObject(stub, async (instance: InspectionDocDO) => {
            const io = instance as unknown as DOInternals;
            io.tenantId = TENANT;
            io.inspectionId = inspectionId;
            io.reportId = `rpt-${inspectionId}`;
            io.identityPersisted = true;

            seedResultsDoc(io.doc, [{ findingKey: FINDING_KEY }]);

            const client = new Y.Doc();
            Y.applyUpdate(client, Y.encodeStateAsUpdate(io.doc));
            applyItemPatch(client, FINDING_KEY, 'rating', 'Defect');
            await io.webSocketMessage(
                {} as WebSocket,
                encodeUpdate(Y.encodeStateAsUpdate(client)).buffer as ArrayBuffer,
            );

            await io.persist();
        });

        const row = await readRow(inspectionId);
        expect(row, 'persist() must create the row it writes to').not.toBeNull();
        const data = JSON.parse(row!.data) as Record<string, { rating?: string }>;
        expect(data[FINDING_KEY]?.rating).toBe('Defect');
        // The binary doc state travels too, so a later hydrate resumes cleanly.
        expect(row!.ydoc_state).toBeTruthy();
    });

    it('keeps updating the same row on later flushes rather than inserting twice', async () => {
        const inspectionId = 'insp-no-row-twice-' + crypto.randomUUID().slice(0, 8);
        const stub = b.INSPECTION_DOC.get(b.INSPECTION_DOC.idFromName(`${TENANT}:${inspectionId}`));

        await runInDurableObject(stub, async (instance: InspectionDocDO) => {
            const io = instance as unknown as DOInternals;
            io.tenantId = TENANT;
            io.inspectionId = inspectionId;
            io.reportId = `rpt-${inspectionId}`;
            io.identityPersisted = true;
            seedResultsDoc(io.doc, [{ findingKey: FINDING_KEY }]);

            const client = new Y.Doc();
            Y.applyUpdate(client, Y.encodeStateAsUpdate(io.doc));
            applyItemPatch(client, FINDING_KEY, 'rating', 'Monitor');
            await io.webSocketMessage({} as WebSocket, encodeUpdate(Y.encodeStateAsUpdate(client)).buffer as ArrayBuffer);
            await io.persist();

            applyItemPatch(client, FINDING_KEY, 'rating', 'Satisfactory');
            await io.webSocketMessage({} as WebSocket, encodeUpdate(Y.encodeStateAsUpdate(client)).buffer as ArrayBuffer);
            await io.persist();
        });

        const count = await b.DB
            .prepare('SELECT COUNT(*) AS n FROM inspection_results WHERE tenant_id = ? AND inspection_id = ?')
            .bind(TENANT, inspectionId)
            .first<{ n: number }>();
        expect(count?.n).toBe(1);

        const row = await readRow(inspectionId);
        const data = JSON.parse(row!.data) as Record<string, { rating?: string }>;
        expect(data[FINDING_KEY]?.rating).toBe('Satisfactory');
    });

    it('a document with no report id saves nothing to D1, alarm included', async () => {
        const inspectionId = 'insp-legacy-identity-' + crypto.randomUUID().slice(0, 8);
        const stub = b.INSPECTION_DOC.get(b.INSPECTION_DOC.idFromName(`${TENANT}:${inspectionId}`));

        await runInDurableObject(stub, async (instance: InspectionDocDO) => {
            const io = instance as unknown as DOInternals;
            io.tenantId = TENANT;
            io.inspectionId = inspectionId;
            io.identityPersisted = true;

            await io.alarm();
        });

        expect(await readRow(inspectionId)).toBeNull();
    });
});

/**
 * The publish path reads `inspection_results.data` out of D1 — the readiness
 * gate and the frozen report_versions snapshot both do. The DO only projects
 * into D1 on a 1 s debounce (PERSIST_DEBOUNCE_MS) or on the last disconnect, so
 * an edit made a moment before Publish was invisible to both: the gate passed a
 * report it had not seen, and the signed snapshot froze without the last edit.
 * `POST /flush` is the seam the publish route awaits so that cannot happen.
 */
describe('POST /flush', () => {
    beforeAll(seedSchema);
    beforeEach(clearResults);

    it('projects the current doc into D1 without waiting for the debounce', async () => {
        const inspectionId = 'insp-flush-' + crypto.randomUUID().slice(0, 8);
        const stub = b.INSPECTION_DOC.get(b.INSPECTION_DOC.idFromName(`${TENANT}:${inspectionId}`));

        await runInDurableObject(stub, async (instance: InspectionDocDO) => {
            const io = instance as unknown as DOInternals;
            io.tenantId = TENANT;
            io.inspectionId = inspectionId;
            io.reportId = `rpt-${inspectionId}`;
            io.identityPersisted = true;
            seedResultsDoc(io.doc, [{ findingKey: FINDING_KEY }]);

            const client = new Y.Doc();
            Y.applyUpdate(client, Y.encodeStateAsUpdate(io.doc));
            applyItemPatch(client, FINDING_KEY, 'rating', 'Defect');
            // The edit arrives and schedules the debounced persist. NOTHING is
            // awaited here on purpose: this is the state the doc is in when the
            // inspector clicks Publish a beat after typing.
            await io.webSocketMessage(
                {} as WebSocket,
                encodeUpdate(Y.encodeStateAsUpdate(client)).buffer as ArrayBuffer,
            );

            const res = await io.fetch(new Request('https://do/flush', { method: 'POST' }));
            expect(res.status).toBe(204);
        });

        const row = await readRow(inspectionId);
        expect(row, '/flush must write the projection D1 readers depend on').not.toBeNull();
        const data = JSON.parse(row!.data) as Record<string, { rating?: string }>;
        expect(data[FINDING_KEY]?.rating).toBe('Defect');
    });

    // #144 side finding: publish flushes EVERY report, including one nobody ever
    // opened in the live editor. Such an object starts with an empty document, and
    // writing that over D1 erased every finding the report held.
    it('leaves D1 alone when the document was never opened', async () => {
        const inspectionId = 'insp-flush-fresh-' + crypto.randomUUID().slice(0, 8);
        const reportId = `rpt-${inspectionId}`;
        await b.DB
            .prepare('INSERT INTO inspection_results (id, tenant_id, inspection_id, report_id, data, last_synced_at) VALUES (?, ?, ?, ?, ?, 0)')
            .bind(crypto.randomUUID(), TENANT, inspectionId, reportId, JSON.stringify({ [FINDING_KEY]: { rating: 'Defect' } }))
            .run();

        const stub = b.INSPECTION_DOC.get(b.INSPECTION_DOC.idFromName(`${TENANT}:${reportId}`));
        const res = await stub.fetch('https://do/flush', {
            method: 'POST',
            headers: { 'x-tenant-id': TENANT, 'x-inspection-id': inspectionId, 'x-report-id': reportId },
        });
        expect(res.status).toBe(204);

        const data = JSON.parse((await readRow(inspectionId))!.data) as Record<string, { rating?: string }>;
        expect(data[FINDING_KEY]?.rating, 'a flush of an unopened document must not erase the findings').toBe('Defect');
    });

    it('refuses a GET — flushing is a write', async () => {
        const inspectionId = 'insp-flush-get-' + crypto.randomUUID().slice(0, 8);
        const stub = b.INSPECTION_DOC.get(b.INSPECTION_DOC.idFromName(`${TENANT}:${inspectionId}`));
        await runInDurableObject(stub, async (instance: InspectionDocDO) => {
            const io = instance as unknown as DOInternals;
            io.tenantId = TENANT;
            io.inspectionId = inspectionId;
            io.identityPersisted = true;
            const res = await io.fetch(new Request('https://do/flush'));
            expect(res.status).toBe(405);
        });
    });
});
