// Aadu Huli — real 3D renderer (Three.js + Unreal bloom). Draws the triangular
// lattice, glowing tiger/goat pieces, handles taps (raycast), animates steps,
// jumps and captures, runs the asymmetric AI, and reveals the world's teaching
// (with narration) on capture / trap / win. Pure rules live in logic.js.
import * as THREE from '../vendor/three.module.js';
import { EffectComposer } from '../vendor/EffectComposer.js';
import { RenderPass } from '../vendor/RenderPass.js';
import { UnrealBloomPass } from '../vendor/UnrealBloomPass.js';
import { OutputPass } from '../vendor/OutputPass.js';
import { legalMoves, applyMove, bestMove, movesFrom } from './logic.js';
import { makeNode, makePiece } from './pieces3d.js';
import { applyEnvironment, addContactShadow, applyRealistic, loadTexture, addTableWorld } from './sky.js';
import { initTutorial } from './tutorial.js';
import { maybeAutoDemo } from './auto-demo.js';
import { createGrandEffects, playOpening } from './grand.js';
import { initSettings, applySettings } from './settings.js';
import { initSave } from './save.js';
import { createCoachOverlay } from './coach3d.js';
import { initLearn } from './learn.js';
import { initPuzzleUI } from './puzzle-ui.js';
import { makeAhPuzzleIface } from './puzzle-iface.js';
import { initProfile } from './profile.js';
import { initProfileUI } from './profile-ui.js';
import { validateAchievementRegistry, evaluateAchievements, newUnlocks, recordUnlocks } from './achievements.js';
import { createAhAchievementEvaluators } from './achievement-insights.js';
import { renderShareCard, shareCard as shareRenderedCard } from './share-card.js';
import { drawShareBoard } from './share-board.js';
import { buildSpectateLog, initSpectate } from './spectate.js';
import { initSpectateUI } from './spectate-ui.js';
import { createAhSpectateDriver } from './spectate-driver.js';
import { encode as encodeChallenge } from './challenge-link.js';
import { openLanguagePackDb, initLanguagePacks } from './language-pack.js';
import { initLanguageStoreUI } from './language-store-ui.js';
import { setLang as i18nSetLang, savedLang, loadWorldI18n, loadUII18n, localizeUI, setCatalogSource as i18nSetCatalogSource, t as tr } from './i18n.js';
import { createRngSuite } from './rng.js';
import { checkpoint, createLog, derive, setResult } from './action-log.js';
import { loadRuleset } from './ruleset.js';
import { loadWorld } from './world-loader.js';
import { projectAhWorldV2 } from './world-projection.js';
import { loadScenario, scenarioToLog } from './scenario.js';
import { initReplayPlayer } from './replay-player.js';
import { initReplayUI } from './replay-ui.js';
import { describeAhTransition } from './replay-insights.js';
import { createModeToken } from './mode-token.js';
import {
  createEngineAdapter, ENGINE, toAction, validateReplayAction, validateReplaySide,
} from './engine-adapter.js';
import * as audio from './audio.js';

const $ = (s) => document.querySelector(s);
const hexInt = (h) => parseInt(String(h || '#000').replace('#', ''), 16) || 0;
const hexBlend = (a, b, t) => { a = hexInt(a); b = hexInt(b); const ch = (s) => { const x = Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t); return x; }; return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freshSeed = () => {
  const words = new Uint32Array(2);
  globalThis.crypto.getRandomValues(words);
  return `0x${words[0].toString(16).padStart(8, '0')}${words[1].toString(16).padStart(8, '0')}`;
};
const easeIO = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const tween = (dur, fn) => new Promise((res) => {
  const t0 = performance.now();
  const step = () => { const p = Math.min(1, (performance.now() - t0) / dur); fn(p); p < 1 ? requestAnimationFrame(step) : res(); };
  requestAnimationFrame(step);
});
const SP = 1.35;   // node spacing in world units
const ACH_ICON_GLYPH = {
  'board-knot': '🪢', 'victory-leaf': '🍃', 'puzzle-knot': '🧩', 'daily-lamp': '🪔', 'streak-thread': '🧵',
  'trap-ring': '🎯', 'tiger-paw': '🐯', 'goat-shield': '🐐', 'seed-hand': '🌱', 'relay-loop': '🔁',
  'harvest-bowl': '🥣', 'balance-scale': '⚖️', 'cowrie-shell': '🐚', 'home-gate': '🏠', 'safe-cell': '🛡️',
  'mill-wheel': '🎡', 'flying-stone': '🪨', 'capture-ring': '💍',
};

async function main() {
  const params = new URLSearchParams(location.search);
  let cfg = {};
  try { cfg = JSON.parse(sessionStorage.getItem('ah.game') || '{}'); } catch { cfg = {}; }
  const safeId = (value, fallback = '') => /^[a-z0-9.-]+$/i.test(value || '') ? value : fallback;
  const scenarioId = safeId(params.get('scenario'));
  const scenario = scenarioId
    ? await loadScenario(`scenarios/${scenarioId}.json`, { game: 'ah', id: scenarioId })
    : null;
  const worldId = safeId(scenario?.world || params.get('world') || cfg.world, 'parampare');
  const rulesetId = safeId(scenario?.ruleset.id || params.get('ruleset') || cfg.ruleset, 'ah.base');
  const ruleset = await loadRuleset(`rulesets/${rulesetId}.json`, { game: 'ah', id: rulesetId });
  const engine = createEngineAdapter({ ruleset });
  let rng = createRngSuite({
    algorithm: scenario?.rng.algorithm,
    seed: scenario?.rng.seed ?? params.get('seed') ?? cfg.seed ?? freshSeed(),
  });
  const freshLog = () => scenario ? scenarioToLog(scenario) : createLog({
    game: 'ah',
    engine: ENGINE,
    ruleset: engine.ruleset,
    world: worldId,
    rng,
  });
  const initial = derive(freshLog(), engine);
  rng = initial.rng;
  cfg.seed = rng.seed;
  cfg.ruleset = rulesetId;
  try { sessionStorage.setItem('ah.game', JSON.stringify(cfg)); } catch { /* session persistence is optional */ }
  const aiRng = (side) => rng.stream(side === 'G' ? 'ai:0' : 'ai:1');
  const rand = (values) => rng.stream('audio').pick(values);
  const world = await loadWorld(worldId, { game: 'ah', projector: projectAhWorldV2 });
  if (world.schema === 2 && !world.rulesetCompatibility.some(ref =>
    ref.id === ruleset.id && ref.version === ruleset.version)) {
    throw new RangeError(`World ${worldId} is incompatible with ruleset ${ruleset.id}@${ruleset.version}`);
  }
  const uiLang = savedLang('ah');
  i18nSetLang(uiLang);
  audio.setLang(uiLang);
  document.documentElement.lang = uiLang;
  await loadWorldI18n(worldId);
  await loadUII18n('ah');
  localizeUI();
  const T = world.theme || {};
  const REALISTIC = !!world.realistic;
  const mode = params.get('mode') || cfg.mode || 'ai';           // 'ai' | 'hotseat'
  const humanSide = (params.get('side') || cfg.side || 'G').toUpperCase() === 'T' ? 'T' : 'G';
  const level = Math.max(1, Math.min(3, +(params.get('level') || cfg.level || 2)));
  document.body.classList.add('cinematic-opening');
  document.title = `${world.kannada || ''} · ${world.title} — Aadu Huli`;
  $('#title').textContent = world.kannada || world.title;
  $('#kn').textContent = world.title;

  const controls = (side) => mode === 'hotseat' || side === humanSide;

  // ---------------------------------------------------------------- state
  let state = initial.state;
  let busy = true, selected = null, targets = [];
  let settingsApi = null, save = null, learn = null, replayPlayer = null, replayUI = null, puzzleUI = null;
  let learning = false, replaying = false, puzzling = false, replayReturn = null, lessonMove = null;
  let puzzleMoveCount = 0, lastPuzzleShare = null, lastResultShare = null;
  let spectate = null, spectateUI = null;
  let languagePacks = null, languageStoreUI = null, languagePacksReady = Promise.resolve(null);
  const modeToken = createModeToken('opening');
  const storeSeed = () => {
    cfg.seed = rng.seed;
    try { sessionStorage.setItem('ah.game', JSON.stringify(cfg)); } catch { /* session persistence is optional */ }
  };
  const rngUse = (stream, before) => {
    const draws = stream.draws - before;
    return draws > 0 ? [{ stream: stream.name, draws }] : undefined;
  };
  const recordAction = (side, move, rngUses) => {
    if (learning || puzzling || !save) return;
    const stateHash = engine.hash(state);
    save.record({ side, action: toAction(move), rngUses, stateHash });
    if (save.log.actions.length % 16 === 0) {
      checkpoint(save.log, {
        afterAction: save.log.actions.length,
        state: JSON.parse(JSON.stringify(state)),
        rngState: rng.snapshot({ canonicalOnly: true }),
        stateHash,
      });
      save.persist();
    }
    if (state.winner) {
      setResult(save.log, { winner: state.winner, afterAction: save.log.actions.length });
      save.persist();
    }
  };

  // ---------------------------------------------------------------- three
  const MOBILE = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 760;
  const renderer = new THREE.WebGLRenderer({ antialias: !MOBILE, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, MOBILE ? 1.5 : 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = !MOBILE;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  $('#stage').appendChild(renderer.domElement);
  const gl = renderer.getContext(); const gpuInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const softwareRenderer = gpuInfo && /swiftshader/i.test(gl.getParameter(gpuInfo.UNMASKED_RENDERER_WEBGL));

  const scene = new THREE.Scene();
  const bg = hexInt(T.bg || '#0c1408');
  applyEnvironment(renderer, scene, { top: hexBlend(T.bg, T.accent, REALISTIC ? 0.10 : 0.20), mid: hexBlend(T.bg, T.board, REALISTIC ? 0.35 : 0.55), bottom: T.bg || '#0c1408' });
  if (REALISTIC && !softwareRenderer) applyRealistic(renderer, scene, 'assets/realistic/env.jpg');
  scene.fog = new THREE.Fog(hexInt(T.fog || T.bg || '#0c1408'), 26, 72);

  const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.1, 200);

  scene.add(new THREE.HemisphereLight(hexInt(T.accent || '#e8c24a'), hexInt(T.board || '#1c2a12'), 0.75));
  const key = new THREE.DirectionalLight(0xffd7a3, REALISTIC ? 1.18 : 1.08);
  key.position.set(6, 13, 7);
  if (!MOBILE) {
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
    const d = 9; Object.assign(key.shadow.camera, { left: -d, right: d, top: d, bottom: -d, near: 1, far: 40 });
    key.shadow.bias = -0.0002; key.shadow.normalBias = 0.03;
  }
  scene.add(key);
  scene.add(new THREE.AmbientLight(0xffffff, 0.14));

  // bloom pipeline — this is what makes the emissive pieces "glow and glory"
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), REALISTIC ? 0.08 : (MOBILE ? 0.58 : 0.68), 0.9, REALISTIC ? 0.6 : 0.24);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---------------------------------------------------------------- board build
  const board = state.board;
  const cx = 0, cz = (board.rows - 1) / 2;
  const nodePos = board.nodes.map((n) => new THREE.Vector3((n.x) * SP + cx, 0, (n.y - cz) * SP));
  const boardRadius = Math.max(...nodePos.map((p) => Math.hypot(p.x, p.z))) + 1.4;

  // ground slab
  const slab = new THREE.Mesh(
    new THREE.CircleGeometry(boardRadius + 1.6, 48),
    REALISTIC
      ? new THREE.MeshStandardMaterial({ map: loadTexture(`assets/${worldId}/board.jpg`, [1, 1]), roughness: 0.55, metalness: 0.08, envMapIntensity: 1.15 })
      : new THREE.MeshStandardMaterial({ color: hexInt(T.board || '#1c2a12'), roughness: 0.7, metalness: 0.22, envMapIntensity: 0.5 }),
  );
  slab.rotation.x = -Math.PI / 2; slab.position.y = -0.02; slab.receiveShadow = true; scene.add(slab);
  addContactShadow(scene, boardRadius + 2.4, -0.015, 0.5);
  if (REALISTIC) addTableWorld(scene, { radius: (boardRadius + 1.6) * 2.3, tableY: -0.12, woodUrl: `assets/${worldId}/board.jpg`, tableUrl: `assets/${worldId}/table.jpg`, tableRepeat: [4, 4], floorHex: hexInt(T.bg) });

  // glowing edges between adjacent nodes
  const edgeMat = new THREE.MeshStandardMaterial(REALISTIC
    ? { color: hexInt(T.node), emissive: 0x000000, roughness: 0.4, metalness: 0.85, envMapIntensity: 1.2 }
    : { color: hexInt(T.node), emissive: hexInt(T.node), emissiveIntensity: 0.7, roughness: 0.5, metalness: 0.3 });
  const seen = new Set();
  for (const n of board.nodes) for (const a of board.adj[n.id]) {
    const key2 = n.id < a ? `${n.id}-${a}` : `${a}-${n.id}`;
    if (seen.has(key2)) continue; seen.add(key2);
    const p = nodePos[n.id], q = nodePos[a];
    const len = p.distanceTo(q);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, len, 8), edgeMat);
    tube.position.copy(p).add(q).multiplyScalar(0.5); tube.position.y = 0.02;
    tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize());
    scene.add(tube);
  }

  // node discs
  const nodeMat = new THREE.MeshStandardMaterial(REALISTIC
    ? { color: hexInt(T.node), emissive: 0x000000, roughness: 0.4, metalness: 0.85, envMapIntensity: 1.2 }
    : { color: hexInt(T.node), emissive: hexInt(T.node), emissiveIntensity: 0.35, roughness: 0.45, metalness: 0.4, envMapIntensity: 0.7 });
  const ringMat = new THREE.MeshStandardMaterial(REALISTIC
    ? { color: hexInt(T.accent), emissive: 0x000000, roughness: 0.35, metalness: 0.9, envMapIntensity: 1.3 }
    : { color: hexInt(T.accent), emissive: hexInt(T.accent), emissiveIntensity: 0.5, roughness: 0.3, metalness: 0.5, envMapIntensity: 0.9 });
  const nodeMeshes = board.nodes.map((n) => {
    const g = makeNode(nodeMat, ringMat);
    g.position.copy(nodePos[n.id]); g.userData.node = n.id; scene.add(g); return g;
  });

  // destination markers + selection ring (reused)
  const markMat = new THREE.MeshStandardMaterial({ color: hexInt(T.accent), emissive: hexInt(T.accent), emissiveIntensity: 1.3, transparent: true, opacity: 0.9 });
  const marks = [];
  const selRing = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.05, 12, 32), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.6 }));
  selRing.rotation.x = Math.PI / 2; selRing.visible = false; scene.add(selRing);

  // ---------------------------------------------------------------- materials for pieces
  const mkMat = (hex, emi) => new THREE.MeshStandardMaterial(REALISTIC
    ? { color: hexInt(hex), emissive: 0x000000, roughness: 0.6, metalness: 0.12, envMapIntensity: 1.1 }
    : { color: hexInt(hex), emissive: hexInt(hex), emissiveIntensity: emi, roughness: 0.32, metalness: 0.5, envMapIntensity: 0.7 });
  const tigerMats = { body: mkMat(T.tiger, 0.42), dark: new THREE.MeshStandardMaterial({ color: 0x1a1008, emissive: 0x000000, roughness: 0.7 }), eye: mkMat(T.accent, 1.6) };
  const goatMats = { body: mkMat(T.goat, 0.3), dark: new THREE.MeshStandardMaterial({ color: 0x3a2c1c, roughness: 0.8 }), eye: mkMat(T.accent, 1.4) };

  const pieceMeshes = new Map();   // node id -> mesh
  function spawn(kind, node) {
    const m = makePiece(kind, kind === 'T' ? tigerMats : goatMats);
    m.position.copy(nodePos[node]); m.userData.kind = kind; scene.add(m); pieceMeshes.set(node, m);
    return m;
  }
  // initial tigers
  state.cells.forEach((c, i) => { if (c === 'T') spawn('T', i); });

  // ---------------------------------------------------------------- camera fit + controls
  let az = 0, pol = MOBILE ? 0.62 : 0.72, dist = boardRadius / Math.tan((camera.fov * Math.PI / 180) / 2) * (MOBILE ? 1.15 : 1.0);
  const target = new THREE.Vector3(0, 0, 0);
  function place() {
    pol = Math.max(0.18, Math.min(1.35, pol));
    dist = Math.max(boardRadius * 0.8, Math.min(boardRadius * 3, dist));
    camera.position.set(
      target.x + dist * Math.sin(pol) * Math.sin(az),
      target.y + dist * Math.cos(pol),
      target.z + dist * Math.sin(pol) * Math.cos(az),
    );
    camera.lookAt(target);
  }
  place();
  const grand = createGrandEffects({ scene, boardRadius, accent: hexInt(T.accent), realistic: REALISTIC, mobile: MOBILE });
  const coach = createCoachOverlay({ scene });

  const canvas = renderer.domElement;
  const ptrs = new Map(); let dragged = false, pinchD = 0;
  canvas.addEventListener('pointerdown', (e) => { ptrs.set(e.pointerId, e); dragged = false; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, e);
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (pinchD) { dist *= pinchD / d; place(); } pinchD = d; dragged = true;
    } else if (ptrs.size === 1 && (e.buttons || e.pressure)) {
      const dx = e.clientX - prev.clientX, dy = e.clientY - prev.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 2) dragged = true;
      az -= dx * 0.006; pol -= dy * 0.006; place();
    }
  });
  const endPtr = (e) => {
    const tracked = ptrs.has(e.pointerId);
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinchD = 0;
    if (tracked && !dragged && e.type === 'pointerup') onTap(e);
  };
  canvas.addEventListener('pointerup', endPtr);
  canvas.addEventListener('pointercancel', (e) => ptrs.delete(e.pointerId));
  canvas.addEventListener('wheel', (e) => { dist *= 1 + Math.sign(e.deltaY) * 0.08; place(); }, { passive: true });

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); place();
  });

  // ---------------------------------------------------------------- raycast tap
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
  function pickNode(e) {
    ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    // intersect node meshes (recursive) and pieces; map to nearest node id
    const objs = [...nodeMeshes, ...pieceMeshes.values()];
    const hits = ray.intersectObjects(objs, true);
    if (!hits.length) return null;
    let o = hits[0].object; while (o && o.userData.node === undefined && o.parent) o = o.parent;
    if (o && o.userData.node !== undefined) return o.userData.node;
    // piece hit -> find its node
    for (const [node, mesh] of pieceMeshes) { let p = hits[0].object; while (p) { if (p === mesh) return node; p = p.parent; } }
    return null;
  }

  function onTap(e) {
    if (replaying || busy || state.winner || (!learning && !puzzling && !controls(state.turn))) return;
    const node = pickNode(e); if (node === null) return;
    if (learning && !lessonMove) return;
    clearHint();
    audio.unlock(worldId); 
    const side = state.turn;
    // placement: goats tap an empty node to place
    if (side === 'G' && state.phase === 'placement') {
      const move = { type: 'place', to: node };
      if (state.cells[node] === null && lessonAllows(move)) commit(move);
      return;
    }
    // movement: select own piece, then a destination
    if (state.cells[node] === side) {
      if (learning && lessonMove.from !== node) return;
      selected = node; targets = movesFrom(state, node); showTargets(); return;
    }
    if (selected !== null) {
      const mv = targets.find((m) => m.to === node);
      if (mv && lessonAllows(mv)) { clearTargets(); commit(mv); }
    }
  }

  const sameMove = (a, b) => !!a && !!b && a.type === b.type && a.to === b.to
    && (a.from ?? null) === (b.from ?? null) && (a.over ?? null) === (b.over ?? null);
  const lessonAllows = (move) => !learning || sameMove(move, lessonMove);

  function showTargets() {
    clearTargets();
    selRing.visible = true; selRing.position.copy(nodePos[selected]); selRing.position.y = 0.06;
    for (const m of targets) {
      const mk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 20), markMat);
      mk.position.copy(nodePos[m.to]); mk.position.y = 0.05; mk.userData.mark = true; scene.add(mk); marks.push(mk);
    }
  }
  function clearTargets() { selRing.visible = false; for (const m of marks) scene.remove(m); marks.length = 0; }

  // ---------------------------------------------------------------- commit + animate
  async function commit(move, rngUses) {
    if (busy || !lessonAllows(move)) return; busy = true; selected = null; clearTargets(); clearHint(); updateUndo();
    const lease = modeToken.begin();
    const prev = state; const side = prev.turn; state = engine.applyLive(prev, move);
    recordAction(side, move, rngUses);
    await animate(prev, move, state.event, lease);
    if (!modeToken.isCurrent(lease)) return;
    updateHud();
    if (puzzling) {
      puzzleMoveCount += 1;
      const solved = puzzleUI?.report(state);
      if (!solved) puzzleUI?.fail();
      busy = true;
      return;
    }
    // teaching reveals
    if (!learning && state.event && state.event.captured) {
      await reveal('capture', rand(world.teachings.tigerCapture), lease);
      if (!modeToken.isCurrent(lease)) return;
    } else if (!learning && trapMoment(prev, state)) {
      await reveal('trap', rand(world.teachings.goatBlock), lease);
      if (!modeToken.isCurrent(lease)) return;
    }
    learn?.notifyMove(move);
    if (state.winner) {
      if (!learning) {
        await onWin();
        if (!modeToken.isCurrent(lease)) return;
      }
      busy = false; updateUndo(); return;
    }
    busy = false;
    updateUndo();
    if (!learning) loop();
  }

  // detect the "goats close in" moment: tiger mobility just dropped to a low ebb
  let lastTigerMob = Infinity;
  function trapMoment(prev, next) {
    const mob = legalMoves(next, 'T').length;
    const drop = mob <= 2 && mob < lastTigerMob && next.turn === 'T';
    lastTigerMob = mob;
    return drop && next.event && next.event.side === 'G';
  }

  async function animate(prev, move, ev, lease) {
    if (move.type === 'place') {
      const m = spawn('G', move.to); m.scale.setScalar(0.01);
      audio.sfx('place');
      await tween(260, (p) => m.scale.setScalar(0.92 * easeIO(p)));
      if (lease && !modeToken.isCurrent(lease)) return;
      return;
    }
    const mesh = pieceMeshes.get(move.from); if (!mesh) return;
    pieceMeshes.delete(move.from);
    const from = nodePos[move.from], to = nodePos[move.to];
    const lift = move.type === 'jump' ? 1.1 : 0.4;
    audio.sfx(move.type === 'jump' ? 'jump' : 'step');
    // captured goat (jump): fade during the arc
    let victim = null; if (move.type === 'jump') { victim = pieceMeshes.get(move.over); pieceMeshes.delete(move.over); }
    faceToward(mesh, from, to);
    await tween(move.type === 'jump' ? 460 : 320, (p) => {
      const e = easeIO(p);
      mesh.position.set(from.x + (to.x - from.x) * e, Math.sin(e * Math.PI) * lift, from.z + (to.z - from.z) * e);
      if (victim && p > 0.4) { const q = Math.min(1, (p - 0.4) / 0.5); victim.scale.setScalar(0.92 * (1 - q)); victim.position.y = q * 0.6; }
    });
    if (lease && !modeToken.isCurrent(lease)) return;
    mesh.position.copy(to); mesh.position.y = 0;
    pieceMeshes.set(move.to, mesh);
    if (victim) {
      scene.remove(victim);
      const capturedAt = ev?.over ?? move.over;
      if (capturedAt !== undefined) grand.burst(nodePos[capturedAt]);
      settingsApi?.haptic('capture');
      audio.sfx('capture');
    }
  }

  function faceToward(mesh, from, to) {
    const ang = Math.atan2(to.x - from.x, to.z - from.z);
    mesh.rotation.y = ang;
  }

  // ---------------------------------------------------------------- AI / turn loop
  async function loop() {
    if (learning || replaying || puzzling || state.winner || busy) return;
    if (controls(state.turn)) { hintTurn(); return; }         // human — wait for tap
    // AI side
    const lease = modeToken.begin();
    busy = true; updateUndo(); $('#thinking').classList.add('show');
    await wait(220);
    if (!modeToken.isCurrent(lease)) return;
    if (state.winner) { busy = false; $('#thinking').classList.remove('show'); updateUndo(); return; }
    const aiState = state;
    const stream = aiRng(state.turn); const beforeDraws = stream.draws;
    const mv = await Promise.resolve().then(() => bestMove(aiState, level, stream));
    if (!modeToken.isCurrent(lease)) return;
    const rngUses = rngUse(stream, beforeDraws);
    if (state.winner) { busy = false; $('#thinking').classList.remove('show'); updateUndo(); return; }
    $('#thinking').classList.remove('show');
    if (!mv) {
      const side = state.turn;
      state = engine.applyLive(state, { type: 'pass' });
      recordAction(side, { type: 'pass' }, rngUses);
      updateHud();
      busy = false;
      return loop();
    }
    const prev = state; const side = prev.turn; state = engine.applyLive(prev, mv);
    recordAction(side, mv, rngUses);
    await animate(prev, mv, state.event, lease);
    if (!modeToken.isCurrent(lease)) return;
    updateHud();
    if (state.event && state.event.captured) {
      await reveal('capture', rand(world.teachings.tigerCapture), lease);
      if (!modeToken.isCurrent(lease)) return;
    } else if (trapMoment(prev, state)) {
      await reveal('trap', rand(world.teachings.goatBlock), lease);
      if (!modeToken.isCurrent(lease)) return;
    }
    if (state.winner) {
      await onWin();
      if (!modeToken.isCurrent(lease)) return;
      busy = false; return;
    }
    busy = false; loop();
  }

  // ---------------------------------------------------------------- reveal card + narration
  const card = $('#card');
  async function reveal(kind, teaching, lease) {
    if (!teaching) return;
    card.querySelector('.kind').textContent = kind === 'capture' ? tr('Capture') : kind === 'trap' ? tr('The wall closes') : tr('Teaching');
    card.querySelector('.kind').className = `kind ${kind}`;
    card.querySelector('.en').textContent = teaching.en || '';
    card.querySelector('.m').textContent = tr(teaching.text);
    card.classList.add('show');
    audio.narrate(teaching.text, world);
    await wait(2100);
    if (lease && !modeToken.isCurrent(lease)) return;
    card.classList.remove('show');
    await wait(240);
    if (lease && !modeToken.isCurrent(lease)) return;
  }

  async function onWin() {
    updateUndo();
    const goatsWin = state.winner === 'G';
    if (goatsWin) profile.bump('games.won');
    const t = rand(goatsWin ? world.teachings.goatWin : world.teachings.tigerWin);
    audio.sfx(goatsWin ? 'win' : 'lose');
    const ov = $('#win');
    ov.querySelector('#winTitle').textContent = tr('%s prevail')
      .replace('%s', goatsWin ? world.sides.goat.name : world.sides.tiger.name);
    ov.querySelector('#winText').textContent = tr(t.text);
    ov.classList.add('show');
    grand.victoryShower();
    settingsApi?.haptic('win');
    audio.narrate(t.text, world);
    awardAchievements('live', { log: save.log, finalState: state });
    lastResultShare = {
      outcome: goatsWin ? 'win' : 'loss',
      moves: save.log.actions.length,
      captures: state.goatsCaptured,
      state: publicShareState(state),
    };
  }

  // ---------------------------------------------------------------- hint engine
  let hintTimer = null;
  function clearHint() { coach.clear(); const h = $('#hint'); if (h) h.classList.remove('show'); if (hintTimer) { clearTimeout(hintTimer); hintTimer = null; } }
  function previewMove(mv) {
    const destination = nodePos[mv.to];
    coach.destination(destination);
    coach.ghosts([destination.clone().add(new THREE.Vector3(0, 0.32, 0))], { role: 'path', radius: 0.16, max: 1 });
    if (mv.from !== undefined && mv.type !== 'jump') coach.path([nodePos[mv.from], destination]);
    if (mv.type === 'jump') {
      coach.path([nodePos[mv.from], nodePos[mv.over], destination]);
      coach.danger(nodePos[mv.over]);
    }
    const threatened = new Set(legalMoves(state, 'T').filter((move) => move.type === 'jump').map((move) => move.over));
    for (const node of threatened) if (mv.type !== 'jump' || node !== mv.over) coach.danger(nodePos[node], { radius: 0.34 });
    if (state.turn === 'G') {
      const next = applyMove(state, mv);
      const beforeMoves = legalMoves(state, 'T');
      const afterMoves = legalMoves(next, 'T');
      next.cells.forEach((kind, node) => {
        if (kind !== 'T' || afterMoves.some((move) => move.from === node) || !beforeMoves.some((move) => move.from === node)) return;
        coach.danger(nodePos[node], { radius: 0.48 });
        coach.path([destination, nodePos[node]]);
      });
    }
  }
  function showHint() {
    if (learning || replaying || puzzling || busy || state.winner || !controls(state.turn)) return;
    const mv = bestMove(state, 3); if (!mv) return;
    clearHint();
    let txt;
    if (mv.type === 'place') txt = tr('Place a goat on the glowing point — it tightens your wall and starves the tigers of room.');
    else if (mv.type === 'jump') txt = tr('Jump this tiger over the goat into the glowing point — that captures a goat.');
    else txt = state.turn === 'T' ? tr('Move this tiger to the glowing point to stay free and threaten a jump.') : tr('Slide this goat to the glowing point to close the net around a tiger.');
    previewMove(mv);
    const h = $('#hint'); if (h) { h.textContent = '💡 ' + txt; h.classList.add('show'); }
    hintTimer = setTimeout(clearHint, 5200);
  }

  // ---------------------------------------------------------------- HUD
  function updateHud() {
    $('#cap').textContent = `${state.goatsCaptured}/${state.captureGoal}`;
    $('#place').textContent = state.phase === 'placement' ? String(state.goatsToPlace) : '—';
    $('#turnLabel').textContent = state.turn === 'T' ? world.sides.tiger.name : world.sides.goat.name;
    $('#turnDot').style.background = state.turn === 'T' ? T.tiger : T.goat;
    $('#phase').textContent = state.phase === 'placement' ? tr('Placing') : tr('Moving');
  }
  function hintTurn() {
    const you = controls(state.turn);
    $('#status').textContent = !you ? tr('Thinking…')
      : state.turn === 'G' && state.phase === 'placement' ? tr('Tap an empty point to place a goat')
      : tr('Tap a %s piece, then its destination')
        .replace('%s', state.turn === 'T' ? world.sides.tiger.name : world.sides.goat.name);
    updateUndo();
  }

  function applyStateVisual(saved) {
    busy = true; selected = null; clearTargets(); clearHint(); updateUndo();
    for (const mesh of pieceMeshes.values()) scene.remove(mesh);
    pieceMeshes.clear();
    state = { ...saved, board };
    state.cells.forEach((kind, node) => { if (kind === 'T' || kind === 'G') spawn(kind, node); });
    lastTigerMob = legalMoves(state, 'T').length;
    card.classList.remove('show');
    $('#win').classList.remove('show');
    $('#thinking').classList.remove('show');
    busy = false;
    updateHud();
    updateUndo();
  }

  function restoreState(saved) {
    applyStateVisual(saved);
    if (!learning) loop();
  }

  function loadReplay(log = save?.log) {
    if (!log) return false;
    modeToken.enter('replay');
    replayReturn = state;
    replaying = true;
    replayPlayer.load(log);
    replayPlayer.seek(0);
    updateUndo();
    return true;
  }

  function exitReplay() {
    const restore = replayReturn;
    modeToken.enter('live');
    replayPlayer.exit();
    replaying = false;
    replayReturn = null;
    if (restore) applyStateVisual(restore);
    if (state.winner) $('#win').classList.add('show');
    else loop();
    updateUndo();
  }

  function updateUndo() {
    const button = $('#undoBtn');
    const undoAllowed = scenario?.constraints?.allowUndo ?? true;
    if (button) button.disabled = !(undoAllowed && save && !learning && !replaying && !puzzling && !busy
      && !state.winner && controls(state.turn) && save.canUndo());
    const learnButton = $('#tbg-learn-btn');
    if (learnButton) learnButton.disabled = replaying || puzzling || (busy && !learning);
    const puzzleButton = $('#pz-open');
    if (puzzleButton) puzzleButton.disabled = busy || learning || replaying || puzzling;
    const replayButton = $('#rp-open');
    if (replayButton) replayButton.disabled = busy || learning || replaying || puzzling || !!scenario;
  }

  function doUndo() {
    if (learning || replaying || puzzling || busy || state.winner || !controls(state.turn) || !save?.canUndo()) return;
    audio.sfx('step');
    const restored = save.undo();
    if (restored) {
      const replayed = derive(save.log, engine);
      rng = replayed.rng;
      storeSeed();
      applyStateVisual(replayed.state);
      loop();
    }
    updateUndo();
  }

  updateHud();

  // ---------------------------------------------------------------- render loop
  (function frame() {
    selRing.rotation.z += 0.03;
    const t = performance.now() * 0.004;
    for (const mk of marks) mk.position.y = 0.06 + Math.sin(t + mk.position.x) * 0.03;
    coach.update();
    grand.update();
    composer.render();
    requestAnimationFrame(frame);
  })();

  // ---------------------------------------------------------------- controls wiring
  const restartMatch = () => {
    save?.clear();
    rng = createRngSuite({ seed: freshSeed() });
    storeSeed();
    location.reload();
  };
  $('#restart').addEventListener('click', restartMatch);
  addEventListener('pointerdown', () => audio.unlock(worldId), { once: true });
  $('#winAgain')?.addEventListener('click', restartMatch);
  $('#hintBtn')?.addEventListener('click', showHint);
  $('#undoBtn')?.addEventListener('click', doUndo);
  let demoPending = false;
  try { demoPending = !scenario && !localStorage.getItem('tbg.ah.demo.v1'); } catch { /* */ }
  demoPending = demoPending && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  initTutorial({ key: 'ah.tut.v1', title: 'How to play', accent: T.accent, autoOpen: !demoPending, steps: [
    { icon: '🐯', title: 'Aadu Huli', text: 'Three tigers hunt fifteen goats. You can play either side. The goats are weak alone but win by working together.' },
    { icon: '🐐', title: 'Goats place first', text: "On the goats' turn, tap an empty point to place a goat. All fifteen must be placed before any goat may move." },
    { icon: '🕸️', title: 'Goats build a wall', text: 'Once all are placed, tap a goat then an adjacent point to move it. Trap the tigers so none can move or jump — that wins.' },
    { icon: '🐅', title: 'Tigers hunt', text: 'Tap a tiger then a point to move. Jump straight over one goat into the empty point beyond to capture it. Six captures wins.' },
    { icon: '💡', title: 'Ask for a hint', text: 'Tap 💡 Hint any time and the game will glow a strong move for you — and explain why.' },
  ] });
  settingsApi = initSettings({
    id: 'ah',
    accent: T.accent,
    onChange: (settings) => {
      applySettings(settings, { bloomPass: bloom, grand, audio });
      coach.setPreferences(settings);
    },
    onLanguageRequest: (lang) => languageStoreUI?.requestLanguage(lang),
  });
  save = initSave({
    id: scenario ? `ah.scenario.${scenario.id}` : 'ah',
    adapter: engine,
    isMyTurn: (saved) => controls(saved.turn),
  });
  save.begin(freshLog());
  replayPlayer = initReplayPlayer({
    adapter: engine,
    onState: (next) => applyStateVisual(next),
    onComplete: () => updateUndo(),
  });
  function restoreReplayLive() {
    modeToken.enter('live');
    replaying = false;
    const restored = derive(save.log, engine);
    state = restored.state;
    rng = restored.rng;
    storeSeed();
    applyStateVisual(state);
    if (state.winner) $('#win').classList.add('show');
    else loop();
    updateUndo();
  }
  replayUI = initReplayUI({
    id: 'ah',
    adapter: engine,
    validation: {
      game: 'ah',
      engine: ENGINE,
      ruleset: engine.ruleset,
      validateAction: validateReplayAction,
      validateSide: validateReplaySide,
    },
    renderState: (next) => {
      if (!replaying) modeToken.enter('replay');
      replaying = true;
      applyStateVisual(next);
      updateUndo();
    },
    restoreLive: restoreReplayLive,
    describeTransition: describeAhTransition,
    narrate: (text) => audio.narrate(text, world),
    translate: tr,
    reducedMotion: settingsApi.get().reducedMotion
      || matchMedia('(prefers-reduced-motion: reduce)').matches,
    accent: T.accent,
  });
  $('#rp-open')?.addEventListener('click', () => {
    if (!scenario && save?.log?.actions?.length) replayUI.load(save.log);
  });

  function lessonState(moves = []) {
    let next = engine.newState();
    for (const wanted of moves) {
      const move = legalMoves(next).find((candidate) => sameMove(candidate, wanted));
      if (!move) throw new Error(`Invalid Aadu Huli lesson move: ${JSON.stringify(wanted)}`);
      next = applyMove(next, move);
    }
    return next;
  }
  const captureReady = lessonState([{ type: 'place', to: 1 }]);
  const captureDone = lessonState([
    { type: 'place', to: 1 },
    { type: 'jump', from: 0, to: 3, over: 1 },
  ]);
  const wallMoves = [
    { type: 'place', to: 4 }, { type: 'move', from: 20, to: 14 },
    { type: 'place', to: 10 }, { type: 'move', from: 14, to: 13 },
    { type: 'place', to: 11 }, { type: 'move', from: 13, to: 12 },
    { type: 'place', to: 6 }, { type: 'move', from: 12, to: 8 },
    { type: 'place', to: 9 }, { type: 'move', from: 0, to: 1 },
    { type: 'place', to: 12 }, { type: 'move', from: 1, to: 3 },
    { type: 'place', to: 5 }, { type: 'move', from: 3, to: 7 },
    { type: 'place', to: 17 }, { type: 'move', from: 7, to: 3 },
  ];
  const wallReady = lessonState(wallMoves);
  const wallDone = lessonState([...wallMoves, { type: 'place', to: 16 }]);
  const ghostNode = (node) => nodePos[node].clone().add(new THREE.Vector3(0, 0.32, 0));
  const lessonSteps = [
    {
      en: 'The flock enters',
      text: 'Goats enter one by one. Place them on intersections to take space away from the three tigers.',
      position: lessonState(),
      expectedMove: (move) => sameMove(move, { type: 'place', to: 4 }),
      highlight: ({ coach: c }) => {
        lessonMove = { type: 'place', to: 4 };
        c.destination(nodePos[4]);
        c.ghosts([ghostNode(4)], { role: 'path', radius: 0.16, max: 1 });
      },
    },
    {
      en: 'The tiger’s leap',
      text: 'A tiger captures by leaping over one goat into the empty point beyond it.',
      position: captureReady,
      expectedMove: (move) => sameMove(move, { type: 'jump', from: 0, to: 3, over: 1 }),
      highlight: ({ coach: c }) => {
        lessonMove = { type: 'jump', from: 0, to: 3, over: 1 };
        c.path([nodePos[0], nodePos[1], nodePos[3]]);
        c.danger(nodePos[1]);
        c.destination(nodePos[3]);
        c.ghosts([ghostNode(3)], { role: 'path', radius: 0.16, max: 1 });
      },
    },
    {
      en: 'Protect every landing',
      text: 'The jumped goat leaves the board. Tigers win after six such captures, so never leave an open landing point.',
      position: captureDone,
      highlight: ({ coach: c }) => {
        lessonMove = null;
        c.path([nodePos[0], nodePos[1], nodePos[3]]);
        c.danger(nodePos[1]);
        c.destination(nodePos[3]);
      },
    },
    {
      en: 'Close the final gap',
      text: 'Strength is contained by removing space. Place this goat on the tiger’s final open neighbour.',
      position: wallReady,
      expectedMove: (move) => sameMove(move, { type: 'place', to: 16 }),
      highlight: ({ coach: c }) => {
        lessonMove = { type: 'place', to: 16 };
        c.destination(nodePos[16]);
        c.ghosts([ghostNode(16)], { role: 'path', radius: 0.16, max: 1 });
        c.danger(nodePos[15], { radius: 0.48 });
        c.path([nodePos[16], nodePos[15]]);
      },
    },
    {
      en: 'The united wall',
      text: 'Now the tiger can neither step nor leap. Trap all three hunters, and the united flock wins.',
      position: wallDone,
      highlight: ({ coach: c }) => {
        lessonMove = null;
        c.destination(nodePos[16]);
        c.danger(nodePos[15], { radius: 0.48 });
        c.path([nodePos[15], nodePos[10], nodePos[6]]);
        c.path([nodePos[15], nodePos[16], nodePos[17]]);
      },
    },
  ];
  learn = initLearn({
    id: 'ah',
    title: 'The Leap and the Wall',
    accent: T.accent,
    steps: lessonSteps,
    hooks: {
      applyState: applyStateVisual,
      coach,
      clearCoach: () => coach.clear(),
      narrate: (text) => audio.narrate(text, world),
      setLearning: (active) => {
        modeToken.enter(active ? 'learn' : 'live');
        learning = active;
        lessonMove = null;
        selected = null;
        clearTargets();
        clearHint();
        $('#thinking').classList.remove('show');
        if (active) $('#status').textContent = tr('Guided lesson — follow the gold path');
        updateUndo();
      },
      freshGame: () => {
        save.clear();
        if (!scenario) rng = createRngSuite({ seed: freshSeed() });
        const log = freshLog();
        const replayed = derive(log, engine);
        rng = replayed.rng;
        storeSeed();
        save.begin(log);
        applyStateVisual(replayed.state);
        loop();
      },
    },
  });
  const ahIface = makeAhPuzzleIface({ ruleset });
  const profile = initProfile({ id: 'ah' });
  initProfileUI({ id: 'ah', accent: T.accent, profile });
  const OPTIONAL_LANGUAGES = ['hi', 'ta', 'te', 'ml', 'mr'];
  languagePacksReady = (async () => {
    try {
      // v1.8 α1 flip: core-config.json (emitted by tooling/build-core.mjs; dev ships all-languages/relative)
      // picks the packaging profile + optional remote pack origin. A staged `default-core` core is
      // authoritative and cannot be loosened via ?langprofile because its optional originals are absent.
      const coreConfig = await fetch('core-config.json').then((response) =>
        response.ok ? response.json() : null).catch(() => null);
      const configProfile = coreConfig?.profile === 'default-core' ? 'default-core' : 'all-languages';
      const packBaseUrl = coreConfig?.packBaseUrl || null;
      const [trustedIndex, schema] = await Promise.all([
        // Index + schema are local trust anchors. Only the pinned payloads use packBaseUrl.
        fetch('packs/ah/language-index.json').then((response) => response.ok ? response.json() : null),
        fetch('schemas/v1.8/language-pack.schema.json').then((response) => response.ok ? response.json() : null),
      ]);
      if (!trustedIndex || typeof caches === 'undefined') return null;
      const db = await openLanguagePackDb();
      const profileName = configProfile === 'default-core'
        ? 'default-core'
        : (params.get('langprofile') || 'all-languages');
      const bundled = profileName === 'all-languages' ? OPTIONAL_LANGUAGES : [];
      languagePacks = initLanguagePacks({
        game: 'ah',
        coreLanguages: ['kn', 'en'],
        trustedIndex,
        schema,
        fetchImpl: fetch,
        packBaseUrl,
        cacheStorage: caches,
        db,
        maxPackBytes: 8 * 1024 * 1024,
        compatibility: {
          languages: bundled,
          components: ['text'],
          loadText: async (language) => {
            const response = await fetch(`assets/ui/${language}.json`);
            return response.ok ? response.json() : {};
          },
        },
      });
      await languagePacks.repair();
      i18nSetCatalogSource((language, role, options) =>
        languagePacks.getCatalog(language, role, options));
      audio.setVoiceSource((language, text, scope) =>
        languagePacks.getVoiceFile(language, text, scope));
      if (OPTIONAL_LANGUAGES.includes(uiLang)) {
        try {
          const status = await languagePacks.status(uiLang, 'text');
          if (status.state === 'installed' || status.state === 'compatibility') {
            await languagePacks.activate(uiLang);
            await loadUII18n('ah');
            await loadWorldI18n(worldId);
            localizeUI();
          }
        } catch { /* leave the English fallback */ }
      }
      try {
        languageStoreUI = initLanguageStoreUI({
          packs: languagePacks,
          translate: tr,
          accent: T.accent,
          getSelectedLanguage: () => uiLang,
          dataSaver: navigator.connection?.saveData === true,
          onActivated: async (language, snapshot, metadata) => {
            languageStoreUI?.refresh();
            if (metadata?.preservePreference === true) {
              i18nSetLang(language);
              audio.setLang(language);
              await loadWorldI18n(worldId);
              await loadUII18n('ah');
              localizeUI();
            } else {
              settingsApi.setLanguage(language, { persist: true });
              location.reload();
            }
          },
        });
      } catch (error) {
        console.warn('language store UI unavailable:', error?.message || error);
      }
      return languagePacks;
    } catch (error) {
      console.warn('language packs unavailable:', error?.message || error);
      return null;
    }
  })();
  function publicShareState(source = state) {
    return {
      rows: source.board?.rows ?? source.rows ?? 6,
      cells: Array.isArray(source.cells) ? source.cells.slice() : [],
      phase: source.phase,
      turn: source.turn,
      goatsToPlace: source.goatsToPlace,
      goatsCaptured: source.goatsCaptured,
      captureGoal: source.captureGoal,
      winner: source.winner,
    };
  }
  const formatShareText = (key, params) => {
    let text = tr(key);
    for (const [name, value] of Object.entries(params)) text = text.replaceAll(`{${name}}`, String(value));
    return text;
  };
  async function shareGameCard({
    kind,
    titleKey,
    bodyKey,
    params: cardParams,
    shareState,
    url = null,
    button = null,
  }) {
    const original = button?.textContent;
    if (button) { button.disabled = true; button.textContent = tr('Sharing…'); }
    try {
      const rendered = await renderShareCard({
        kind,
        game: 'ah',
        world: worldId,
        locale: uiLang,
        titleKey,
        bodyKey,
        params: cardParams,
        state: shareState,
        drawBoard: (ctx, box) => drawShareBoard(ctx, box, { world }),
        translate: tr,
      });
      const result = await shareRenderedCard({
        file: rendered.file,
        title: formatShareText(titleKey, cardParams),
        text: formatShareText(bodyKey, cardParams),
        url,
        downloadName: rendered.file.name,
      });
      if (button) {
        button.textContent = tr(result.method === 'clipboard' ? 'Link copied'
          : result.method === 'download' ? 'Saved image'
            : result.method === 'cancel' ? 'Share' : 'Shared');
      }
      return result;
    } catch {
      if (button) button.textContent = tr('Share unavailable');
      return null;
    } finally {
      if (button) {
        button.disabled = false;
        setTimeout(() => { if (button.isConnected) button.textContent = original || tr('Share'); }, 1800);
      }
    }
  }
  const resultShareButton = document.createElement('button');
  resultShareButton.id = 'share-result';
  resultShareButton.type = 'button';
  resultShareButton.textContent = tr('Share');
  resultShareButton.style.cssText = 'font:inherit;font-size:1rem;color:#f2e8d0;background:rgba(255,255,255,.08);border:1px solid rgba(240,207,114,.45);border-radius:14px;padding:.8rem 1.35rem;cursor:pointer;min-height:48px;margin-right:.5rem';
  $('#winAgain')?.before(resultShareButton);
  resultShareButton.addEventListener('click', () => {
    if (!lastResultShare) return;
    const keys = `ah.share.result.${lastResultShare.outcome}`;
    shareGameCard({
      kind: 'result',
      titleKey: `${keys}.title`,
      bodyKey: `${keys}.body`,
      params: {
        outcome: lastResultShare.outcome,
        moves: lastResultShare.moves,
        captures: lastResultShare.captures,
      },
      shareState: lastResultShare.state,
      button: resultShareButton,
    });
  });
  function shareAchievement(achievement, button) {
    return shareGameCard({
      kind: 'achievement',
      titleKey: achievement.titleKey,
      bodyKey: achievement.descKey,
      params: { achievementId: achievement.id, tier: achievement.tier },
      shareState: publicShareState(),
      button,
    });
  }
  async function sharePuzzleResult(details, button) {
    const hash = await encodeChallenge({ game: 'ah', puzzleId: details.spec.id });
    const url = `${location.origin}${location.pathname}${location.search}${hash}`;
    return shareGameCard({
      kind: 'puzzle',
      titleKey: 'ah.share.puzzle.title',
      bodyKey: 'ah.share.puzzle.body',
      params: {
        puzzleId: details.spec.id,
        difficulty: details.spec.difficulty,
        moves: details.moves,
        par: details.par,
        daily: details.isDaily,
      },
      shareState: details.state,
      url,
      button,
    });
  }
  const achievementEvaluators = createAhAchievementEvaluators({ adapter: engine });
  let achievementRegistry = null;
  (async () => {
    try {
      const registry = await (await fetch('achievements/registry.json')).json();
      validateAchievementRegistry(registry);
      achievementRegistry = registry;
    } catch { achievementRegistry = null; }
  })();
  function showAchievementToast(list) {
    let host = document.getElementById('achToasts');
    if (!host) {
      host = document.createElement('div');
      host.id = 'achToasts';
      host.setAttribute('aria-live', 'polite');
      host.style.cssText = 'position:fixed;left:50%;bottom:calc(1rem + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:70;display:flex;flex-direction:column;gap:.5rem;pointer-events:none;width:min(92vw,420px)';
      document.body.appendChild(host);
    }
    for (const achievement of list) {
      const toast = document.createElement('div');
      toast.setAttribute('role', 'status');
      toast.style.cssText = `pointer-events:auto;display:flex;align-items:center;gap:.7rem;background:${T.accent || '#e8c24a'};color:#241200;border-radius:16px;padding:.7rem .9rem;box-shadow:0 10px 30px rgba(0,0,0,.35);cursor:pointer;transform:translateY(14px);opacity:0;transition:transform .3s ease,opacity .3s ease`;
      const icon = document.createElement('span'); icon.setAttribute('aria-hidden', 'true'); icon.style.cssText = 'font-size:1.6rem;line-height:1;flex:0 0 auto'; icon.textContent = ACH_ICON_GLYPH[achievement.icon] || '🏅';
      const col = document.createElement('span'); col.style.cssText = 'display:flex;flex-direction:column;min-width:0';
      const kicker = document.createElement('strong'); kicker.style.cssText = 'font-size:.78rem;letter-spacing:.04em;text-transform:uppercase;opacity:.75'; kicker.textContent = tr('Achievement unlocked');
      const title = document.createElement('span'); title.style.cssText = 'font-weight:700;font-size:1rem'; title.textContent = tr(achievement.titleKey);
      const desc = document.createElement('span'); desc.style.cssText = 'font-size:.86rem;opacity:.9'; desc.textContent = tr(achievement.descKey);
      const share = document.createElement('button');
      share.type = 'button';
      share.textContent = tr('Share');
      share.style.cssText = 'margin-left:auto;min-height:38px;padding:0 .7rem;border:1px solid rgba(36,18,0,.25);border-radius:9px;background:rgba(255,255,255,.3);color:inherit;font:600 .78rem "Segoe UI",sans-serif;cursor:pointer';
      share.addEventListener('click', (event) => { event.stopPropagation(); shareAchievement(achievement, share); });
      col.append(kicker, title, desc); toast.append(icon, col, share); host.appendChild(toast);
      requestAnimationFrame(() => { toast.style.transform = 'translateY(0)'; toast.style.opacity = '1'; });
      settingsApi?.haptic?.('win');
      const dismiss = () => { toast.style.opacity = '0'; toast.style.transform = 'translateY(14px)'; setTimeout(() => toast.remove(), 320); };
      toast.addEventListener('click', dismiss);
      setTimeout(dismiss, 5600);
    }
  }
  function awardAchievements(source, { log = null, finalState = null } = {}) {
    if (!achievementRegistry) return;
    try {
      const results = evaluateAchievements(achievementRegistry, {
        profile: profile.snapshot(), log, finalState,
        evaluators: achievementEvaluators, context: { source },
      });
      const unlocked = newUnlocks(results, profile.snapshot());
      if (!unlocked.length) return;
      recordUnlocks(profile, unlocked);
      showAchievementToast(unlocked);
    } catch { /* achievements are optional cosmetics — never break play */ }
  }
  let openingDone = false, hashLaunched = false;
  function maybeLaunchHash() {
    if (hashLaunched || !openingDone || !puzzleUI) return;
    hashLaunched = true;
    puzzleUI.launchFromHash();
  }
  function enterPuzzle(spec) {
    if (learning || replaying) return;
    modeToken.enter('puzzle');
    puzzling = true;
    puzzleMoveCount = 0;
    lastPuzzleShare = null;
    selected = null;
    clearTargets();
    clearHint();
    $('#thinking').classList.remove('show');
    applyStateVisual(JSON.parse(JSON.stringify(spec.position.state)));
    busy = false;
    updateUndo();
  }
  function exitPuzzle() {
    modeToken.enter('live');
    puzzling = false;
    selected = null;
    clearTargets();
    clearHint();
    try {
      const restored = derive(save.log, engine);
      state = restored.state;
      rng = restored.rng;
      storeSeed();
    } catch {
      const restored = derive(freshLog(), engine);
      state = restored.state;
      rng = restored.rng;
    }
    applyStateVisual(state);
    loop();
  }
  if (!scenario) {
    (async () => {
      try {
        const idx = await (await fetch('assets/puzzles/ah/index.json')).json();
        const specs = await Promise.all(idx.puzzles.map((p) => fetch(`assets/puzzles/ah/${p.id}.json`).then((response) => response.json())));
        puzzleUI = initPuzzleUI({
          id: 'ah',
          accent: T.accent,
          profile,
          iface: ahIface,
          index: { version: idx.version, puzzles: specs },
          hooks: {
            enter: enterPuzzle,
            exit: exitPuzzle,
            narrate: (text) => audio.narrate(text, world),
            solved: ({ spec, isDaily }) => {
              lastPuzzleShare = {
                spec,
                isDaily,
                moves: puzzleMoveCount,
                par: spec.par ?? spec.solution?.length ?? puzzleMoveCount,
                state: publicShareState(state),
              };
              awardAchievements(isDaily ? 'daily' : 'puzzle');
            },
          },
        });
        $('#pz-share')?.addEventListener('click', (event) => {
          if (!lastPuzzleShare) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          sharePuzzleResult(lastPuzzleShare, event.currentTarget);
        }, true);
        maybeLaunchHash();
        updateUndo();
      } catch { /* puzzles unavailable — button simply absent */ }
    })();
  }
  updateUndo();

  const spectateReducedMotion = settingsApi.get().reducedMotion
    || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const spectateSaveData = navigator.connection?.saveData === true;
  const spectateLevel = 2;
  const spectateDriver = createAhSpectateDriver({ level: spectateLevel });
  spectate = initSpectate({
    generate: (seed = freshSeed()) => {
      if (!openingDone || busy || learning || puzzling || replaying || state.winner) {
        throw new Error('spectate is unavailable while another mode is active');
      }
      const spectateRng = createRngSuite({ seed });
      const log = createLog({
        game: 'ah',
        engine: ENGINE,
        ruleset: engine.ruleset,
        world: worldId,
        rng: spectateRng,
      });
      log.setup = { options: {}, ai: { id: 'ah.minimax', version: 1, level: spectateLevel } };
      return buildSpectateLog({
        log,
        adapter: engine,
        driver: spectateDriver,
        maxActions: 512,
        repetition: 3,
      });
    },
    replayUI,
    restoreLive: restoreReplayLive,
    reducedMotion: spectateReducedMotion,
    saveData: spectateSaveData,
  });
  spectateUI = initSpectateUI({
    spectate,
    translate: tr,
    accent: T.accent,
    reducedMotion: spectateReducedMotion,
    saveData: spectateSaveData,
  });
  let attractTimer = null;
  function canStartAttract() {
    return openingDone && !document.hidden && !busy && !learning && !puzzling && !replaying
      && !state.winner && (save?.log?.actions?.length ?? 0) === 0
      && !location.hash.startsWith('#c=')
      && !document.querySelector('[role="dialog"].show,[aria-modal="true"].show,#win.show');
  }
  function resetAttractTimer() {
    if (attractTimer !== null) clearTimeout(attractTimer);
    attractTimer = null;
    if (spectateReducedMotion || spectateSaveData) return;
    attractTimer = setTimeout(async () => {
      attractTimer = null;
      if (!canStartAttract()) { resetAttractTimer(); return; }
      await spectateUI.start();
    }, 60000);
  }
  addEventListener('pointerdown', resetAttractTimer, { passive: true });
  addEventListener('keydown', resetAttractTimer, { passive: true });

  // ---------------------------------------------------------------- QA / debug hook
  window.__ah = {
    get state() { return state; },
    get busy() { return busy; },
    get learning() { return learning; },
    get replaying() { return replaying; },
    get puzzling() { return puzzling; },
    get log() { return save?.log; },
    award: (source, options) => awardAchievements(source, options || {}),
    achToast: (list) => showAchievementToast(list),
    achRegistry: () => achievementRegistry,
    packs: () => languagePacks,
    packsReady: () => languagePacksReady,
    shareResult: () => resultShareButton.click(),
    renderShareTest: async () => {
      const { blob } = await renderShareCard({
        kind: 'result',
        game: 'ah',
        world: worldId,
        locale: uiLang,
        titleKey: 'ah.share.result.win.title',
        bodyKey: 'ah.share.result.win.body',
        params: { outcome: 'win', moves: 42, captures: 3 },
        state: publicShareState(),
        drawBoard: (ctx, box) => drawShareBoard(ctx, box, { world }),
        translate: tr,
      });
      return blob?.size ?? 0;
    },
    spectate: {
      start: (seed) => spectateUI.start(seed),
      pause: () => spectate.pause(),
      skip: () => spectateUI.skip(),
      info: () => ({ active: spectate.active, playing: spectate.playing, result: spectate.current?.result ?? null }),
    },
    scenario,
    world,
    legalMoves: () => legalMoves(state),
    play: (mv) => commit(mv),
    puzzles: {
      open: () => puzzleUI?.openPicker(),
      current: () => puzzleUI?.current(),
      exit: () => puzzleUI?.exit(),
    },
    async autoplay(n = 40) {
      for (let i = 0; i < n && !state.winner; i++) {
        while (busy) await wait(30);
        const stream = aiRng(state.turn); const beforeDraws = stream.draws;
        const mv = bestMove(state, 2, stream); if (!mv) break;
        await commit(mv, rngUse(stream, beforeDraws)); await wait(20);
      }
      return { winner: state.winner, captured: state.goatsCaptured };
    },
    rendererInfo: () => renderer.info.render,
    rngInfo: () => ({ algorithm: rng.algorithm, seed: rng.seed, streams: rng.snapshot() }),
    logInfo: () => save?.log,
    replay: {
      load: (log) => loadReplay(log),
      play: (options) => replayPlayer.play(options),
      pause: () => replayPlayer.pause(),
      step: () => replayPlayer.step(),
      seek: (index) => replayPlayer.seek(index),
      restart: () => { replayPlayer.restart(); return replayPlayer.seek(0); },
      exit: exitReplay,
      info: () => ({
        index: replayPlayer.index,
        total: replayPlayer.total,
        playing: replayPlayer.playing,
      }),
    },
    settingsInfo: () => ({ ...settingsApi.get(), bloomEnabled: bloom.enabled, bloomStrength: bloom.strength, grand: grand.info(), coach: coach.info() }),
  };

  playOpening({
    world,
    canvas,
    getView: () => ({ az, pol, dist }),
    setView: (view) => { az = view.az; pol = view.pol; dist = view.dist; },
    place,
    reducedMotion: settingsApi.get().reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches,
  }).finally(async () => {
    document.body.classList.remove('cinematic-opening');
    busy = false;
    const replayRequested = scenario && params.get('replay') === '1';
    modeToken.enter(replayRequested ? 'replay' : 'live');
    let resumed = null;
    if (!replayRequested && save.hasSaved()) resumed = save.resume(rng.seed);
    if (resumed) {
      const replayed = derive(resumed.log, engine);
      rng = replayed.rng;
      storeSeed();
      applyStateVisual(replayed.state);
    } else {
      save.begin(freshLog());
    }
    if (replayRequested) {
      const log = freshLog();
      save.begin(log);
      loadReplay(log);
      replayPlayer.play({ stepMs: Math.max(100, +(params.get('stepMs') || 900)) });
    } else {
      if (!resumed && !scenario) {
        busy = true;
        await maybeAutoDemo({
          id: 'ah',
          adapter: engine,
          applyState: (next) => { applyStateVisual(next); busy = true; },
          freshState: () => {
            const replayed = derive(save.log, engine);
            rng = replayed.rng;
            storeSeed();
            applyStateVisual(replayed.state);
          },
          audio,
          accent: T.accent,
          reducedMotion: settingsApi.get().reducedMotion
            || matchMedia('(prefers-reduced-motion: reduce)').matches,
        });
        profile.bump('games.played');
        busy = false;
      }
      loop();
    }
    updateUndo();
    openingDone = true;
    maybeLaunchHash();
    resetAttractTimer();
  });
}

main().catch((e) => {
  console.error(e);
  const s = document.querySelector('#status');
  if (s) s.textContent = tr('Error: %s').replace('%s', e.message);
});
