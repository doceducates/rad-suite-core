import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

import { getUserHmisCredentials } from '../src/services/auth.service';
const sessionManager = require('../hmis-gateway/src/core/session-manager');

async function main() {
    const creds = await getUserHmisCredentials('usr_admin_mudassir');
    await sessionManager.withSession(creds, async (page: any) => {
        await page.goto('https://hmis.punjab.gov.pk/radiology/proceeded-patients', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(2000);

        const filters = await page.evaluate(`(() => {
            const getVal = (sel) => {
                const el = document.querySelector(sel);
                return el ? el.value : null;
            };
            return {
                subCategory: getVal('select#sub_category, select[wire\\\\:model="searchSubCategory"], select[name="sub_category"]'),
                timeList: getVal('select[wire\\\\:model="time_list"], select[name="time_list"]'),
                fromDate: getVal('#from-date-datetimepicker'),
                toDate: getVal('#to-date-datetimepicker'),
                status: getVal('select[wire\\\\:model="searchStatus"]'),
                totalRecords: document.querySelector('h5') ? document.querySelector('h5').innerText : '',
                tableRowsCount: document.querySelectorAll('tbody tr').length
            };
        })()`);
        console.log("Current page filters & state:", JSON.stringify(filters, null, 2));

        console.log("Filling MRN 1920231344189...");
        await page.fill('input[placeholder*="MRN" i]', '1920231344189');
        await page.click('button.btn-theme-green, button:has-text("Search")');
        await page.waitForTimeout(3000);

        const searchResult = await page.evaluate(`(() => {
            return {
                totalRecords: document.querySelector('h5') ? document.querySelector('h5').innerText : '',
                tableRowsCount: document.querySelectorAll('tbody tr').length,
                rows: Array.from(document.querySelectorAll('tbody tr')).map(r => r.innerText.trim().replace(/\\s+/g, ' '))
            };
        })()`);
        console.log("Search Result for Tanveer MRN 1920231344189:", JSON.stringify(searchResult, null, 2));
    });
}

main().catch(console.error);
