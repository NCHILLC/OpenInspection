/**
 * ISN report-link push. The response bodies below are the ones ISN sent on
 * 2026-09-18 (ids replaced); every one arrived with HTTP 200, errors included.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isnCall, isnConfig, IsnError, isnOrderPageUrl } from '../../../server/services/isn/api-base';
import { addReportLinkToIsnOrder, completeIsnOrder } from '../../../server/services/isn/report-link-sync';

const cfg = { domain: 'https://inspectionsupport.com', companyKey: 'co', accessKey: 'isn-access-7Qm2xKd', secretKey: 'isn-secret-9Zp4vLc' };
const ORDER = '11111111-2222-4333-8444-555555555555';
const ROW = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

/** Answers like ISN. `files` is what /orderfiles lists for the new row. */
function stubIsn(opts: { files?: 'shown' | 'hidden' | 'absent'; addreporturl?: 'ok' | 'error' } = {}) {
    const calls: Array<{ method: string; url: URL; body: unknown }> = [];
    vi.stubGlobal('fetch', vi.fn((input: string, init: RequestInit) => {
        const url = new URL(input);
        calls.push({ method: init.method ?? 'GET', url, body: init.body });
        const path = url.pathname.replace('/co/rest', '');
        const json =
            path === '/order/55' ? { status: 'ok', order: { id: ORDER, oid: 55 } }
            : path === '/orders/addreporturl' ? (opts.addreporturl === 'error'
                ? { status: 'error', message: 'you must provide a url for the report' }
                : { status: 'ok', url: url.searchParams.get('url'), id: ROW, message: '' })
            : path === '/orderfiles' ? { status: 'ok', files: opts.files === 'absent' ? [] : [{ id: ROW, oid: 55, order_id: ORDER, show: opts.files !== 'hidden', public_access: true }] }
            : { status: 'error', message: 'missing or invalid action specified' };
        return Promise.resolve(new Response(JSON.stringify(json), { status: 200 }));
    }));
    return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('addReportLinkToIsnOrder', () => {
    it('resolves the order number, sends the fields in the query string with no body, and returns the row id', async () => {
        const calls = stubIsn();
        await expect(addReportLinkToIsnOrder(cfg, '55', 'https://x.test/r?token=t', 'Home Inspection')).resolves.toBe(ROW);
        const put = calls.find((c) => c.method === 'PUT')!;
        expect(put.url.origin + put.url.pathname).toBe('https://inspectionsupport.com/co/rest/orders/addreporturl');
        expect(Object.fromEntries(put.url.searchParams)).toEqual({ id: ORDER, url: 'https://x.test/r?token=t', title: 'Home Inspection', public: 'true' });
        expect(put.body).toBeUndefined();
    });

    it('treats HTTP 200 with status "error" as a failure, keeping ISN\'s words', async () => {
        stubIsn({ addreporturl: 'error' });
        await expect(addReportLinkToIsnOrder(cfg, '55', 'u', 't')).rejects.toThrow('you must provide a url for the report');
    });

    it('fails when the new row cannot be read back', async () => {
        stubIsn({ files: 'absent' });
        await expect(addReportLinkToIsnOrder(cfg, '55', 'u', 't')).rejects.toThrow('not on order 55');
    });

    it('fails when the row is listed but deleted (ISN keeps it with show:false)', async () => {
        stubIsn({ files: 'hidden' });
        await expect(addReportLinkToIsnOrder(cfg, '55', 'u', 't')).rejects.toThrow('not on order 55');
    });

    it('names an unknown order instead of writing to anything', async () => {
        const calls = stubIsn();
        await expect(addReportLinkToIsnOrder(cfg, '999', 'u', 't')).rejects.toThrow('missing or invalid action specified');
        expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    });
});

/** ISN's order read before and after completion. `after` is what the read-back says. */
function stubComplete(opts: { before: 'yes' | 'no'; after?: 'yes' | 'no' }) {
    const calls: Array<{ method: string; url: URL }> = [];
    let completed = false;
    vi.stubGlobal('fetch', vi.fn((input: string, init: RequestInit) => {
        const url = new URL(input);
        const method = init.method ?? 'GET';
        calls.push({ method, url });
        const path = url.pathname.replace('/co/rest', '');
        if (path === '/order/complete' && method === 'POST') completed = true;
        const complete = completed ? (opts.after ?? 'yes') : opts.before;
        const json =
            path === '/order/55' ? { status: 'ok', order: { id: ORDER, oid: 55, complete } }
            : path === '/order/complete' ? { status: 'ok', message: '', reportnumber: null }
            : { status: 'error', message: 'missing or invalid action specified' };
        return Promise.resolve(new Response(JSON.stringify(json), { status: 200 }));
    }));
    return calls;
}

describe('completeIsnOrder', () => {
    it('completes an open order by its ISN id and confirms it by reading it back', async () => {
        const calls = stubComplete({ before: 'no' });
        await expect(completeIsnOrder(cfg, '55')).resolves.toBe(true);
        const post = calls.find((c) => c.method === 'POST')!;
        expect(post.url.pathname).toBe('/co/rest/order/complete');
        expect(Object.fromEntries(post.url.searchParams)).toEqual({ id: ORDER });
        expect(calls.filter((c) => c.method === 'GET')).toHaveLength(2);
    });

    it('leaves an order that is already complete alone, so a republish does not resend ISN emails', async () => {
        const calls = stubComplete({ before: 'yes' });
        await expect(completeIsnOrder(cfg, '55')).resolves.toBe(false);
        expect(calls.some((c) => c.method === 'POST')).toBe(false);
    });

    it('fails when ISN accepts the completion but the order still reads as not complete', async () => {
        stubComplete({ before: 'no', after: 'no' });
        await expect(completeIsnOrder(cfg, '55')).rejects.toThrow('order 55 is not complete');
    });

    it('names an unknown order instead of completing anything', async () => {
        const calls = stubComplete({ before: 'no' });
        await expect(completeIsnOrder(cfg, '999')).rejects.toThrow('missing or invalid action specified');
        expect(calls.some((c) => c.method === 'POST')).toBe(false);
    });
});

describe('isnCall', () => {
    it('reports a non-JSON answer as such, with the HTTP status', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('<html>502</html>', { status: 502 }))));
        const err = await isnCall(cfg, 'GET', '/me').catch((e: unknown) => e);
        expect(err).toBeInstanceOf(IsnError);
        expect((err as IsnError).httpStatus).toBe(502);
        expect((err as IsnError).isnMessage).toContain('non-JSON');
    });
});

describe('isnConfig', () => {
    it('is off unless all four are set — there is no default domain', () => {
        expect(isnConfig({ ISN_COMPANY_KEY: 'co', ISN_ACCESS_KEY: 'isn-access-7Qm2xKd', ISN_SECRET_KEY: 'isn-secret-9Zp4vLc' })).toBeNull();
        expect(isnConfig({ ISN_DOMAIN: 'https://inspectionsupport.com/', ISN_COMPANY_KEY: 'co', ISN_ACCESS_KEY: 'isn-access-7Qm2xKd', ISN_SECRET_KEY: 'isn-secret-9Zp4vLc' })).toEqual(cfg);
    });
});

describe('isnOrderPageUrl', () => {
    it("rebuilds the link ISN shows for an order (NCHI's order 139, taken from the address bar)", async () => {
        expect(await isnOrderPageUrl({ domain: 'https://inspectionsupport.com', companyKey: 'newcharlottehome' }, '139'))
            .toBe('https://inspectionsupport.com/newcharlottehome/order/view?pq=eJxLtDK0qi62MrZSys9MUbLOtDI0trSuBQBJXwZP');
    });

    it('URL-encodes base64 padding, and gives no link for a non-numeric order number', async () => {
        expect(await isnOrderPageUrl(cfg, '1234')).toBe('https://inspectionsupport.com/co/order/view?pq=eJxLtDK0qi62MrZSys9MUbLOtDI0MjaxrgUAT3UGfA%3D%3D');
        expect(await isnOrderPageUrl(cfg, 'A-12')).toBeNull();
    });
});
