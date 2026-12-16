// Browser smoke test: the acceptance pass over spec section 11 (D8). Run with: npm run test:ui
// Needs Playwright, a dev-time tool: npm install --no-save playwright esbuild (esbuild is for the demo build).
// It starts the real server on a free port with a temp database and sample data, drives Chrome or Chromium
// through every route and flow, and fails on any console error, page error or failed check.
// Screenshots go to a temp directory, which is printed at the end.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { numberTiles } from '../public/js/numbers-model.js';

let playwright;
try {
  playwright = await import('playwright');
} catch {
  console.error('The browser test needs Playwright. Install it with: npm install --no-save playwright');
  process.exit(1);
}
const { chromium } = playwright;

// The demo check builds demo/dist/index.html, which needs esbuild. Say so now, not at the end of a long run.
try {
  await import('esbuild');
} catch {
  console.error('The browser test builds the demo, which needs esbuild. Install it with: npm install --no-save esbuild');
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inward-ui-'));
const shots = path.join(workDir, 'screenshots');
fs.mkdirSync(shots);

const failures = [];
const consoleProblems = [];

// ---- small helpers ----------------------------------------------------------------------------

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

async function check(name, fn) {
  try {
    await fn();
    console.log(`  ok    ${name}`);
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
    console.log(`  FAIL  ${name}\n        ${error.message.split('\n')[0]}`);
  }
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

async function startServer() {
  const port = await freePort();
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DB_PATH: path.join(workDir, 'app.db'), SAMPLE_DATA: 'true' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stderr.on('data', (chunk) => { output += chunk; });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => {
      output += chunk;
      if (output.includes('is running')) resolve();
    });
    child.once('exit', () => reject(new Error(`The server stopped before it was ready:\n${output}`)));
  });
  return { child, url: `http://127.0.0.1:${port}` };
}

// Playwright's own Chromium first, then a browser already on the machine.
async function launchBrowser() {
  const attempts = [{}, ...['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].map((executablePath) => ({ executablePath }))];
  for (const options of attempts) {
    if (options.executablePath && !fs.existsSync(options.executablePath)) continue;
    try {
      return await chromium.launch({ headless: true, ...options });
    } catch {
      // try the next one
    }
  }
  // thrown, not process.exit, so the run's finally still stops the server
  throw new Error('No browser found. Run: npx playwright install chromium (or install Google Chrome or Chromium).');
}

async function newPage(browser, { width = 1440, height = 900, colorScheme = 'light', reducedMotion = 'no-preference', label }) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme, reducedMotion });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') consoleProblems.push(`[${label}] console: ${message.text()}`);
  });
  page.on('pageerror', (error) => consoleProblems.push(`[${label}] page error: ${error.message}`));
  return page;
}

// A check that breaks something on purpose logs errors for it; drop those from `from` on, keep any other.
function forgiveProvoked(from, pattern) {
  for (let i = consoleProblems.length - 1; i >= from; i--) if (pattern.test(consoleProblems[i])) consoleProblems.splice(i, 1);
}

async function open(page, base, hash = '') {
  await page.goto(`${base}/${hash}`);
  await page.waitForSelector('#main :is(.home, .thought-page .thought-grid, .numbers, .missing)');
  await page.waitForTimeout(150);
}

// A leaked null, undefined or NaN in the visible text means a field was printed without a fallback.
async function expectCleanText(page, where) {
  expect(!(await page.locator('.missing').count()), `${where} shows the "can’t load" or "isn’t here" page`);
  const text = await page.locator('body').innerText();
  const leak = text.match(/\b(null|undefined|NaN)\b/);
  expect(!leak, `"${leak?.[0]}" is showing on ${where}`);
  for (const selector of ['.books', '.quote']) {
    const area = page.locator(selector).first();
    if (await area.count()) expect((await area.innerText()).trim().length > 0, `${selector} is empty on ${where}`);
  }
}

const nodeTransform = (page, id) => page.locator(`.node.sym-${id}`).getAttribute('transform');
const position = async (page, id) => (await nodeTransform(page, id)).match(/-?[\d.]+/g).map(Number);
const feelingCount = async (page) => Number(await page.locator('.entry-number').innerText());
const hashOf = (page) => page.evaluate(() => location.hash);

async function fillLayer(page, title) {
  await page.locator('.layer-title').fill(title);
  await page.locator('.layer-details').fill(`${title}, in more words.`);
}

// ---- checks -----------------------------------------------------------------------------------

async function sweepRoutes(browser, base, thoughtId) {
  const routes = [['home', ''], ['numbers', '#numbers'], ['new', '#new'], ['new-sloth', '#new-sloth'], ['thought', `#thought-${thoughtId}`], ['unknown-symbol', '#new-dragon']];
  const passes = [
    ...[1440, 900, 390].flatMap((width) => ['light', 'dark'].map((colorScheme) => ({ width, colorScheme, reducedMotion: 'no-preference' }))),
    { width: 1440, colorScheme: 'light', reducedMotion: 'reduce' },
  ];
  for (const { width, colorScheme, reducedMotion } of passes) {
    const reduced = reducedMotion === 'reduce';
    const label = `${width}-${colorScheme}${reduced ? '-reduced' : ''}`;
    const page = await newPage(browser, { width, height: width === 390 ? 844 : 900, colorScheme, reducedMotion, label });
    for (const [name, hash] of routes) {
      await check(`${name} at ${width}px, ${colorScheme}${reduced ? ', reduced motion' : ''}`, async () => {
        await open(page, base, hash);
        await expectCleanText(page, `${name} at ${width}px`);
        await page.waitForTimeout(600); // let the page entrance finish so the screenshot shows the page
        await page.screenshot({ path: path.join(shots, `${name}-${label}.png`), fullPage: true });
      });
    }
    await page.context().close();
  }
}

async function checkRing(browser, base) {
  const page = await newPage(browser, { label: 'ring' });
  await check('the wheel spins up on the first load', async () => {
    await page.goto(base);
    await page.waitForSelector('.node');
    const speed = await page.evaluate(async () => {
      const angle = () => {
        const [x, y] = document.querySelector('.node.sym-avarice').getAttribute('transform').match(/-?[\d.]+/g).map(Number);
        return (Math.atan2(y - 320, x - 320) * 180) / Math.PI;
      };
      const before = angle();
      await new Promise((resolve) => setTimeout(resolve, 200));
      return ((((angle() - before + 540) % 360) - 180)) / 0.2;
    });
    expect(speed > 40, `the first ring should start fast (150 degrees a second settling to 16), measured ${speed.toFixed(0)}`);
  });
  await open(page, base);
  await check('the ring has seven symbols that turn clockwise', async () => {
    expect((await page.locator('.node[role="button"]').count()) === 7, 'expected seven symbol buttons');
    const angle = async () => {
      const [x, y] = await position(page, 'avarice');
      return (Math.atan2(y - 320, x - 320) * 180) / Math.PI;
    };
    await page.waitForTimeout(1500); // past the spin-up
    const before = await angle();
    await page.waitForTimeout(1000);
    const turned = (((await angle()) - before + 540) % 360) - 180;
    expect(turned > 3 && turned < 40, `avarice moved ${turned.toFixed(1)} degrees in a second; expected clockwise, about 16`);
    expect((await page.locator('.node-turn').first().getAttribute('transform')).startsWith('rotate('), 'animals should turn with the wheel');
  });
  await check('pointing at a symbol shows its name tag and slows the wheel', async () => {
    const tag = page.locator('.node.sym-envy .node-label');
    expect(Number(await tag.evaluate((el) => getComputedStyle(el).opacity)) < 0.1, 'the name tag should be hidden until you point at it');
    await page.locator('.node.sym-envy').hover({ force: true });
    await page.waitForTimeout(400);
    expect(Number(await tag.evaluate((el) => getComputedStyle(el).opacity)) > 0.9, 'the name tag did not appear');
    expect((await tag.textContent()).trim() === 'Envy', 'the name tag should read Envy');
    const [x1, y1] = await position(page, 'avarice');
    await page.waitForTimeout(1000);
    const [x2, y2] = await position(page, 'avarice');
    const moved = Math.hypot(x2 - x1, y2 - y1);
    expect(moved < 40, `the wheel should slow while pointing (avarice moved ${moved.toFixed(1)} units in a second)`);
  });
  await check('an empty symbol (lust) goes straight to #new-lust', async () => {
    expect((await page.locator('.node.sym-lust.empty').count()) === 1, 'lust should be empty in the sample data');
    await page.locator('.node.sym-lust').click({ force: true });
    await page.waitForFunction(() => location.hash === '#new-lust');
    await page.waitForSelector('.thought-page .thought-grid');
    expect((await page.locator('.thought-meta').innerText()).includes('A new seed on Lust'), 'the meta line should name Lust');
  });
  await check('a symbol with entries opens its sheet', async () => {
    await open(page, base);
    await page.locator('.node.sym-pride').click({ force: true });
    await page.waitForSelector('dialog[open]');
    expect((await page.locator('dialog[open] h2').innerText()) === 'Pride', 'the sheet should be titled Pride');
    await page.keyboard.press('Escape');
  });
  await page.context().close();
}

async function checkReducedMotion(browser, base, thoughtId) {
  const page = await newPage(browser, { reducedMotion: 'reduce', label: 'reduced-motion' });
  await check('with reduced motion nothing turns and every animal stands upright', async () => {
    await open(page, base);
    const before = await nodeTransform(page, 'avarice');
    await page.waitForTimeout(1200);
    expect((await nodeTransform(page, 'avarice')) === before, 'the ring moved');
    const turns = await page.locator('.node-turn').evaluateAll((els) => els.map((el) => el.getAttribute('transform') ?? ''));
    expect(turns.length === 7 && turns.every((t) => t === ''), `animals are tilted: ${turns.join(' | ')}`);
    // a positive control: with normal motion the same selectors must find turning loops, or the check proves nothing
    const moving = await newPage(browser, { label: 'motion-control' });
    await open(moving, base, `#thought-${thoughtId}`);
    const turning = await moving.locator('.growth-ring').evaluateAll((els) => els.filter((el) => getComputedStyle(el).animationName !== 'none').length);
    const tiltedWithMotion = await moving.locator('.orbit-medal-art').evaluateAll((els) => els.filter((el) => /rotate\(\s*-?[1-9]/.test(el.getAttribute('transform') ?? '')).length);
    await moving.context().close();
    expect(turning > 0 || tiltedWithMotion > 0, 'with normal motion no loop turns or tilts, so the reduced-motion check below cannot be trusted');
    await open(page, base, `#thought-${thoughtId}`);
    const spinning = await page.locator('.growth-ring').evaluateAll((els) => els.filter((el) => getComputedStyle(el).animationName !== 'none').length);
    expect(spinning === 0, `${spinning} loops are still turning`);
    const tilted = await page.locator('.orbit-medal-art').evaluateAll((els) => els.filter((el) => /rotate\(\s*-?[1-9]/.test(el.getAttribute('transform') ?? '')).length);
    expect(tilted === 0, `${tilted} loop animals are tilted`);
  });
  await page.context().close();
}

async function checkNumbers(browser, base) {
  const page = await newPage(browser, { label: 'numbers' });
  await open(page, base);
  await check('the centre mark opens Your numbers, the tiles count up, and the back link returns home', async () => {
    await page.locator('.center-mark').click();
    await page.waitForFunction(() => location.hash === '#numbers');
    await page.waitForSelector('.tile');
    expect((await page.locator('.tile').count()) === 6, 'expected six tiles');
    const values = () => page.locator('.tile-number').allInnerTexts();
    const early = await values();
    await page.waitForTimeout(1200);
    const final = await values();
    expect(early.join() !== final.join(), `the tiles did not count up: ${early.join(' ')} then ${final.join(' ')}`);
    expect(final.every((value) => /^[\d.,]+$/.test(value.trim())), `unexpected tile values: ${final.join(' ')}`);
    const tz = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    const stats = await (await fetch(`${base}/api/stats?days=14&tz=${encodeURIComponent(tz)}`)).json();
    const expected = numberTiles(stats).map((tile) => tile.value);
    const shown = final.map((value) => Number(value.replace(/,/g, '')));
    expect(shown.every((value, i) => Math.abs(value - expected[i]) < 0.05), `the tiles settled on ${shown.join(', ')} but the stats say ${expected.join(', ')}`);
    expect(expected[0] > 0, 'Thoughts should be above zero with the sample data');
    expect((await page.locator('svg .bar').count()) > 0, 'the activity bars are missing');
    await page.locator('.back-link').click();
    await page.waitForFunction(() => location.hash === '' || location.hash === '#');
    await page.waitForSelector('.home');
  });
  await check('the chart tooltip is hidden when a resize redraws the chart', async () => {
    await page.locator('.center-mark').click();
    await page.waitForSelector('svg .bar-hit');
    await page.evaluate(() => [...document.querySelectorAll('svg .bar-hit')].at(-1).dispatchEvent(new PointerEvent('pointerenter'))); // no real pointer to leave
    await page.waitForSelector('.chart-tip.show');
    await page.evaluate(() => document.querySelector('.fig-wrap svg').setAttribute('data-old', ''));
    await page.setViewportSize({ width: 700, height: 800 });
    await page.waitForFunction(() => !document.querySelector('.fig-wrap svg[data-old]'), null, { timeout: 3000 }); // redrawn
    await page.waitForTimeout(400);
    expect(!(await page.locator('.chart-tip.show').count()), 'the tooltip is still showing after the redraw');
    await page.locator('.back-link').click();
    await page.waitForSelector('.home');
  });
  await check('Enter on the centre mark opens Your numbers', async () => {
    await page.locator('.center-mark').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash === '#numbers');
  });
  await page.context().close();
}

async function checkItinerary(browser, base) {
  const page = await newPage(browser, { label: 'itinerary' });
  await open(page, base);
  await check('Thinking is kept per day and Willing per week while stepping days', async () => {
    const field = (name) => page.locator(`.faculty[data-faculty="${name}"] .note-field`);
    const settled = () => page.waitForFunction(() => !document.querySelector('.faculties.loading') && document.querySelector('.day-label')?.textContent !== 'Today', null, { timeout: 5000 });
    await field('thinking').fill('Smoke thinking');
    const willing = await field('willing').inputValue();
    await page.getByRole('button', { name: 'Previous day' }).click();
    await settled();
    expect((await field('thinking').inputValue()) !== 'Smoke thinking', 'yesterday should not show today’s Thinking');
    // Monday's yesterday is last week, which has its own Willing
    if (new Date().getDay() !== 1) expect((await field('willing').inputValue()) === willing, 'Willing should stay the same within a week');
    await page.getByRole('button', { name: 'Back to today' }).click();
    await page.waitForFunction(() => !document.querySelector('.faculties.loading') && document.querySelector('.day-label')?.textContent === 'Today');
    expect((await field('thinking').inputValue()) === 'Smoke thinking', 'today’s Thinking was lost after stepping away and back');
  });
  await check('a Thinking note whose save fails as you leave Home is shown as unsaved, then saved on return', async () => {
    const field = page.locator('.faculty[data-faculty="thinking"] .note-field');
    const problems = consoleProblems.length;
    const gone = '**/api/notes/*';
    await page.route(gone, (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()));
    await field.fill('Written as I left');
    await page.locator('.center-mark').click();
    await page.waitForSelector('.tile');
    await page.unroute(gone); // the network is back by the time Home returns
    await page.locator('.back-link').click();
    await page.waitForSelector('.home .node');
    expect((await field.inputValue()) === 'Written as I left', 'the text was lost');
    await page.waitForFunction(() => document.querySelector('.faculty[data-faculty="thinking"] .note-state')?.textContent === 'Saved', null, { timeout: 4000 });
    const day = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
    const saved = await (await fetch(`${base}/api/notes/${day}`)).json();
    expect(saved.thinking === 'Written as I left', `the server has "${saved.thinking}"`);
    forgiveProvoked(problems, /api\/notes|ERR_FAILED|Can’t reach/); // the failed request and its error toast are logged on purpose
  });
  await check('a Willing note that failed to save does not come back over a newer one from the same week', async () => {
    if (new Date().getDay() === 1) return; // Monday's yesterday is another week
    const field = page.locator('.faculty[data-faculty="willing"] .note-field');
    const settled = () => page.waitForFunction(() => !document.querySelector('.faculties.loading') && document.querySelector('.day-label')?.textContent !== 'Today', null, { timeout: 5000 });
    const problems = consoleProblems.length;
    const gone = '**/api/notes/*';
    // The save started as Home closed fails only after Home is back, so it records its text after the new Home looked.
    await page.route(gone, async (route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.abort().catch(() => {}); // the page may be gone by now
    });
    await field.fill('Stale week plan');
    await page.locator('.center-mark').click();
    await page.waitForSelector('.tile');
    await page.locator('.back-link').click();
    await page.waitForSelector('.home .node');
    await page.getByRole('button', { name: 'Previous day' }).click();
    await settled();
    await page.waitForTimeout(1800);
    await page.unroute(gone);
    await field.fill('Newer week plan');
    await page.waitForFunction(() => document.querySelector('.faculty[data-faculty="willing"] .note-state')?.textContent === 'Saved', null, { timeout: 4000 });
    await page.getByRole('button', { name: 'Back to today' }).click();
    await page.waitForFunction(() => !document.querySelector('.faculties.loading') && document.querySelector('.day-label')?.textContent === 'Today');
    await page.waitForTimeout(1200); // a restored stale text would be saved again by now
    expect((await field.inputValue()) === 'Newer week plan', `Willing shows "${await field.inputValue()}"`);
    const day = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
    expect((await (await fetch(`${base}/api/notes/${day}`)).json()).willing === 'Newer week plan', 'the server lost the newer Willing');
    forgiveProvoked(problems, /api\/notes|ERR_FAILED|Can’t reach/);
  });
  await page.context().close();
}

async function checkLeaveGuard(browser, base) {
  const page = await newPage(browser, { label: 'leave-guard' });
  await check('leaving a thought with unsaved changes asks first', async () => {
    await open(page, base, '#new-wrath');
    await page.locator('.layer-title').fill('Something unsaved');
    await page.locator('.back-link').click();
    await page.waitForSelector('dialog[open]');
    expect((await page.locator('dialog[open] h2').innerText()) === 'Save before you go?', 'the leave dialog has the wrong title');
    const focused = await page.evaluate(() => document.activeElement?.textContent);
    expect(focused === 'Keep editing', `the leave dialog should focus "Keep editing", not "${focused}"`);
    await page.getByRole('button', { name: 'Keep editing' }).click();
    // the router puts the address back once the dialog has answered
    await page.waitForFunction(() => location.hash === '#new-wrath' && !document.querySelector('dialog[open]'), null, { timeout: 3000 }).catch(() => {
      throw new Error('Keep editing should stay on #new-wrath');
    });
    await page.locator('.back-link').click();
    await page.getByRole('button', { name: 'Discard changes' }).click();
    await page.waitForSelector('.home');
  });
  await page.context().close();
}

async function checkFlow(browser, base) {
  const page = await newPage(browser, { label: 'flow' });
  await open(page, base);
  const feelingBefore = await feelingCount(page);
  let thoughtHash;

  await check('building avarice, then lust, then envy and saving with the diamond', async () => {
    await open(page, base, '#new-avarice');
    await page.locator('.thought-name').fill('Smoke thought');
    await fillLayer(page, 'First layer');
    await page.locator('.deeper').click();
    await page.waitForFunction(() => document.querySelector('.layer-num')?.textContent === 'Layer 2 of 2');
    await page.getByRole('radio', { name: /^Lust/ }).check({ force: true });
    await fillLayer(page, 'Second layer');
    await page.locator('.deeper').click();
    await page.waitForFunction(() => document.querySelector('.layer-num')?.textContent === 'Layer 3 of 3');
    await page.getByRole('radio', { name: /^Envy/ }).check({ force: true });
    await fillLayer(page, 'Third layer');
    await page.locator('.save-thought').click();
    await page.waitForFunction(() => /^#thought-\d+$/.test(location.hash));
    thoughtHash = await hashOf(page);
  });

  const medallions = async () => page.locator('.orbit-medal title').allTextContents();
  const expectToadGoatSnake = async (where) => {
    await page.waitForSelector('.orbit-medal');
    const found = await medallions();
    expect(found.length === 3, `${where}: expected three medallions on the loops, found ${found.length}`);
    for (const [index, animal] of ['toad', 'goat', 'snake'].entries()) expect(found[index]?.includes(animal), `${where}: loop ${index + 1} should show the ${animal}, found "${found[index]}"`);
  };
  await check('the toad, goat and snake ride the three loops', () => expectToadGoatSnake('after saving'));
  await check('the three loops are still there after a reload', async () => {
    await page.reload();
    await page.waitForSelector('.thought-page .thought-grid');
    expect((await hashOf(page)) === thoughtHash, 'the address changed on reload');
    expect((await page.locator('.growth-ring').count()) === 3, 'expected three loops');
    await expectToadGoatSnake('after reload');
  });
  await check('on the ring, avarice holds the thought while lust and envy grew', async () => {
    await open(page, base);
    const label = (id) => page.locator(`.node.sym-${id}`).getAttribute('aria-label');
    expect((await label('avarice')).includes('2 thoughts'), `avarice: ${await label('avarice')}`);
    expect((await label('lust')).includes('1 layer built'), `lust: ${await label('lust')}`);
    expect(!(await label('lust')).includes('nothing yet'), 'lust should no longer be empty');
    expect((await label('envy')).includes('3 layers') || (await label('envy')).includes('layers built'), `envy: ${await label('envy')}`);
  });
  await check('Feeling goes up by one after creating a thought today', async () => {
    const after = await feelingCount(page);
    expect(after === feelingBefore + 1, `Feeling was ${feelingBefore} and is now ${after}`);
  });
  await page.context().close();
}

async function checkThoughtEdgeCases(browser, base) {
  const page = await newPage(browser, { label: 'edge-cases' });
  await check('#new-<unknown> becomes #thought-<id> after the first save', async () => {
    await open(page, base, '#new-dragon');
    await page.locator('.layer-title').fill('Unknown symbol');
    await page.locator('.save-thought').click();
    await page.waitForFunction(() => /^#thought-\d+$/.test(location.hash));
    expect((await page.locator('.layer-num').innerText()) === 'Layer 1 of 1', 'the thought should have one layer');
  });
  await check('double-clicking Deeper creates exactly one new draft', async () => {
    await open(page, base, '#new-pride');
    await fillLayer(page, 'Only layer so far');
    await page.locator('.deeper').dblclick();
    await page.waitForTimeout(800);
    expect((await page.locator('.layer-num').innerText()) === 'Layer 2 of 2', `expected Layer 2 of 2, got ${await page.locator('.layer-num').innerText()}`);
    expect((await page.locator('.growth-ring').count()) === 2, `expected two loops, found ${await page.locator('.growth-ring').count()}`);
    const id = (await hashOf(page)).replace('#thought-', '');
    const saved = await (await fetch(`${base}/api/thoughts/${id}`)).json();
    expect(saved.layers.length === 1, `the server should hold one saved layer, found ${saved.layers.length}`);
  });
  await check('the first save creates the thought and its layer in one call', async () => {
    const layerCalls = [];
    await page.route('**/api/thoughts/*/layers', (route) => { layerCalls.push(route.request().url()); return route.abort(); }); // the old second call
    await open(page, base, '#new-sloth');
    await fillLayer(page, 'Written first');
    await page.locator('.save-thought').click();
    await page.waitForFunction(() => /^#thought-\d+$/.test(location.hash));
    await page.unroute('**/api/thoughts/*/layers');
    const saved = await (await fetch(`${base}/api/thoughts/${(await hashOf(page)).replace('#thought-', '')}`)).json();
    expect(saved.layers.length === 1 && saved.layers[0].title === 'Written first', 'the thought should hold the written layer');
    expect(!layerCalls.length, 'the first layer was added in a second call');
  });
  await check('double-clicking Add quote adds one quote', async () => {
    const count = async () => (await (await fetch(`${base}/api/quotes`)).json()).length;
    const before = await count();
    await open(page, base);
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByLabel('Add a quote').fill('Said once');
    await page.getByRole('button', { name: 'Add quote' }).dblclick();
    await page.waitForFunction(() => !document.querySelector('dialog[open] textarea[placeholder^="A line"]')?.value);
    await page.waitForTimeout(400);
    expect((await count()) === before + 1, `expected one new quote, found ${(await count()) - before}`);
  });
  await page.context().close();
}

async function checkDemo(browser) {
  const built = spawnSync(process.execPath, ['demo/build.mjs'], { cwd: root, encoding: 'utf8' });
  expect(built.status === 0, `the demo build failed:\n${built.stdout}${built.stderr}`);
  const url = pathToFileURL(path.join(root, 'demo', 'dist', 'index.html')).href;
  const page = await newPage(browser, { label: 'demo' });
  await check('the demo build loads from a file with the demo pill', async () => {
    await page.goto(url);
    await page.waitForSelector('.home .node');
    expect((await page.locator('.demo-flag').innerText()) === 'Demo: changes stay in this browser', 'the demo pill is missing');
    expect((await page.locator('.node').count()) === 7, 'the ring is missing');
    await expectCleanText(page, 'the demo');
    await page.screenshot({ path: path.join(shots, 'demo.png'), fullPage: true });
  });
  await check('the demo keeps a change across a reload', async () => {
    await page.getByLabel('New subject to study').fill('Smoke Latin');
    await page.keyboard.press('Enter');
    const subjects = () => page.locator('.subject-name').evaluateAll((els) => els.map((el) => el.value ?? el.textContent));
    await page.waitForFunction(() => [...document.querySelectorAll('.subject-name')].some((el) => (el.value ?? el.textContent) === 'Smoke Latin'));
    await page.reload();
    await page.waitForSelector('.home .node');
    expect((await subjects()).includes('Smoke Latin'), 'the subject was gone after the reload');
  });
  await page.context().close();

  // What the owner's prototype left in the browser under the same key must load, and unreadable text must be kept.
  const KEY = 'thought-tracker-demo-v4';
  const withStored = async (value, label) => {
    const p = await newPage(browser, { label });
    await p.addInitScript(([key, text]) => { if (!localStorage.getItem(key)) localStorage.setItem(key, text); }, [KEY, value]);
    await p.goto(url);
    await p.waitForSelector('.home .node');
    return p;
  };
  await check('the demo opens data stored by the prototype and saves it in its own shape', async () => {
    const stamp = '2026-12-01T09:00:00.000Z';
    const proto = { seq: { subjects: 1 }, settings: { app_name: 'Prototype Mind', sample_data: '0' }, thoughts: [], layers: [], tasks: [], notes: [], weekNotes: [], subjects: [{ id: 1, name: 'Prototype Latin', minutesTotal: 5, status: 'studying', createdAt: stamp, updatedAt: stamp }], readings: [], quotes: [{ id: 1, text: 'Know thyself', author: 'Socrates' }], events: [] };
    const p = await withStored(JSON.stringify(proto), 'demo-prototype-data');
    const names = await p.locator('.subject-name').evaluateAll((els) => els.map((el) => el.value ?? el.textContent));
    expect(names.includes('Prototype Latin'), 'the prototype’s subject did not load');
    await p.getByLabel('New subject to study').fill('Added');
    await p.keyboard.press('Enter');
    await p.waitForFunction(() => [...document.querySelectorAll('.subject-name')].some((el) => (el.value ?? el.textContent) === 'Added'));
    const saved = await p.evaluate((key) => JSON.parse(localStorage.getItem(key)), KEY);
    expect(Array.isArray(saved.events) && !Array.isArray(saved.notes) && saved.settings.appName === 'Prototype Mind', 'the data was not saved back in the demo’s shape');
    await p.context().close();
  });
  await check('the demo keeps unreadable stored text aside and starts from the sample data', async () => {
    const p = await withStored('{not json', 'demo-corrupt-data');
    expect((await p.locator('.node').count()) === 7, 'the demo did not start');
    expect((await p.evaluate((key) => localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith(`${key}-corrupt-`))), KEY)) === '{not json', 'the unreadable text was not kept');
    await p.context().close();
  });
}

// ---- run --------------------------------------------------------------------------------------

let server;
let browser;
try {
  server = await startServer();
  browser = await launchBrowser();
  const list = await (await fetch(`${server.url}/api/thoughts`)).json();
  const thoughtId = list[0].id;

  console.log(`Server at ${server.url}, browser ${browser.version()}`);
  console.log('Routes');
  await sweepRoutes(browser, server.url, thoughtId);
  console.log('Ring');
  await checkRing(browser, server.url);
  await checkReducedMotion(browser, server.url, thoughtId);
  console.log('Numbers');
  await checkNumbers(browser, server.url);
  console.log('Itinerary');
  await checkItinerary(browser, server.url);
  console.log('Thought page');
  await checkLeaveGuard(browser, server.url);
  await checkFlow(browser, server.url);
  await checkThoughtEdgeCases(browser, server.url);
  console.log('Demo');
  await checkDemo(browser);
} catch (error) {
  failures.push(`The run stopped early: ${error.stack ?? error}`);
} finally {
  await browser?.close();
  server?.child.kill('SIGTERM');
}

console.log(`\nScreenshots: ${shots}`);
for (const problem of consoleProblems) failures.push(problem);
if (failures.length) {
  console.error(`\n${failures.length} problem(s):\n${failures.map((f) => `- ${f}`).join('\n')}`);
  process.exit(1);
}
console.log('\nAll browser checks passed.');
