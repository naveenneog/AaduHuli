import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  LanguagePackError,
  canonicalizeJson,
  hashLanguageManifest,
  initLanguagePacks,
  sha256Hex,
  validateLanguagePackSchema,
  validateTextCatalogCoverage,
  validateLanguageIndex,
  validateLanguageManifest,
  voiceContentId,
} from '../web/js/language-pack.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const encoder = new TextEncoder();
const LANGUAGE_SCHEMA = JSON.parse(await readFile(
  path.resolve(ROOT, '..', 'schemas', 'v1.8', 'language-pack.schema.json'),
  'utf8',
));

class MemoryDb {
  constructor() { this.values = new Map(); }
  async get(key) { return this.values.has(key) ? structuredClone(this.values.get(key)) : undefined; }
  async put(key, value) { this.values.set(key, structuredClone(value)); }
  async delete(key) { return this.values.delete(key); }
  async keys(prefix = '') { return [...this.values.keys()].filter(key => key.startsWith(prefix)); }
}

class MemoryCache {
  constructor() { this.values = new Map(); }
  async put(key, response) {
    this.values.set(String(key), {
      bytes: new Uint8Array(await response.arrayBuffer()),
      headers: [...response.headers.entries()],
      status: response.status,
    });
  }
  async match(key) {
    const value = this.values.get(String(key));
    return value
      ? new Response(value.bytes.slice(), { status: value.status, headers: value.headers })
      : undefined;
  }
}

class MemoryCacheStorage {
  constructor() { this.caches = new Map(); }
  async open(name) {
    if (!this.caches.has(name)) this.caches.set(name, new MemoryCache());
    return this.caches.get(name);
  }
  async delete(name) { return this.caches.delete(name); }
  async keys() { return [...this.caches.keys()]; }
}

function router(resources, calls = []) {
  return async (url, options = {}) => {
    calls.push({ url: String(url), options });
    const item = resources.get(String(url));
    if (item?.error) throw item.error;
    if (!item) return new Response('missing', { status: 404 });
    const headers = new Headers(item.headers ?? {});
    return new Response(item.bytes.slice(), { status: item.status ?? 200, headers });
  };
}

async function textVersion({
  language = 'ta',
  version = '1.8.0-alpha.1',
  contentVersion = 1,
  value = 'வணக்கம்',
  contentLength = false,
} = {}) {
  const filePath = `packs/ah/${language}/${contentVersion}/ui.json`;
  const fileBytes = encoder.encode(`${JSON.stringify({ Hello: value })}\n`);
  const file = {
    path: filePath,
    role: 'ui',
    mediaType: 'application/json',
    bytes: fileBytes.byteLength,
    sha256: await sha256Hex(fileBytes),
  };
  const manifest = {
    format: 'tbg-language-pack',
    schema: 1,
    game: 'ah',
    language,
    version,
    contentVersion,
    component: 'text',
    fallbackLanguage: language === 'en' ? null : 'en',
    bytes: file.bytes,
    sha256: '',
    files: [file],
  };
  manifest.sha256 = await hashLanguageManifest(manifest);
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  const manifestBytes = encoder.encode(manifestText);
  const manifestPath = `packs/ah/${language}/${contentVersion}/text.manifest.json`;
  const entry = {
    language,
    component: 'text',
    version,
    contentVersion,
    manifestPath,
    manifestBytes: manifestBytes.byteLength,
    manifestSha256: await sha256Hex(manifestBytes),
    packBytes: manifest.bytes,
    packSha256: manifest.sha256,
  };
  const resources = new Map([
    [manifestPath, { bytes: manifestBytes, headers: contentLength ? { 'content-length': String(manifestBytes.byteLength) } : {} }],
    [filePath, { bytes: fileBytes, headers: contentLength ? { 'content-length': String(fileBytes.byteLength) } : {} }],
  ]);
  return { entry, manifest, manifestBytes, fileBytes, resources };
}

async function voiceVersion({
  language = 'ta',
  version = '1.8.0-alpha.1',
  contentVersion = 1,
  scope = 'aranya',
  text = 'Welcome',
} = {}) {
  const audioPath = `packs/ah/${language}/${contentVersion}/welcome.mp3`;
  const voiceMapPath = `packs/ah/${language}/${contentVersion}/voice.json`;
  const contentId = await voiceContentId(scope, text);
  const audioBytes = Uint8Array.from([1, 2, 3, 4]);
  const voiceMapBytes = encoder.encode(`${JSON.stringify({ [contentId]: audioPath })}\n`);
  const files = [
    {
      path: voiceMapPath,
      role: 'voice-manifest',
      mediaType: 'application/json',
      bytes: voiceMapBytes.byteLength,
      sha256: await sha256Hex(voiceMapBytes),
    },
    {
      path: audioPath,
      role: 'voice',
      mediaType: 'audio/mpeg',
      bytes: audioBytes.byteLength,
      sha256: await sha256Hex(audioBytes),
      contentId,
      durationMs: 1000,
      voiceId: 'ta-IN-PallaviNeural',
    },
  ];
  const manifest = {
    format: 'tbg-language-pack',
    schema: 1,
    game: 'ah',
    language,
    version,
    contentVersion,
    component: 'voice',
    fallbackLanguage: null,
    bytes: files.reduce((sum, file) => sum + file.bytes, 0),
    sha256: '',
    files,
  };
  manifest.sha256 = await hashLanguageManifest(manifest);
  const manifestBytes = encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`);
  const manifestPath = `packs/ah/${language}/${contentVersion}/voice.manifest.json`;
  const entry = {
    language,
    component: 'voice',
    version,
    contentVersion,
    manifestPath,
    manifestBytes: manifestBytes.byteLength,
    manifestSha256: await sha256Hex(manifestBytes),
    packBytes: manifest.bytes,
    packSha256: manifest.sha256,
  };
  return {
    entry,
    manifest,
    resources: new Map([
      [manifestPath, { bytes: manifestBytes }],
      [voiceMapPath, { bytes: voiceMapBytes }],
      [audioPath, { bytes: audioBytes }],
    ]),
  };
}

function indexFor(entries) {
  return {
    format: 'tbg-language-index',
    schema: 1,
    game: 'ah',
    defaultLanguage: 'en',
    coreLanguages: ['kn', 'en'],
    packs: entries,
  };
}

function service(index, resources, options = {}) {
  const calls = options.calls ?? [];
  const db = options.db ?? new MemoryDb();
  const cacheStorage = options.cacheStorage ?? new MemoryCacheStorage();
  return {
    db,
    cacheStorage,
    calls,
    packs: initLanguagePacks({
      game: 'ah',
      coreLanguages: ['kn', 'en'],
      trustedIndex: index,
      schema: options.schema ?? LANGUAGE_SCHEMA,
      fetchImpl: options.fetchImpl ?? router(resources, calls),
      packBaseUrl: options.packBaseUrl ?? null,
      cacheStorage,
      db,
      storageManager: options.storageManager ?? { estimate: async () => ({ usage: 0, quota: 10000000 }) },
      validateText: options.validateText,
      now: options.now ?? (() => 1000),
    }),
  };
}

async function rejectsCode(promise, code) {
  await assert.rejects(promise, error => error instanceof LanguagePackError && error.code === code);
}

test('validators enforce trusted tuples, safe paths, text/voice separation and fallback rules', async () => {
  const text = await textVersion();
  const voice = await voiceVersion();
  const index = indexFor([text.entry, voice.entry]);
  assert.equal(validateLanguageIndex(index, { game: 'ah' }), true);
  assert.equal(validateLanguagePackSchema(LANGUAGE_SCHEMA, index), true);
  assert.equal(validateLanguagePackSchema(LANGUAGE_SCHEMA, text.manifest), true);
  assert.equal(validateLanguageManifest(text.manifest, { game: 'ah', entry: text.entry }), true);
  assert.equal(validateLanguageManifest(voice.manifest, { game: 'ah', entry: voice.entry }), true);

  const execute = structuredClone(text.manifest);
  execute.execute = 'alert(1)';
  assert.throws(() => validateLanguagePackSchema(LANGUAGE_SCHEMA, execute), /oneOf failed/);
  assert.throws(() => validateLanguageManifest(execute), /unknown field execute/);
  const traversal = structuredClone(text.manifest);
  traversal.files[0].path = 'packs/ah/ta/1/../secret.json';
  assert.throws(() => validateLanguageManifest(traversal), /unsafe pack file path/);
  const voiceFallback = structuredClone(voice.manifest);
  voiceFallback.fallbackLanguage = 'en';
  assert.throws(() => validateLanguageManifest(voiceFallback), /cannot fall back/);
  const voiceAsText = structuredClone(text.manifest);
  voiceAsText.files[0].role = 'voice';
  assert.throws(() => validateLanguageManifest(voiceAsText), /invalid role/);
  assert.throws(() => validateLanguageIndex(indexFor([voice.entry])), /no matching text/);
});

test('RFC 8785 payload identity ignores key order and the top-level sha256 member', async () => {
  assert.equal(canonicalizeJson({ z: 1, a: ['x', true] }), '{"a":["x",true],"z":1}');
  const left = { format: 'x', nested: { z: 1, a: 2 }, sha256: 'a'.repeat(64) };
  const right = { sha256: 'b'.repeat(64), nested: { a: 2, z: 1 }, format: 'x' };
  assert.equal(await hashLanguageManifest(left), await hashLanguageManifest(right));
});

test('voiceContentId is a stable, scoped full-SHA identifier', async () => {
  assert.equal(
    await voiceContentId('aranya', 'Hello'),
    'voice.aranya.185f8db32271fe25f561a6fc938b2e264306ec304eda518007d1764826381969',
  );
  assert.notEqual(await voiceContentId('ui', 'Hello'), await voiceContentId('aranya', 'Hello'));
  await assert.rejects(voiceContentId('../ui', 'Hello'), /scope/);
  await assert.rejects(voiceContentId('ui', ''), /text/);
});

test('coverage helper proves required keys and rejects unapproved English echoes', () => {
  const catalogs = {
    byRole: { ui: ['ui.json'] },
    byPath: { 'ui.json': { Hello: 'வணக்கம்', AI: 'AI' } },
    merged: { Hello: 'வணக்கம்', AI: 'AI' },
    conflicts: [],
  };
  assert.equal(validateTextCatalogCoverage({
    language: 'ta',
    catalogs,
    requiredByRole: { ui: ['Hello', 'AI'] },
    englishByRole: { ui: { Hello: 'Hello', AI: 'AI' } },
    allowEnglishEcho: ['AI'],
  }), true);
  assert.throws(() => validateTextCatalogCoverage({
    language: 'ta',
    catalogs,
    requiredByRole: { ui: ['Hello', 'AI'] },
    englishByRole: { ui: { Hello: 'Hello', AI: 'AI' } },
  }), /echoes English/);
  assert.throws(() => validateTextCatalogCoverage({
    language: 'ta',
    catalogs,
    requiredByRole: { ui: ['Missing'] },
  }), /missing ui:Missing/);
});

test('fresh core performs zero optional requests and compatibility mode remains fetch-free', async () => {
  const text = await textVersion();
  const calls = [];
  const { packs } = service(indexFor([text.entry]), text.resources, { calls });
  assert.equal((await packs.status('ta', 'text')).state, 'available');
  assert.equal((await packs.status('en', 'text')).state, 'core');
  assert.equal((await packs.list()).find(row => row.language === 'ta').voice.state, 'unavailable');
  assert.equal(calls.length, 0);

  const compatibility = initLanguagePacks({
    game: 'ah',
    coreLanguages: ['kn', 'en'],
    trustedIndex: indexFor([text.entry]),
    fetchImpl: router(new Map(), calls),
    cacheStorage: new MemoryCacheStorage(),
    db: new MemoryDb(),
    compatibility: {
      languages: ['hi'],
      components: ['text', 'voice'],
      loadText: async () => ({ Hello: 'नमस्ते' }),
    },
  });
  assert.equal((await compatibility.activate('hi')).catalogs.merged.Hello, 'नमस्ते');
  assert.equal((await compatibility.getCatalog('hi', 'ui')).Hello, 'नमस्ते');
  assert.equal(await compatibility.getCatalog('hi', 'world', { world: 'aranya' }), null);
  assert.equal(calls.length, 0);
});

test('remote pack base resolves manifest and file fetches against the configured origin', async () => {
  const text = await textVersion();
  const base = 'https://naveenneog.github.io/AaduHuli/';
  const resources = new Map(
    [...text.resources].map(([key, value]) => [new URL(key, base).href, value]),
  );
  const setup = service(indexFor([text.entry]), resources, { packBaseUrl: base });

  await setup.packs.install('ta');

  assert.deepEqual(setup.calls.map(({ url }) => url), [
    new URL(text.entry.manifestPath, base).href,
    new URL(text.manifest.files[0].path, base).href,
  ]);
});

test('pack base requires an absolute HTTPS URL except for local HTTP proofs', async () => {
  const text = await textVersion();
  const index = indexFor([text.entry]);

  assert.throws(() => service(index, text.resources, { packBaseUrl: 'packs/' }), /absolute URL/);
  assert.throws(
    () => service(index, text.resources, { packBaseUrl: 'http://example.com/AaduHuli/' }),
    /https/,
  );
  assert.doesNotThrow(
    () => service(index, text.resources, { packBaseUrl: 'http://localhost:5191/AaduHuli/' }),
  );
  assert.doesNotThrow(
    () => service(index, text.resources, { packBaseUrl: 'http://127.0.0.1:5191/AaduHuli/' }),
  );
});

test('absolute, cross-origin and parent-escaping index paths are rejected before fetching', async () => {
  const text = await textVersion();
  for (const manifestPath of [
    'https://evil.example/packs/ah/ta/1/text.manifest.json',
    '//evil.example/packs/ah/ta/1/text.manifest.json',
    'packs/ah/ta/1/../text.manifest.json',
  ]) {
    const entry = { ...text.entry, manifestPath };
    const calls = [];
    assert.throws(
      () => service(indexFor([entry]), text.resources, { calls, packBaseUrl: 'https://example.com/AaduHuli/' }),
      error => error instanceof LanguagePackError
        && (error.code === 'invalid-manifest' || error.code === 'invalid-index'),
    );
    assert.equal(calls.length, 0);
  }
});

test('remote install keeps relative cache keys and activates offline without fetching', async () => {
  const text = await textVersion();
  const index = indexFor([text.entry]);
  const base = 'https://naveenneog.github.io/AaduHuli/';
  const resources = new Map(
    [...text.resources].map(([key, value]) => [new URL(key, base).href, value]),
  );
  const installed = service(index, resources, { packBaseUrl: base });
  await installed.packs.install('ta');

  const offline = service(index, new Map(), {
    db: installed.db,
    cacheStorage: installed.cacheStorage,
    fetchImpl: async () => { throw new Error('offline'); },
    packBaseUrl: base,
  });
  const active = await offline.packs.activate('ta');
  const cached = await offline.packs.match('ta', 'text', text.manifest.files[0].path);

  assert.equal(active.source, 'pack');
  assert.equal(active.catalogs.merged.Hello, 'வணக்கம்');
  assert.equal((await cached.json()).Hello, 'வணக்கம்');
});

test('text install is atomic, accepts a missing Content-Length and reloads offline', async () => {
  const text = await textVersion();
  const index = indexFor([text.entry]);
  const first = service(index, text.resources);
  assert.equal((await first.packs.install('ta', { component: 'text' })).state, 'installed');
  assert.equal((await first.packs.activate('ta')).catalogs.merged.Hello, 'வணக்கம்');
  assert.equal((await first.packs.status('ta', 'text')).state, 'installed');
  assert.equal((await first.packs.estimate()).installedBytes, text.entry.packBytes);

  const offline = service(index, new Map(), {
    db: first.db,
    cacheStorage: first.cacheStorage,
    fetchImpl: async () => { throw new Error('offline'); },
  });
  const active = await offline.packs.activate('ta');
  assert.equal(active.source, 'pack');
  assert.equal(active.catalogs.merged.Hello, 'வணக்கம்');
  const cached = await offline.packs.match('ta', 'text', text.manifest.files[0].path);
  assert.equal((await cached.json()).Hello, 'வணக்கம்');
});

test('lying lengths, truncation and hashes fail without publishing a pointer or cache', async () => {
  const text = await textVersion({ contentLength: true });
  const index = indexFor([text.entry]);
  const lying = new Map(text.resources);
  lying.set(text.entry.manifestPath, {
    ...lying.get(text.entry.manifestPath),
    headers: { 'content-length': String(text.entry.manifestBytes + 1) },
  });
  const first = service(index, lying);
  await rejectsCode(first.packs.install('ta'), 'size-mismatch');
  assert.equal(first.db.values.size, 0);
  assert.equal(first.cacheStorage.caches.size, 0);

  const corrupt = new Map(text.resources);
  corrupt.set(text.manifest.files[0].path, { bytes: Uint8Array.from([1, 2]) });
  const second = service(index, corrupt);
  await rejectsCode(second.packs.install('ta'), 'size-mismatch');
  assert.equal(second.db.values.size, 0);
  assert.equal(second.cacheStorage.caches.size, 0);

  const wrongHash = structuredClone(text.entry);
  wrongHash.manifestSha256 = 'f'.repeat(64);
  const third = service(indexFor([wrongHash]), text.resources);
  await rejectsCode(third.packs.install('ta'), 'hash-mismatch');
  assert.equal(third.db.values.size, 0);
});

test('quota and abort checks happen before an optional component is published', async () => {
  const text = await textVersion();
  const quota = service(indexFor([text.entry]), text.resources, {
    storageManager: { estimate: async () => ({ usage: 99, quota: 100 }) },
  });
  await rejectsCode(quota.packs.install('ta'), 'quota');
  assert.equal(quota.calls.length, 0);
  assert.equal(quota.db.values.size, 0);

  const aborted = service(indexFor([text.entry]), text.resources);
  const controller = new AbortController();
  controller.abort();
  await rejectsCode(aborted.packs.install('ta', { signal: controller.signal }), 'aborted');
  assert.equal(aborted.calls.length, 0);
  assert.equal(aborted.db.values.size, 0);

  const offline = service(indexFor([text.entry]), text.resources, {
    fetchImpl: async () => { throw new Error('offline'); },
  });
  await rejectsCode(offline.packs.install('ta'), 'fetch-failed');
  assert.equal(offline.db.values.size, 0);
});

test('coverage rejection and a failed upgrade preserve the previous verified version', async () => {
  const v1 = await textVersion({ contentVersion: 1, value: 'முதல்' });
  const v2 = await textVersion({ version: '1.8.0-alpha.2', contentVersion: 2, value: 'Hello' });
  const oldIndex = indexFor([v1.entry]);
  const first = service(oldIndex, v1.resources, {
    validateText: ({ catalogs }) => catalogs.merged.Hello === 'Hello' ? 'echoed English' : true,
  });
  await first.packs.install('ta');
  assert.equal((await first.packs.activate('ta')).catalogs.merged.Hello, 'முதல்');

  const resources = new Map([...v1.resources, ...v2.resources]);
  const upgraded = service(indexFor([v1.entry, v2.entry]), resources, {
    db: first.db,
    cacheStorage: first.cacheStorage,
    validateText: ({ catalogs }) => catalogs.merged.Hello === 'Hello' ? 'echoed English' : true,
  });
  assert.equal((await upgraded.packs.status('ta', 'text')).updateAvailable, true);
  await rejectsCode(upgraded.packs.install('ta'), 'coverage');
  assert.equal((await upgraded.packs.activate('ta')).catalogs.merged.Hello, 'முதல்');
  assert.equal((await upgraded.packs.status('ta', 'text')).updateAvailable, true);
});

test('concurrent installs serialize and fetch one copy of the selected version', async () => {
  const text = await textVersion();
  const calls = [];
  const { packs } = service(indexFor([text.entry]), text.resources, { calls });
  const [left, right] = await Promise.all([packs.install('ta'), packs.install('ta')]);
  assert.equal(left.state, 'installed');
  assert.equal(right.state, 'installed');
  assert.equal(calls.filter(call => call.url === text.entry.manifestPath).length, 1);
  assert.equal(calls.filter(call => call.url === text.manifest.files[0].path).length, 1);
});

test('voice is independent, requires text, has no pack fallback and validates its map', async () => {
  const text = await textVersion();
  const voice = await voiceVersion();
  const resources = new Map([...text.resources, ...voice.resources]);
  const setup = service(indexFor([text.entry, voice.entry]), resources);
  await rejectsCode(setup.packs.install('ta', { component: 'voice' }), 'text-required');
  await setup.packs.install('ta', { component: 'text' });

  const badMap = new Map(resources);
  const voiceMap = voice.manifest.files.find(file => file.role === 'voice-manifest');
  const invalidBytes = encoder.encode('{"ah.voice.other":"packs/ah/ta/1/welcome.mp3"}\n');
  badMap.set(voiceMap.path, { bytes: invalidBytes });
  const badVoiceEntry = structuredClone(voice.entry);
  const badManifest = structuredClone(voice.manifest);
  badManifest.files[0].bytes = invalidBytes.byteLength;
  badManifest.files[0].sha256 = await sha256Hex(invalidBytes);
  badManifest.bytes = badManifest.files.reduce((sum, file) => sum + file.bytes, 0);
  badManifest.sha256 = await hashLanguageManifest(badManifest);
  const badManifestBytes = encoder.encode(`${JSON.stringify(badManifest, null, 2)}\n`);
  badVoiceEntry.manifestBytes = badManifestBytes.byteLength;
  badVoiceEntry.manifestSha256 = await sha256Hex(badManifestBytes);
  badVoiceEntry.packBytes = badManifest.bytes;
  badVoiceEntry.packSha256 = badManifest.sha256;
  badMap.set(badVoiceEntry.manifestPath, { bytes: badManifestBytes });

  const badService = service(indexFor([text.entry, badVoiceEntry]), badMap, {
    db: setup.db,
    cacheStorage: setup.cacheStorage,
  });
  await rejectsCode(badService.packs.install('ta', { component: 'voice' }), 'coverage');
  assert.equal((await badService.packs.status('ta', 'text')).state, 'installed');
  assert.equal((await badService.packs.activate('ta')).catalogs.merged.Hello, 'வணக்கம்');

  const goodService = service(indexFor([text.entry, voice.entry]), resources, {
    db: setup.db,
    cacheStorage: setup.cacheStorage,
  });
  assert.equal((await goodService.packs.install('ta', { component: 'voice' })).state, 'installed');
  const audio = await goodService.packs.match('ta', 'voice', voice.manifest.files[1].path);
  assert.deepEqual(new Uint8Array(await audio.arrayBuffer()), Uint8Array.from([1, 2, 3, 4]));
});

test('getVoiceFile resolves only the installed scoped voice and remains offline-safe', async () => {
  const text = await textVersion();
  const voice = await voiceVersion({ scope: 'aranya', text: 'Welcome' });
  const index = indexFor([text.entry, voice.entry]);
  const resources = new Map([...text.resources, ...voice.resources]);
  const installed = service(index, resources);
  await installed.packs.install('ta', { component: 'text' });
  await installed.packs.install('ta', { component: 'voice' });

  const offline = service(index, new Map(), {
    db: installed.db,
    cacheStorage: installed.cacheStorage,
    fetchImpl: async () => { throw new Error('offline'); },
  });
  const response = await offline.packs.getVoiceFile('ta', 'Welcome', 'aranya');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), Uint8Array.from([1, 2, 3, 4]));
  assert.equal(await offline.packs.getVoiceFile('ta', 'Welcome', 'ui'), null);
  assert.equal(await offline.packs.getVoiceFile('ta', 'Missing', 'aranya'), null);

  await offline.packs.remove('ta', { component: 'voice' });
  assert.equal(await offline.packs.getVoiceFile('ta', 'Welcome', 'aranya'), null);
});

test('repair keeps committed caches, removes abandoned/corrupt caches and downgrades active text', async () => {
  const text = await textVersion();
  const setup = service(indexFor([text.entry]), text.resources);
  await setup.packs.install('ta');
  await setup.packs.activate('ta');
  const pointer = [...setup.db.values.values()][0];
  const activeCache = setup.cacheStorage.caches.get(pointer.cacheName);
  await setup.cacheStorage.open('tbg-lp:ah:orphan');
  let report = await setup.packs.repair();
  assert.deepEqual(report.kept, ['ta/text']);
  assert.deepEqual(report.orphaned, ['tbg-lp:ah:orphan']);

  activeCache.values.delete(text.manifest.files[0].path);
  report = await setup.packs.repair();
  assert.deepEqual(report.removed, ['ta/text']);
  assert.equal((await setup.packs.status('ta', 'text')).state, 'available');
  assert.equal(setup.packs.active().language, 'en');
});

test('remove clears only pack storage and never changes core language availability', async () => {
  const text = await textVersion();
  const setup = service(indexFor([text.entry]), text.resources);
  await setup.packs.install('ta');
  await setup.packs.activate('ta');
  assert.equal(await setup.packs.remove('ta', { component: 'text' }), true);
  assert.equal(setup.packs.active().language, 'en');
  assert.equal((await setup.packs.status('ta', 'text')).state, 'available');
  assert.equal((await setup.packs.status('kn', 'text')).state, 'core');
  await rejectsCode(setup.packs.remove('en'), 'core');
});

test('staged AH trusted index and Tamil component are fully hash-addressed', async () => {
  const indexPath = path.join(ROOT, 'web', 'packs', 'ah', 'language-index.json');
  const index = JSON.parse(await readFile(indexPath, 'utf8'));
  validateLanguageIndex(index, { game: 'ah' });
  const entry = index.packs.find((pack) => pack.language === 'ta' && pack.component === 'text');
  assert.ok(entry, 'Tamil text pack is present');
  const manifestBytes = new Uint8Array(await readFile(path.join(ROOT, 'web', entry.manifestPath)));
  assert.equal(await sha256Hex(manifestBytes), entry.manifestSha256);
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  validateLanguageManifest(manifest, { game: 'ah', entry });
  assert.equal(await hashLanguageManifest(manifest), entry.packSha256);
  let total = 0;
  const resources = new Map([[entry.manifestPath, { bytes: manifestBytes }]]);
  for (const file of manifest.files) {
    const bytes = new Uint8Array(await readFile(path.join(ROOT, 'web', file.path)));
    assert.equal(bytes.byteLength, file.bytes);
    assert.equal(await sha256Hex(bytes), file.sha256);
    total += bytes.byteLength;
    resources.set(file.path, { bytes });
  }
  assert.equal(total, entry.packBytes);
  const setup = service(index, resources);
  await setup.packs.install('ta');
  const active = await setup.packs.activate('ta');
  assert.equal(active.catalogs.merged.Skip, 'தவிர்');
  assert.strictEqual(await setup.packs.getCatalog('ta', 'ui'), active.catalogs.byPath[active.catalogs.byRole.ui[0]]);
  const worldPath = active.catalogs.byRole.world.find(value => value.endsWith('/world-aranya.json'));
  assert.strictEqual(
    await setup.packs.getCatalog('ta', 'world', { world: 'aranya' }),
    active.catalogs.byPath[worldPath],
  );
  assert.equal(await setup.packs.getCatalog('ta', 'world', { world: 'missing' }), null);
  assert.equal(await setup.packs.getCatalog('en', 'ui'), null);
  await assert.rejects(() => setup.packs.getCatalog('ta', 'campaign'), /role must be ui or world/);
  await assert.rejects(
    () => setup.packs.getCatalog('ta', 'world', { world: '../aranya' }),
    /world is invalid/,
  );
  await setup.packs.activate('en');
  assert.equal(await setup.packs.getCatalog('en', 'ui'), null);
});
