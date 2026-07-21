// v1.7 rc1 integration smoke for Aadu Huli and Alaguli Mane.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const TARGETS = [
  {
    id: 'ah',
    port: Number(process.env.AH_PORT || 5181),
    hook: '__ah',
    tut: 'ah.tut.v1',
    playOne: async (page) => {
      const before = await page.evaluate(() => window.__ah.log.actions.length);
      await page.evaluate(async () => {
        const move = window.__ah.legalMoves()[0];
        if (!move) throw new Error('AH has no opening move');
        await window.__ah.play(move);
      });
      await page.waitForFunction((n) => window.__ah.log.actions.length >= n + 2 && !window.__ah.busy, before, { timeout: 15000 });
    },
  },
  {
    id: 'am',
    port: Number(process.env.AM_PORT || 5182),
    hook: '__am',
    tut: 'am.tut.v1',
    playOne: async (page) => {
      const before = await page.evaluate(() => window.__am.log.actions.length);
      await page.evaluate(async () => {
        window.__am.setFast(true);
        const pit = window.__am.state.pits.findIndex((count, index) => index < 7 && count > 0);
        if (pit < 0) throw new Error('AM has no opening move');
        await window.__am.play(pit);
      });
      await page.waitForFunction((n) => window.__am.log.actions.length >= n + 2 && !window.__am.busy, before, { timeout: 30000 });
      await page.evaluate(() => window.__am.setFast(false));
    },
  },
];

let failures = 0;
const ok = (id, message) => console.log(`  \u2713 ${id}: ${message}`);
const bad = (id, message) => {
  console.log(`  \u2717 ${id}: ${message}`);
  failures += 1;
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'] });

async function open(target, { reducedMotion = false } = {}) {
  const context = await browser.newContext({ reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.addInitScript(([id, tutorial]) => {
    try {
      localStorage.setItem(`tbg.${id}.demo.v1`, '1');
      localStorage.setItem(tutorial, '1');
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (payload) => {
          window.__integrationShare = {
            files: payload.files?.length ?? 0,
            title: payload.title ?? '',
            text: payload.text ?? '',
          };
        },
      });
    } catch { /* storage and Web Share are optional in production */ }
  }, [target.id, target.tut]);
  await page.goto(`http://localhost:${target.port}/play.html?world=parampare&mode=ai`, {
    waitUntil: 'domcontentloaded',
  });
  return { context, page, errors };
}

for (const target of TARGETS) {
  const full = await open(target);
  const { context, page, errors } = full;
  await page.waitForFunction(
    (hook) => window[hook]?.state && !window[hook]?.busy && window[hook]?.achRegistry?.(),
    target.hook,
    { timeout: 25000 },
  ).catch(() => {});
  await page.waitForSelector('#sp-open', { timeout: 20000 })
    .then(() => ok(target.id, 'loaded: spectate control + achievement registry ready'))
    .catch(() => bad(target.id, 'initialization incomplete'));

  try {
    await page.click('#pz-open');
    await page.waitForSelector('#pz-picker.show', { timeout: 5000 });
    await page.click('#pz-grid .pz-card');
    await page.waitForSelector('#pz-hud.show', { timeout: 5000 });
    const during = await page.$eval('#pz-open', (element) => getComputedStyle(element).display);
    if (during === 'none') ok(target.id, 'puzzle open control hidden while puzzle is active');
    else bad(target.id, `puzzle open control overlaps exit (display=${during})`);
    await page.click('#pz-exit');
    await page.waitForSelector('#pz-hud.show', { state: 'hidden', timeout: 5000 });
    const after = await page.$eval('#pz-open', (element) => getComputedStyle(element).display);
    if (after !== 'none') ok(target.id, 'puzzle exit restores live UI');
    else bad(target.id, 'puzzle open control did not return after exit');
  } catch (error) {
    bad(target.id, `puzzle flow: ${String(error).slice(0, 90)}`);
  }

  try {
    await target.playOne(page);
    ok(target.id, 'live human move → AI reply → local turn restored');
  } catch (error) {
    bad(target.id, `live AI flow: ${String(error).slice(0, 90)}`);
  }

  try {
    await page.evaluate((hook) => {
      const registry = window[hook].achRegistry();
      const achievement = registry.achievements[1] || registry.achievements[0];
      window[hook].achToast([achievement]);
    }, target.hook);
    await page.waitForSelector('#achToasts [role=status] button', { timeout: 5000 });
    await page.evaluate(() => {
      window.__integrationShare = null;
      document.querySelector('#achToasts [role=status] button')?.click();
    });
    await page.waitForFunction(() => window.__integrationShare?.files === 1, null, { timeout: 10000 });
    ok(target.id, 'achievement toast renders and shares a PNG');
  } catch (error) {
    bad(target.id, `achievement share: ${String(error).slice(0, 90)}`);
  }

  try {
    const size = await page.evaluate((hook) => window[hook].renderShareTest(), target.hook);
    if (size > 10000) ok(target.id, `result share card renders (${size} B PNG)`);
    else bad(target.id, `result share card too small (${size} B)`);
  } catch (error) {
    bad(target.id, `result share render: ${String(error).slice(0, 90)}`);
  }

  try {
    const before = await page.evaluate((hook) => ({
      state: JSON.stringify(window[hook].state),
      actions: window[hook].log.actions.length,
    }), target.hook);
    const generated = await page.evaluate(
      async ([hook, seed]) => window[hook].spectate.start(seed),
      [target.hook, `integration-${target.id}`],
    );
    await page.waitForSelector('body.replay-viewing', { timeout: 5000 });
    await page.evaluate((hook) => window[hook].spectate.skip(), target.hook);
    await page.waitForFunction(() => !document.body.classList.contains('replay-viewing'), null, { timeout: 5000 });
    const after = await page.evaluate((hook) => ({
      state: JSON.stringify(window[hook].state),
      actions: window[hook].log.actions.length,
    }), target.hook);
    const restored = before.state === after.state && before.actions === after.actions;
    const actions = generated?.log?.actions?.length ?? 0;
    const reason = generated?.result?.reason ?? 'unknown';
    if (actions > 0 && restored) ok(target.id, `spectate ${actions} actions (${reason}) → exact live restore`);
    else bad(target.id, `spectate flow off (actions=${actions}, restored=${restored})`);
  } catch (error) {
    bad(target.id, `spectate: ${String(error).slice(0, 100)}`);
  }

  await wait(300);
  if (errors.length) bad(target.id, `console errors: ${errors.slice(0, 2).join(' | ')}`);
  else ok(target.id, 'zero console errors (full flow)');
  await context.close();

  const reduced = await open(target, { reducedMotion: true });
  await reduced.page.waitForFunction(
    (hook) => window[hook]?.state && !window[hook]?.busy,
    target.hook,
    { timeout: 25000 },
  ).catch(() => {});
  await reduced.page.waitForSelector('#sp-open', { timeout: 15000 }).catch(() => {});
  await reduced.page.click('#sp-open').catch(() => {});
  await reduced.page.waitForFunction(
    () => document.querySelector('#sp-pause')?.textContent?.trim() === 'Step',
    null,
    { timeout: 10000 },
  ).catch(() => {});
  const reducedState = await reduced.page.evaluate((hook) => ({
    label: document.querySelector('#sp-pause')?.textContent?.trim() ?? '',
    playing: window[hook].spectate.info().playing,
    speedDisabled: document.querySelector('#sp-speed')?.disabled === true,
  }), target.hook);
  if (reducedState.label === 'Step' && !reducedState.playing && reducedState.speedDisabled) {
    ok(target.id, 'reduced-motion spectate is step-only');
  } else {
    bad(target.id, `reduced-motion mismatch (${JSON.stringify(reducedState)})`);
  }
  await reduced.page.evaluate((hook) => window[hook].spectate.skip(), target.hook).catch(() => {});
  if (reduced.errors.length) bad(target.id, `reduced-motion console errors: ${reduced.errors.slice(0, 2).join(' | ')}`);
  else ok(target.id, 'reduced-motion: zero console errors');
  await reduced.context.close();
}

await browser.close();
console.log(failures ? `\nAH/AM INTEGRATION FAIL (${failures})` : '\nAH/AM rc1 INTEGRATION: ALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
