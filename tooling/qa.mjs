// Visual + smoke QA for the 3D game: loads landing, lobby and the board, checks
// for console/page errors, drives a full auto-played game through the debug hook,
// and screenshots desktop + phone. Needs `npm run serve` (PORT 5178) running.
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('./_qa/', import.meta.url));
const BASE = process.env.BASE || 'http://localhost:5178';

const errors = [];
function watch(page, tag) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${tag}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  watch(page, 'desktop');
  await page.addInitScript(() => {
    localStorage.setItem('tbg.ah.demo.v1', '1');
    localStorage.setItem('ah.tut.v1', '1');
  });

  await page.goto(`${BASE}/index.html`, { waitUntil: 'networkidle' });
  await page.screenshot({ path: `${OUT}landing.png`, fullPage: true });

  await page.goto(`${BASE}/setup.html`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.card.sel', { timeout: 5000 });
  await page.screenshot({ path: `${OUT}lobby.png` });

  await page.goto(`${BASE}/play.html?world=aranya&mode=ai`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__ah && window.__ah.state, null, { timeout: 25000 });
  await page.waitForTimeout(1200);
  const aiSmoke = await page.evaluate(async () => {
    const before = window.__ah.log.actions.length;
    const move = window.__ah.legalMoves()[0];
    await window.__ah.play(move);
    const until = performance.now() + 12000;
    while (performance.now() < until) {
      const actions = window.__ah.log.actions;
      if (!window.__ah.busy && actions.length >= before + 2) {
        return {
          moved: actions[before + 1]?.side === 'T',
          returned: window.__ah.state.turn === 'G' || !!window.__ah.state.winner,
          actions: actions.length - before,
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return { moved: false, returned: false, actions: window.__ah.log.actions.length - before };
  });
  if (!aiSmoke.moved || !aiSmoke.returned) throw new Error(`live AI did not move: ${JSON.stringify(aiSmoke)}`);
  console.log('live AI smoke:', JSON.stringify(aiSmoke));
  await page.goto(`${BASE}/play.html?world=aranya&mode=hotseat`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__ah && window.__ah.state, null, { timeout: 25000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}board-initial.png` });

  // auto-play a full game and capture a mid + end frame
  const result = await page.evaluate(async () => window.__ah.autoplay(50));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}board-end.png` });
  const info = await page.evaluate(() => window.__ah.rendererInfo());
  await page.close();

  // a mid-game frame in a second world
  const p2 = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  watch(p2, 'world2');
  await p2.addInitScript(() => {
    localStorage.setItem('tbg.ah.demo.v1', '1');
    localStorage.setItem('ah.tut.v1', '1');
  });
  await p2.goto(`${BASE}/play.html?world=sahakara&mode=hotseat`, { waitUntil: 'networkidle' });
  await p2.waitForFunction(() => window.__ah && window.__ah.state, null, { timeout: 25000 });
  await p2.evaluate(async () => window.__ah.autoplay(24));
  await p2.waitForTimeout(400);
  await p2.screenshot({ path: `${OUT}board-mid.png` });
  await p2.close();

  // phone viewport
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  watch(phone, 'phone');
  await phone.addInitScript(() => {
    localStorage.setItem('tbg.ah.demo.v1', '1');
    localStorage.setItem('ah.tut.v1', '1');
  });
  await phone.goto(`${BASE}/play.html?world=panchatantra&mode=hotseat`, { waitUntil: 'networkidle' });
  await phone.waitForFunction(() => window.__ah && window.__ah.state, null, { timeout: 25000 });
  await phone.waitForTimeout(1000);
  await phone.screenshot({ path: `${OUT}board-phone.png` });

  await browser.close();
  console.log('autoplay result:', JSON.stringify(result));
  console.log('renderer draw calls:', info && info.calls);
  console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no console/page errors');
  if (errors.length) process.exit(2);
}

main().catch((e) => { console.error(e); process.exit(1); });
