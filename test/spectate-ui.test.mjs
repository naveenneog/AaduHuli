import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { initSpectateUI } from '../web/js/spectate-ui.js';

function withDom() {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: dom.window.document });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom.window });
  return () => {
    dom.window.close();
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else delete globalThis.document;
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
  };
}

function spectateMock({ autoplay = true } = {}) {
  const calls = [];
  let active = false;
  let playing = false;
  return {
    calls,
    autoplay,
    get active() { return active; },
    get playing() { return playing; },
    async start(seed) { calls.push(['start', seed]); active = true; playing = autoplay; return { log: {}, result: {} }; },
    play() { calls.push(['play']); playing = true; return true; },
    pause() { calls.push(['pause']); playing = false; },
    step() { calls.push(['step']); return true; },
    skip() { calls.push(['skip']); active = false; playing = false; },
    setSpeed(value) { calls.push(['speed', value]); },
    exportReplay() { calls.push(['export']); return Promise.resolve(null); },
  };
}

test('spectate UI starts, pauses/resumes, exports, and skips into replay controls', async () => {
  const restore = withDom();
  try {
    const spectate = spectateMock();
    const ui = initSpectateUI({ spectate, translate: (key) => key, accent: '#d7ad52' });
    assert.equal(document.querySelector('#sp-open').textContent, '▶ Watch two AIs play');
    await ui.start('seed-one');
    assert.equal(document.querySelector('#sp-controls').classList.contains('show'), true);
    assert.equal(document.querySelector('#sp-status').textContent, 'Spectate ready');
    assert.deepEqual(spectate.calls.slice(0, 2), [['speed', 900], ['start', 'seed-one']]);

    document.querySelector('#sp-pause').click();
    assert.equal(spectate.calls.at(-1)[0], 'pause');
    document.querySelector('#sp-pause').click();
    assert.equal(spectate.calls.at(-1)[0], 'play');
    document.querySelector('#sp-export').click();
    assert.equal(spectate.calls.at(-1)[0], 'export');
    document.querySelector('#sp-skip').click();
    assert.equal(spectate.calls.at(-1)[0], 'skip');
    assert.equal(ui.active, false);
  } finally {
    restore();
  }
});

test('reduced-motion UI exposes stepping and disables speed autoplay controls', async () => {
  const restore = withDom();
  try {
    const spectate = spectateMock({ autoplay: false });
    const ui = initSpectateUI({
      spectate,
      translate: (key) => key,
      reducedMotion: true,
    });
    await ui.start();
    assert.equal(document.querySelector('#sp-pause').textContent, 'Step');
    assert.equal(document.querySelector('#sp-speed').disabled, true);
    document.querySelector('#sp-pause').click();
    assert.equal(spectate.calls.at(-1)[0], 'step');
  } finally {
    restore();
  }
});
