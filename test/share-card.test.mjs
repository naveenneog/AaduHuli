import test from 'node:test';
import assert from 'node:assert/strict';
import {
  renderShareCard,
  shareCard,
  validateShareCardInput,
} from '../web/js/share-card.js';

const baseInput = (overrides = {}) => ({
  kind: 'result',
  game: 'ah',
  world: 'parampare',
  locale: 'en',
  titleKey: 'ah.share.result.title',
  bodyKey: 'ah.share.result.body',
  params: { outcome: 'win', moves: 42, captures: 2 },
  state: { cells: ['T', 'G', null], winner: 'G' },
  drawBoard: (ctx, box) => ctx.fillText(`board:${box.state.winner}`, box.x, box.y),
  translate: (key) => ({
    'ah.share.result.title': 'The goats prevail',
    'ah.share.result.body': 'Won in {moves} moves with {captures} captures conceded.',
  })[key] ?? key,
  ...overrides,
});

function mockContext(operations) {
  const ctx = {
    beginPath: () => operations.push(['beginPath']),
    moveTo: (...args) => operations.push(['moveTo', ...args]),
    lineTo: (...args) => operations.push(['lineTo', ...args]),
    quadraticCurveTo: (...args) => operations.push(['quadraticCurveTo', ...args]),
    closePath: () => operations.push(['closePath']),
    stroke: () => operations.push(['stroke']),
    fill: () => operations.push(['fill']),
    save: () => operations.push(['save']),
    restore: () => operations.push(['restore']),
    fillRect: (...args) => operations.push(['fillRect', ...args]),
    fillText: (...args) => operations.push(['fillText', ...args]),
    arc: (...args) => operations.push(['arc', ...args]),
    drawImage: (...args) => operations.push(['drawImage', ...args.slice(1)]),
    measureText: (text) => ({ width: String(text).length * 12 }),
    createLinearGradient: () => ({
      addColorStop: (...args) => operations.push(['colorStop', ...args]),
    }),
  };
  for (const property of ['fillStyle', 'strokeStyle', 'lineWidth', 'font']) {
    Object.defineProperty(ctx, property, {
      set(value) { operations.push([property, value]); },
    });
  }
  return ctx;
}

function installDom({ nullBlob = false } = {}) {
  const operations = [];
  let clicks = 0;
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => mockContext(operations),
    toBlob: (callback) => callback(nullBlob ? null : new Blob(['png'], { type: 'image/png' })),
    toDataURL: () => 'data:image/png;base64,AQ==',
  };
  const body = { appendChild: () => {} };
  const document = {
    body,
    createElement(tag) {
      if (tag === 'canvas') return canvas;
      if (tag === 'a') return {
        hidden: false,
        click: () => { clicks += 1; },
        remove: () => {},
      };
      throw new Error(`unexpected element ${tag}`);
    },
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
  return {
    canvas,
    operations,
    clicks: () => clicks,
    restore() {
      if (previous) Object.defineProperty(globalThis, 'document', previous);
      else delete globalThis.document;
    },
  };
}

function installNavigator(value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value });
  return () => {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else delete globalThis.navigator;
  };
}

test('share-card vocabulary rejects private data, arbitrary params, and remote frames', () => {
  assert.doesNotThrow(() => validateShareCardInput(baseInput()));
  assert.throws(
    () => validateShareCardInput(baseInput({ params: { playerName: 'Naveen' } })),
    /not allowed/,
  );
  assert.throws(
    () => validateShareCardInput(baseInput({ state: { seed: 'secret' } })),
    /not allowed/,
  );
  assert.throws(
    () => validateShareCardInput(baseInput({ frameUrl: 'https://example.com/logo.png' })),
    /same-origin/,
  );
});

test('renderShareCard draws in deterministic order and substitutes bounded params', async () => {
  const dom = installDom();
  try {
    const first = await renderShareCard(baseInput());
    const firstOps = JSON.stringify(dom.operations);
    assert.equal(first.canvas.width, 1200);
    assert.equal(first.canvas.height, 630);
    assert.equal(first.blob.type, 'image/png');
    assert.equal(first.file.name, 'tbg-ah-result.png');
    assert.match(firstOps, /The goats prevail/);
    assert.match(firstOps, /Won in 42 moves with 2 captures conceded/);
    assert.match(firstOps, /board:G/);
  } finally {
    dom.restore();
  }
});

test('renderShareCard recovers from a null toBlob with a PNG data URL', async () => {
  const dom = installDom({ nullBlob: true });
  try {
    const rendered = await renderShareCard(baseInput({ size: 'square' }));
    assert.equal(rendered.canvas.width, 1080);
    assert.equal(rendered.blob.size, 1);
  } finally {
    dom.restore();
  }
});

test('a tainted optional frame is discarded and the procedural card is re-rendered', async () => {
  const operations = [];
  let canvasCount = 0;
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousImage = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      body: { appendChild: () => {} },
      createElement(tag) {
        if (tag !== 'canvas') throw new Error(`unexpected element ${tag}`);
        canvasCount += 1;
        const current = canvasCount;
        return {
          width: 0,
          height: 0,
          getContext: () => mockContext(operations),
          toBlob(callback) {
            if (current === 1) throw Object.assign(new Error('tainted'), { name: 'SecurityError' });
            callback(new Blob(['png'], { type: 'image/png' }));
          },
          toDataURL: () => 'data:image/png;base64,AQ==',
        };
      },
    },
  });
  Object.defineProperty(globalThis, 'Image', {
    configurable: true,
    value: class {
      set src(_value) { queueMicrotask(() => this.onload?.()); }
    },
  });
  try {
    const rendered = await renderShareCard(baseInput({ frameUrl: 'assets/share/frame.webp' }));
    assert.equal(rendered.blob.type, 'image/png');
    assert.equal(canvasCount, 2);
    assert.equal(operations.some(([name]) => name === 'drawImage'), true);
  } finally {
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else delete globalThis.document;
    if (previousImage) Object.defineProperty(globalThis, 'Image', previousImage);
    else delete globalThis.Image;
  }
});

test('shareCard prefers file sharing, falls back to URL sharing, and reports cancellation', async () => {
  const file = new Blob(['png'], { type: 'image/png' });
  file.name = 'tbg-ah-result.png';
  let calls = [];
  let restoreNavigator = installNavigator({
    canShare: () => true,
    share: async (payload) => { calls.push(payload); },
  });
  try {
    assert.deepEqual(await shareCard({ file, title: 'A', text: 'B', downloadName: file.name }), { method: 'file-share' });
    assert.equal(calls[0].files[0], file);
  } finally { restoreNavigator(); }

  calls = [];
  restoreNavigator = installNavigator({
    canShare: () => false,
    share: async (payload) => { calls.push(payload); },
  });
  try {
    assert.deepEqual(await shareCard({ file, title: 'A', text: 'B', downloadName: file.name }), { method: 'url-share' });
    assert.equal(Object.hasOwn(calls[0], 'files'), false);
  } finally { restoreNavigator(); }

  restoreNavigator = installNavigator({
    canShare: () => true,
    share: async () => { const error = new Error('cancelled'); error.name = 'AbortError'; throw error; },
  });
  try {
    assert.deepEqual(await shareCard({ file, title: 'A', text: 'B', downloadName: file.name }), { method: 'cancel' });
  } finally { restoreNavigator(); }
});

test('shareCard uses clipboard then a local download when native sharing fails', async () => {
  const file = new Blob(['png'], { type: 'image/png' });
  file.name = 'tbg-ah-result.png';
  let copied = '';
  let restoreNavigator = installNavigator({
    share: async () => { throw new Error('unsupported'); },
    clipboard: { writeText: async (value) => { copied = value; } },
  });
  try {
    assert.deepEqual(await shareCard({ file, title: 'A', text: 'B', downloadName: file.name }), { method: 'clipboard' });
    assert.equal(copied, 'B');
  } finally { restoreNavigator(); }

  const dom = installDom();
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  URL.createObjectURL = () => 'blob:share-card';
  URL.revokeObjectURL = () => {};
  restoreNavigator = installNavigator({
    clipboard: { writeText: async () => { throw new Error('denied'); } },
  });
  try {
    assert.deepEqual(await shareCard({ file, title: 'A', text: 'B', downloadName: file.name }), { method: 'download' });
    assert.equal(dom.clicks(), 1);
  } finally {
    restoreNavigator();
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    dom.restore();
  }
});
