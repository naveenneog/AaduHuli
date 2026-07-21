import assert from 'node:assert/strict';
import test from 'node:test';
import { applyWorldProjector, validateWorldV2Data } from '../web/js/world-format.js';
import { loadWorld } from '../web/js/world-loader.js';
import { projectAhWorldV2 } from '../web/js/world-projection.js';

const manifest = {
  schema: 2,
  id: 'malekadu',
  game: 'ah',
  titleKey: 'ah.malekadu.title',
  kannadaTitleKey: 'ah.malekadu.title.kn',
  realistic: true,
  rulesetCompatibility: [{ id: 'ah.base', version: 1 }],
  render: {
    boardTexture: 'assets/malekadu/board.jpg',
    environment: null,
    poster: 'assets/malekadu/poster.jpg',
    pieceStyle: 'carved-wood',
    cameraMood: 'rain-calm',
    bloom: 0.08,
    accessibilityPalette: 'malekadu',
    palette: [
      { role: 'background', color: '#081b16' },
      { role: 'surface', color: '#102c22' },
      { role: 'board', color: '#4b321f' },
      { role: 'node', color: '#c49a58' },
      { role: 'piece-0', color: '#d46832' },
      { role: 'piece-1', color: '#e8ddc4' },
      { role: 'accent', color: '#6fbd76' },
      { role: 'text', color: '#f3ead6' },
    ],
    materials: [{
      role: 'board',
      baseColor: '#4b321f',
      roughness: 0.8,
      metalness: 0,
      emissive: '#000000',
      emissiveIntensity: 0,
      environmentIntensity: 0.4,
    }],
    lighting: {
      ambient: { color: '#b8d8c0', intensity: 0.6 },
      key: { color: '#ffe1af', intensity: 1.4 },
      rim: { color: '#87b7a0', intensity: 0.8 },
      hero: { color: '#fff0cc', intensity: 1.5, angle: 0.8, penumbra: 0.7 },
    },
    limits: { desktopParticles: 64, mobileParticles: 16, maxPixelRatio: 2, maxShadowMap: 1024 },
  },
  audio: { music: null, ambience: null },
  content: {
    teachingIds: [
      'ah.malekadu.teaching.tiger-capture-1',
      'ah.malekadu.teaching.goat-block-1',
      'ah.malekadu.teaching.tiger-win-1',
      'ah.malekadu.teaching.goat-win-1',
    ],
    glossaryIds: [],
    provenanceId: 'ah.malekadu.provenance',
    aboutSummaryKey: 'ah.malekadu.about',
  },
  campaignIds: [],
  assetManifest: 'assets/malekadu/assets.manifest.json',
  cinematicManifest: null,
};

const en = {
  'ah.malekadu.title': 'Malekadu — rain forest',
  'ah.malekadu.about': 'An interpretive monsoon-forest setting for the traditional game.',
  'ah.malekadu.intent': 'A patient herd closes every path through the rain.',
  'ah.malekadu.side.tiger': 'Tigers',
  'ah.malekadu.side.goat': 'Goats',
  'ah.malekadu.teaching.tiger-capture-1': 'The hunter uses the opening left in the wet forest path.',
  'ah.malekadu.teaching.goat-block-1': 'The herd closes like roots across a forest trail.',
  'ah.malekadu.teaching.tiger-win-1': 'Scattered hoofprints vanish beneath the monsoon rain.',
  'ah.malekadu.teaching.goat-win-1': 'Together the herd has closed every trail through the forest.',
};
const kn = { 'ah.malekadu.title.kn': 'ಮಳೆಕಾಡು' };

test('world-v2 projects deterministically to the legacy AH renderer contract', () => {
  assert.doesNotThrow(() => validateWorldV2Data(manifest, { game: 'ah', id: 'malekadu' }));
  const world = applyWorldProjector(manifest, { en, kn }, projectAhWorldV2);
  assert.equal(world.id, 'malekadu');
  assert.equal(world.title, en['ah.malekadu.title']);
  assert.equal(world.kannada, 'ಮಳೆಕಾಡು');
  assert.equal(world.theme.bg, '#081b16');
  assert.equal(world.theme.tiger, '#d46832');
  assert.equal(world.teachings.goatWin[0].text, en['ah.malekadu.teaching.goat-win-1']);
  assert.deepEqual(world.rulesetCompatibility, [{ id: 'ah.base', version: 1 }]);
});

test('world-v2 rejects rules, traversal, and missing renderer content', () => {
  assert.throws(() => validateWorldV2Data({ ...manifest, rules: {} }), /unknown field rules/);
  assert.throws(() => validateWorldV2Data({
    ...manifest,
    render: { ...manifest.render, boardTexture: 'assets/../secret.jpg' },
  }), /boardTexture/);
  assert.throws(() => validateWorldV2Data({
    ...manifest,
    render: { ...manifest.render, execute: 'alert(1)' },
  }), /render has unknown field execute/);
  const missing = { ...en };
  delete missing['ah.malekadu.side.goat'];
  assert.throws(() => applyWorldProjector(manifest, { en: missing, kn }, projectAhWorldV2), /side\.goat/);
});

test('world loader prefers v2 and falls back to legacy only on a 404', async () => {
  const responses = new Map([
    ['worlds-v2/malekadu/world.json', manifest],
    ['worlds-v2/malekadu/catalogs/en.json', en],
    ['worlds-v2/malekadu/catalogs/kn.json', kn],
  ]);
  const fetchImpl = async url => responses.has(url)
    ? { ok: true, status: 200, json: async () => responses.get(url) }
    : { ok: false, status: 404, json: async () => null };
  assert.equal((await loadWorld('malekadu', {
    fetchImpl,
    game: 'ah',
    projector: projectAhWorldV2,
  })).schema, 2);
  await assert.rejects(
    loadWorld('malekadu', { fetchImpl, game: 'ah' }),
    /trusted projector callback/,
  );

  const legacy = { id: 'parampare', title: 'Legacy' };
  const fallbackFetch = async url => url === 'worlds/parampare.json'
    ? { ok: true, status: 200, json: async () => legacy }
    : { ok: false, status: 404, json: async () => null };
  assert.equal(await loadWorld('parampare', { fetchImpl: fallbackFetch, game: 'ah' }), legacy);

  await assert.rejects(
    loadWorld('../secret', { fetchImpl, game: 'ah' }),
    /world id/,
  );
});

test('generic projector boundary freezes inputs and rejects untrusted or mismatched output', async () => {
  let frozen = false;
  const projector = input => {
    frozen = Object.isFrozen(input)
      && Object.isFrozen(input.manifest)
      && Object.isFrozen(input.catalogs.en);
    return projectAhWorldV2(input);
  };
  assert.equal(applyWorldProjector(manifest, { en, kn }, projector).game, 'ah');
  assert.equal(frozen, true);
  assert.throws(
    () => applyWorldProjector(manifest, { en, kn }, () => ({
      schema: 2,
      game: 'cb',
      id: 'malekadu',
      rulesetCompatibility: manifest.rulesetCompatibility,
    })),
    /projected world game/,
  );
  assert.throws(() => applyWorldProjector(manifest, { en, kn }, null), /trusted projector/);
});
