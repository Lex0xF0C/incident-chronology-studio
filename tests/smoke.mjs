// Smoke test for Incident Chronology Studio.
// Run from the repository root:
//   npm install --no-save playwright && npx playwright install chromium
//   node tests/smoke.mjs
// It opens index.html from file://, so no server is needed. Nothing here is loaded by the app itself.
import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(join(root, 'index.html')).href;
let failed = 0, passed = 0;
const check = (name, ok, detail = '') => {
  if (ok) { passed++; console.log('  ok   ' + name); }
  else { failed++; console.log('  FAIL ' + name + (detail ? ' — ' + detail : '')); }
};

const browser = await chromium.launch();

async function open(viewport = { width: 1440, height: 900 }) {
  const page = await browser.newPage({ viewport, acceptDownloads: true });
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', r => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) requests.push(r.url()); });
  page.on('dialog', d => d.accept());
  await page.goto(url);
  return { page, errors, requests };
}
const cards = page => page.locator('#timelineList .card');
async function add(page, cat, summary, time = '2026-11-05T09:00') {
  await page.click(`.cat-btn[data-cat="${cat}"]`);
  await page.fill('#eventTime', time);
  await page.fill('#summary', summary);
  await page.click('#addBtn');
}

// ---------- 1. basics ----------
console.log('basics');
{
  const { page, errors, requests } = await open();
  check('page loads without console errors', errors.length === 0, errors.join(' | '));
  check('incident title starts empty', (await page.inputValue('#incTitle')) === '');
  check('save status shows Save JSON when empty', (await page.textContent('#saveStatus')).includes('Save JSON'));

  // validation
  await page.fill('#eventTime', '');
  await page.click('#addBtn');
  check('empty summary is flagged', await page.locator('#summary.invalid').count() === 1);
  check('empty time is flagged', await page.locator('#eventTime.invalid').count() === 1);
  check('error text visible', await page.isVisible('#summaryErr'));
  await page.fill('#summary', 'x');
  check('error clears on input', await page.locator('#summary.invalid').count() === 0);
  await page.fill('#summary', '');

  // add all five categories, one via Ctrl+Enter
  await add(page, 'OBSERVED_EVENT', 'Alert fired', '2026-11-05T09:00');
  await add(page, 'DECISION', 'Declare incident', '2026-11-05T09:10');
  await add(page, 'ACTION', 'Isolate host', '2026-11-05T09:20');
  await add(page, 'COMMUNICATION', 'Notify CISO', '2026-11-05T09:30');
  await page.click('.cat-btn[data-cat="CONTEXT_NOTE"]');
  await page.fill('#eventTime', '2026-11-05T09:40');
  await page.fill('#summary', 'Maybe more hosts');
  await page.press('#summary', 'Control+Enter');
  check('five entries added (incl. Ctrl+Enter)', await cards(page).count() === 5);
  check('save status shows unsaved', (await page.getAttribute('#saveStatus', 'class')).includes('st-dirty'));

  // filters
  await page.click('.chip[data-filter="DECISION"]');
  check('clicking a type shows only that type', await cards(page).count() === 1);
  check('count shows filtered / total', (await page.textContent('#itemCount')) === '1 / 5');
  await page.click('.chip[data-filter="ACTION"]');
  check('clicking another type adds it', await cards(page).count() === 2);
  await page.click('.chip[data-filter="ACTION"]');
  await page.click('.chip[data-filter="DECISION"]');
  check('removing the last type shows all', await cards(page).count() === 5);
  check('chip shows count', (await page.textContent('.chip[data-filter="ALL"] .cnt')) === '5');

  // edit highlight and save
  const y0 = await page.evaluate(() => scrollY);
  await page.evaluate(() => scrollTo(0, 600));
  await page.locator('#timelineList .card').nth(1).locator('[data-act="edit"]').click();
  check('editing card is highlighted', await page.locator('#timelineList .card.editing').count() === 1);
  check('no jump to top on wide screens', (await page.evaluate(() => scrollY)) > 0);
  await page.fill('#summary', 'Declare incident (edited)');
  await page.click('#addBtn');
  check('edit saved', (await page.textContent('#timelineList')).includes('Declare incident (edited)'));
  check('highlight cleared', await page.locator('#timelineList .card.editing').count() === 0);

  // promote note
  await page.locator('[data-act="promote"]').click();
  check('promote opens as observed event', (await page.getAttribute('.cat-btn[data-cat="OBSERVED_EVENT"]', 'aria-pressed')) === 'true');
  await page.click('#cancelEdit');
  check('cancel keeps the note', await page.locator('.card.cat-CONTEXT_NOTE').count() === 1);

  // delete
  await page.locator('#timelineList .card').first().locator('[data-act="del"]').click();
  check('delete works', await cards(page).count() === 4);

  // markdown and csv
  const md = await page.textContent('#markdownOutput');
  check('report has unconfirmed section', md.includes('Context & Potential Notes (Unconfirmed)'));
  await page.fill('#summary', '=HYPERLINK("x")');
  await page.fill('#eventTime', '2026-11-05T10:00');
  await page.click('#addBtn');
  const [csvDl] = await Promise.all([page.waitForEvent('download'), page.click('#dlCsvBtn')]);
  const csv = readFileSync(await csvDl.path(), 'utf8');
  check('csv neutralises formulas', csv.includes(`"'=HYPERLINK`));

  // save json → status → reload into fresh page
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#saveStatus')]);
  const jsonPath = await dl.path();
  check('save status shows saved', (await page.getAttribute('#saveStatus', 'class')).includes('st-saved'));
  const fresh = await open();
  await fresh.page.setInputFiles('#jsonFileInput', jsonPath);
  await fresh.page.waitForTimeout(200);
  check('JSON round trip restores entries', await cards(fresh.page).count() === 5);
  await fresh.page.close();

  check('no network requests', requests.length === 0, requests.join(' '));
  check('still no console errors', errors.length === 0, errors.join(' | '));
  await page.close();
}

// ---------- 2. hostile import ----------
console.log('hostile import');
{
  const { page, errors } = await open();
  const dir = mkdtempSync(join(tmpdir(), 'ics-'));
  const f = join(dir, 'evil.json');
  writeFileSync(f, JSON.stringify({ app: 'x', schemaVersion: 5, template: { id: '<img src=x onerror=alert(1)>', na: { '__proto__': 'x' } },
    items: [{ id: '"><script>alert(1)</script>', category: 'OBSERVED_EVENT', time: '2026-11-05T09:00', phase: '<b>', milestone: 'evil', slot: 'constructor', summary: '<img src=x onerror=window.__pwned=1>' },
            { category: 'NOPE', time: '2026-11-05T09:00', summary: 'dropped' }] }));
  await page.setInputFiles('#jsonFileInput', f);
  await page.waitForTimeout(200);
  check('only valid entry kept', await cards(page).count() === 1);
  check('no injected element', await page.locator('#timelineList img').count() === 0);
  check('script did not run', !(await page.evaluate(() => window.__pwned)));
  await page.setInputFiles('#jsonFileInput', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{not json') });
  await page.waitForTimeout(200);
  check('malformed JSON leaves state untouched', await cards(page).count() === 1);
  check('no console errors', errors.length === 0, errors.join(' | '));
  await page.close();
}

// ---------- 3. Japanese, sample, guide, modal ----------
console.log('japanese, sample, guide, modal');
{
  const { page, errors } = await open();
  await page.click('#langToggle');
  check('language toggle marks Japanese', (await page.innerHTML('#langToggle')).includes('<b>日本語</b>'));
  await page.click('#sampleBtn');
  check('Japanese sample loads', await cards(page).count() > 5);
  check('guide board renders', await page.locator('#guideBoard .gi').count() > 10);
  await page.click('#hintBtn');
  check('hint toggle off', (await page.getAttribute('#hintBtn', 'aria-pressed')) === 'false');
  const md = await page.textContent('#markdownOutput');
  check('report in Japanese', md.includes('主要マイルストーンと所要時間'));
  await page.click('#openGuide');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  check('focus stays in modal', await page.evaluate(() => document.getElementById('guideModal').contains(document.activeElement)));
  await page.keyboard.press('Escape');
  check('Escape closes modal', !(await page.getAttribute('#guideModal', 'class')).includes('active'));
  check('no console errors', errors.length === 0, errors.join(' | '));
  await page.close();
}

// ---------- 4. narrow screen ----------
console.log('narrow screen');
{
  const { page, errors } = await open({ width: 390, height: 844 });
  await page.click('#sampleBtn');
  await page.locator('#timelineList .card').nth(2).locator('[data-act="edit"]').click();
  await page.waitForTimeout(1500);
  const top = await page.evaluate(() => document.getElementById('formPanel').getBoundingClientRect().top);
  check('edit brings the form into view', top > -50 && top < 300, 'top=' + top);
  check('no horizontal scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  check('no console errors', errors.length === 0, errors.join(' | '));
  await page.close();
}

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
