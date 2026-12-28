/**
 * Desktop editor header: the property address stays readable (#218).
 *
 * The address is the only flexible thing in the row, so every control that
 * joins at a breakpoint takes its width from it. Only a real browser can
 * measure that, with the save status showing and in the longer language.
 *
 * Run: npx playwright test --project=editor-header
 */
import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { csrfHeaders } from './helpers/csrf';

const BASE_URL = 'http://127.0.0.1:8789';
const ADMIN = { email: 'admin@autotest.com', password: 'Password123!' };
const ADDRESS = '14827 Northwest Huntersville-Concord Meadow Creek Parkway, Charlotte';
// Common screens, and both sides of every width where a control joins the row.
const WIDTHS = [1024, 1100, 1279, 1280, 1366, 1399, 1400, 1440, 1536, 1700, 1759, 1760, 1919, 1920, 2199, 2200, 2399, 2400];
const MIN_ADDRESS_PX = 160;

/** Reads the header row: the address's width, and any control that overlaps or leaves the row. */
function measure(page: Page) {
    return page.locator('div.fixed.top-0.z-40 > div').evaluate((bar, address) => {
        const title = [...bar.querySelectorAll('div')].find((d) => !d.children.length && d.textContent?.trim() === address)!;
        const shown = [title, ...bar.querySelectorAll('button, input, a, span.ring-1')]
            .map((el) => ({ name: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim(), box: el.getBoundingClientRect() }))
            .filter(({ box }) => box.width > 0)
            .sort((a, b) => a.box.left - b.box.left);
        const problems = shown.flatMap(({ name, box }, i) => {
            const next = shown[i + 1];
            if (box.right > window.innerWidth) return [`${name} leaves the window`];
            return next && next.box.left < box.right - 1 ? [`${name} overlaps ${next.name}`] : [];
        });
        return { width: title.clientWidth, full: title.scrollWidth <= title.clientWidth, problems };
    }, ADDRESS);
}

test.describe.serial('Desktop editor header', () => {
    let token = '';
    let editUrl = '';

    test('SETUP: an inspection with a long address', async ({ request }) => {
        const login = await request.post(`${BASE_URL}/api/auth/login`, { data: ADMIN, headers: csrfHeaders().headers });
        expect(login.status()).toBe(200);
        token = /__Host-inspector_token=([^;]+)/.exec(login.headers()['set-cookie'] ?? '')?.[1] ?? '';
        const headers = { Authorization: `Bearer ${token}` };

        const tpl = await request.post(`${BASE_URL}/api/inspections/templates`, {
            headers,
            data: {
                name: 'Editor Header Template',
                schema: {
                    schemaVersion: 2,
                    sections: [{
                        id: 'sec_water', title: 'Water', items: [
                            { id: 'itm_heater', label: 'Tank heater', type: 'rich', ratingOptions: ['Inspected', 'Repair'], tabs: { information: [], limitations: [], defects: [] } },
                        ],
                    }],
                },
            },
        });
        const templateId = (await tpl.json()).data?.template?.id;
        expect(templateId, 'template created').toBeTruthy();

        const res = await request.post(`${BASE_URL}/api/inspections`, {
            headers,
            data: { propertyAddress: ADDRESS, clientName: 'Header Tester', clientEmail: 'header@autotest.com', templateId },
        });
        const { data } = await res.json();
        const id = data?.inspection?.id ?? data?.id;
        expect(id, 'inspection created').toBeTruthy();
        editUrl = `${BASE_URL}/inspections/${id}/edit`;
    });

    for (const [locale, saved] of [['en', 'Saved'], ['es-419', 'Guardado']] as const) {
        test(`the address keeps its room at every desktop width (${locale})`, async ({ page }) => {
            // Cookies, not a header: only the cookie jar reaches the collab WebSocket.
            await page.context().addCookies([['__Host-inspector_token', token], ['PARAGLIDE_LOCALE', locale]].map(
                ([name, value]) => ({ name, value, domain: '127.0.0.1', path: '/', secure: true }),
            ));
            await page.setViewportSize({ width: 1920, height: 800 });
            await page.goto(editUrl, { waitUntil: 'networkidle' });
            const status = page.locator('div.fixed.top-0.z-40').getByText(saved, { exact: true });

            // The left side is widest with the save status showing. Ctrl+S answers
            // once the report's live document is connected, and the status then stays.
            await expect(async () => {
                await page.keyboard.press('Control+s');
                await expect(status).toBeVisible({ timeout: 500 });
            }).toPass({ timeout: 15000 });

            for (const width of WIDTHS) {
                await page.setViewportSize({ width, height: 800 });
                await expect(status, `save status at ${width}px`).toBeVisible();
                const { width: room, full, problems } = await measure(page);
                expect.soft(problems, `header at ${width}px`).toEqual([]);
                expect.soft(full || room >= MIN_ADDRESS_PX, `address has ${room}px at ${width}px`).toBe(true);
            }
        });
    }
});
