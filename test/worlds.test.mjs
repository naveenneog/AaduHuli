// Every shipped world must be valid, themed, and fully narratable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { validateWorld } from '../web/js/logic.js';

const WORLD_IDS = ['parampare', 'aranya', 'sahakara', 'panchatantra'];
const load = async (id) =>
  JSON.parse(await readFile(fileURLToPath(new URL(`../web/worlds/${id}.json`, import.meta.url)), 'utf8'));

for (const id of WORLD_IDS) {
  test(`world ${id} is valid, themed and narratable`, async () => {
    const w = await load(id);
    assert.equal(w.id, id, 'id matches filename');
    assert.doesNotThrow(() => validateWorld(w));
    assert.ok(w.kannada && w.kannada.length, 'has a Kannada name');
    assert.ok(['original', 'modern', 'fable'].includes(w.era), 'declares an era');
    for (const bank of ['tigerCapture', 'goatBlock', 'tigerWin', 'goatWin']) {
      assert.ok(w.teachings[bank].length >= 1, `${bank} present`);
    }
  });
}

test('the three worlds cover original intent AND a modern re-reading', async () => {
  const eras = new Set();
  for (const id of WORLD_IDS) eras.add((await load(id)).era);
  assert.ok(eras.has('original'), 'an original-intent world exists');
  assert.ok(eras.has('modern'), 'a modern interpretation exists');
});
