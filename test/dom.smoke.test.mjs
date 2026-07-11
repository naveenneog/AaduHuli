// Static DOM smoke: the 3D pages can't run WebGL under jsdom, but we can assert
// that every element id the renderer/lobby query for actually exists in the HTML,
// so markup and script never silently drift apart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const read = async (f) => readFile(fileURLToPath(new URL(`../web/${f}`, import.meta.url)), 'utf8');

test('play.html exposes every id the 3D renderer queries', async () => {
  const dom = new JSDOM(await read('play.html'));
  const d = dom.window.document;
  for (const id of ['stage', 'title', 'kn', 'status', 'thinking', 'card', 'win', 'winTitle', 'winText', 'winAgain', 'cap', 'place', 'turnLabel', 'turnDot', 'phase', 'restart', 'hint', 'hintBtn', 'undoBtn']) {
    assert.ok(d.getElementById(id), `#${id} present in play.html`);
  }
  for (const sel of ['#card .kind', '#card .en', '#card .m']) {
    assert.ok(d.querySelector(sel), `${sel} present`);
  }
  assert.ok(await read('play.html').then((h) => h.includes('importmap')), 'three import map present');
});

test('setup.html mounts the lobby containers', async () => {
  const dom = new JSDOM(await read('setup.html'));
  const d = dom.window.document;
  for (const id of ['worlds', 'sideRow', 'begin']) assert.ok(d.getElementById(id), `#${id} present`);
  for (const attr of ['data-mode', 'data-side', 'data-level']) {
    assert.ok(d.querySelector(`[${attr}]`), `${attr} controls present`);
  }
});

test('index.html links to the lobby and the APK', async () => {
  const html = await read('index.html');
  assert.ok(html.includes('setup.html'), 'Play links to lobby');
  assert.ok(/AaduHuli\.apk/.test(html), 'APK link present');
});
