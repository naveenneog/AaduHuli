// Aadu Huli — real 3D renderer (Three.js + Unreal bloom). Draws the triangular
// lattice, glowing tiger/goat pieces, handles taps (raycast), animates steps,
// jumps and captures, runs the asymmetric AI, and reveals the world's teaching
// (with narration) on capture / trap / win. Pure rules live in logic.js.
import * as THREE from '../vendor/three.module.js';
import { EffectComposer } from '../vendor/EffectComposer.js';
import { RenderPass } from '../vendor/RenderPass.js';
import { UnrealBloomPass } from '../vendor/UnrealBloomPass.js';
import { OutputPass } from '../vendor/OutputPass.js';
import { newGame, legalMoves, applyMove, bestMove, movesFrom } from './logic.js';
import { makeNode, makePiece } from './pieces3d.js';
import { applyEnvironment, addContactShadow, applyRealistic, loadTexture, addTableWorld } from './sky.js';
import { initTutorial } from './tutorial.js';
import { createGrandEffects, playOpening } from './grand.js';
import { initSettings, applySettings } from './settings.js';
import { initSave } from './save.js';
import { createCoachOverlay } from './coach3d.js';
import { initLearn } from './learn.js';
import { setLang as i18nSetLang, savedLang, loadWorldI18n, t as tr } from './i18n.js';
import * as audio from './audio.js';

const $ = (s) => document.querySelector(s);
const hexInt = (h) => parseInt(String(h || '#000').replace('#', ''), 16) || 0;
const hexBlend = (a, b, t) => { a = hexInt(a); b = hexInt(b); const ch = (s) => { const x = Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t); return x; }; return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const easeIO = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const tween = (dur, fn) => new Promise((res) => {
  const t0 = performance.now();
  const step = () => { const p = Math.min(1, (performance.now() - t0) / dur); fn(p); p < 1 ? requestAnimationFrame(step) : res(); };
  requestAnimationFrame(step);
});
const rand = (arr) => arr[Math.floor(Math.random() * arr.length)];

const SP = 1.35;   // node spacing in world units

async function main() {
  const params = new URLSearchParams(location.search);
  let cfg = {};
  try { cfg = JSON.parse(sessionStorage.getItem('ah.game') || '{}'); } catch { cfg = {}; }
  const worldId = (params.get('world') || cfg.world || 'parampare').replace(/[^a-z]/gi, '');
  const world = await (await fetch(`worlds/${worldId}.json`)).json();
  const uiLang = savedLang('ah'); i18nSetLang(uiLang); audio.setLang(uiLang); await loadWorldI18n(worldId);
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
  let state = newGame();
  let busy = true, selected = null, targets = [];
  let settingsApi = null, save = null, learn = null;
  let learning = false, lessonMove = null;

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
      ? new THREE.MeshStandardMaterial({ map: loadTexture(`assets/${worldId}/board.jpg`, [3, 3]), roughness: 0.55, metalness: 0.08, envMapIntensity: 1.15 })
      : new THREE.MeshStandardMaterial({ color: hexInt(T.board || '#1c2a12'), roughness: 0.7, metalness: 0.22, envMapIntensity: 0.5 }),
  );
  slab.rotation.x = -Math.PI / 2; slab.position.y = -0.02; slab.receiveShadow = true; scene.add(slab);
  addContactShadow(scene, boardRadius + 2.4, -0.015, 0.5);
  if (REALISTIC) addTableWorld(scene, { radius: (boardRadius + 1.6) * 2.3, tableY: -0.12, woodUrl: `assets/${worldId}/board.jpg`, floorHex: hexInt(T.bg) });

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
    if (busy || state.winner || (!learning && !controls(state.turn))) return;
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
  async function commit(move) {
    if (busy || !lessonAllows(move)) return; busy = true; selected = null; clearTargets(); clearHint(); updateUndo();
    const prev = state; if (!learning) save.record(); state = applyMove(prev, move);
    await animate(prev, move, state.event);
    updateHud();
    // teaching reveals
    if (!learning && state.event && state.event.captured) {
      await reveal('capture', rand(world.teachings.tigerCapture));
    } else if (!learning && trapMoment(prev, state)) {
      await reveal('trap', rand(world.teachings.goatBlock));
    }
    if (!learning) save.persist();
    learn?.notifyMove(move);
    if (state.winner) { if (!learning) await onWin(); busy = false; updateUndo(); return; }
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

  async function animate(prev, move, ev) {
    if (move.type === 'place') {
      const m = spawn('G', move.to); m.scale.setScalar(0.01);
      audio.sfx('place');
      await tween(260, (p) => m.scale.setScalar(0.92 * easeIO(p)));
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
    if (learning || state.winner || busy) return;
    if (controls(state.turn)) { hintTurn(); return; }         // human — wait for tap
    // AI side
    busy = true; updateUndo(); $('#thinking').classList.add('show');
    await wait(220);
    const mv = await Promise.resolve().then(() => bestMove(state, level));
    $('#thinking').classList.remove('show');
    if (!mv) { state = { ...state, turn: state.turn === 'G' ? 'T' : 'G' }; busy = false; return loop(); }
    const prev = state; save.record(); state = applyMove(prev, mv);
    await animate(prev, mv, state.event); updateHud();
    if (state.event && state.event.captured) await reveal('capture', rand(world.teachings.tigerCapture));
    else if (trapMoment(prev, state)) await reveal('trap', rand(world.teachings.goatBlock));
    save.persist();
    if (state.winner) { await onWin(); busy = false; return; }
    busy = false; loop();
  }

  // ---------------------------------------------------------------- reveal card + narration
  const card = $('#card');
  async function reveal(kind, teaching) {
    if (!teaching) return;
    card.querySelector('.kind').textContent = kind === 'capture' ? 'Capture' : kind === 'trap' ? 'The wall closes' : 'Teaching';
    card.querySelector('.kind').className = `kind ${kind}`;
    card.querySelector('.en').textContent = teaching.en || '';
    card.querySelector('.m').textContent = tr(teaching.text);
    card.classList.add('show');
    audio.narrate(teaching.text, world);
    await wait(2100);
    card.classList.remove('show');
    await wait(240);
  }

  async function onWin() {
    save?.clear();
    updateUndo();
    const goatsWin = state.winner === 'G';
    const t = rand(goatsWin ? world.teachings.goatWin : world.teachings.tigerWin);
    audio.sfx(goatsWin ? 'win' : 'lose');
    const ov = $('#win');
    ov.querySelector('#winTitle').textContent = goatsWin
      ? `${world.sides.goat.name} prevail` : `${world.sides.tiger.name} prevail`;
    ov.querySelector('#winText').textContent = tr(t.text);
    ov.classList.add('show');
    grand.victoryShower();
    settingsApi?.haptic('win');
    audio.narrate(t.text, world);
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
    if (learning || busy || state.winner || !controls(state.turn)) return;
    const mv = bestMove(state, 3); if (!mv) return;
    clearHint();
    let txt;
    if (mv.type === 'place') txt = 'Place a goat on the glowing point — it tightens your wall and starves the tigers of room.';
    else if (mv.type === 'jump') txt = 'Jump this tiger over the goat into the glowing point — that captures a goat.';
    else txt = state.turn === 'T' ? 'Move this tiger to the glowing point to stay free and threaten a jump.' : 'Slide this goat to the glowing point to close the net around a tiger.';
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
    $('#phase').textContent = state.phase === 'placement' ? 'Placing' : 'Moving';
  }
  function hintTurn() {
    const you = controls(state.turn);
    $('#status').textContent = !you ? 'Thinking…'
      : state.turn === 'G' && state.phase === 'placement' ? 'Tap an empty point to place a goat'
      : `Tap a ${state.turn === 'T' ? world.sides.tiger.name : world.sides.goat.name} piece, then its destination`;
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

  function updateUndo() {
    const button = $('#undoBtn');
    if (button) button.disabled = !(save && !learning && !busy && !state.winner && controls(state.turn) && save.canUndo());
    const learnButton = $('#tbg-learn-btn');
    if (learnButton) learnButton.disabled = busy && !learning;
  }

  function doUndo() {
    if (learning || busy || state.winner || !controls(state.turn) || !save?.canUndo()) return;
    audio.sfx('step');
    save.undo();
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
  $('#restart').addEventListener('click', () => { save?.clear(); location.reload(); });
  addEventListener('pointerdown', () => audio.unlock(worldId), { once: true });
  $('#winAgain')?.addEventListener('click', () => { save?.clear(); location.reload(); });
  $('#hintBtn')?.addEventListener('click', showHint);
  $('#undoBtn')?.addEventListener('click', doUndo);
  initTutorial({ key: 'ah.tut.v1', title: 'How to play', accent: T.accent, steps: [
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
  });
  save = initSave({
    id: 'ah',
    serialize: () => state,
    restore: restoreState,
    isMyTurn: (saved) => controls(saved.turn),
  });

  function lessonState(moves = []) {
    let next = newGame();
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
        learning = active;
        lessonMove = null;
        selected = null;
        clearTargets();
        clearHint();
        $('#thinking').classList.remove('show');
        if (active) $('#status').textContent = 'Guided lesson — follow the gold path';
        updateUndo();
      },
      freshGame: () => {
        save.clear();
        applyStateVisual(newGame());
        loop();
      },
    },
  });
  updateUndo();

  // ---------------------------------------------------------------- QA / debug hook
  window.__ah = {
    get state() { return state; },
    get busy() { return busy; },
    get learning() { return learning; },
    world,
    legalMoves: () => legalMoves(state),
    play: (mv) => commit(mv),
    async autoplay(n = 40) {
      for (let i = 0; i < n && !state.winner; i++) {
        while (busy) await wait(30);
        const mv = bestMove(state, 2); if (!mv) break;
        await commit(mv); await wait(20);
      }
      return { winner: state.winner, captured: state.goatsCaptured };
    },
    rendererInfo: () => renderer.info.render,
    settingsInfo: () => ({ ...settingsApi.get(), bloomEnabled: bloom.enabled, bloomStrength: bloom.strength, grand: grand.info(), coach: coach.info() }),
  };

  playOpening({
    world,
    canvas,
    getView: () => ({ az, pol, dist }),
    setView: (view) => { az = view.az; pol = view.pol; dist = view.dist; },
    place,
    reducedMotion: settingsApi.get().reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches,
  }).finally(() => {
    document.body.classList.remove('cinematic-opening');
    busy = false;
    if (!(save.hasSaved() && save.resume())) loop();
    updateUndo();
  });
}

main().catch((e) => { console.error(e); const s = document.querySelector('#status'); if (s) s.textContent = 'Error: ' + e.message; });
