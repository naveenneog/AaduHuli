// Procedural 3D world objects for Aadu Huli (Three.js): a crouching tiger and a
// horned goat, built from primitives so they glow under the bloom pass. Each
// builder takes a small material set { body, dark, eye } and returns a Group
// whose base sits at y = 0, facing +Z. Kept low-poly and emissive on purpose —
// the UnrealBloomPass turns the emissive channel into the "glow and glory".
import * as THREE from '../vendor/three.module.js';

const mesh = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = false; return m; };

// A glowing board node: a low ring + a soft disc that reads as an intersection.
export function makeNode(mat, ringMat) {
  const g = new THREE.Group();
  const disc = mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 24), mat, false);
  disc.receiveShadow = true;
  g.add(disc);
  const ring = mesh(new THREE.TorusGeometry(0.19, 0.022, 10, 28), ringMat || mat, false);
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.02;
  g.add(ring);
  return g;
}

// ------------------------------------------------------------------- tiger
export function makeTiger(mats) {
  const { body, dark, eye } = mats;
  const g = new THREE.Group();

  // crouched, elongated torso along +Z
  const torso = mesh(new THREE.SphereGeometry(0.28, 22, 16), body);
  torso.scale.set(0.82, 0.72, 1.35);
  torso.position.set(0, 0.34, 0);
  g.add(torso);

  // haunches
  const rump = mesh(new THREE.SphereGeometry(0.24, 18, 14), body);
  rump.scale.set(0.9, 0.9, 0.9); rump.position.set(0, 0.36, -0.26); g.add(rump);

  // neck + head forward and slightly low (stalking)
  const head = mesh(new THREE.SphereGeometry(0.2, 20, 16), body);
  head.scale.set(1, 0.9, 1); head.position.set(0, 0.42, 0.42); g.add(head);
  const muzzle = mesh(new THREE.SphereGeometry(0.11, 16, 12), body);
  muzzle.scale.set(1, 0.8, 1.1); muzzle.position.set(0, 0.36, 0.58); g.add(muzzle);
  const nose = mesh(new THREE.SphereGeometry(0.04, 10, 8), dark);
  nose.position.set(0, 0.37, 0.66); g.add(nose);

  // ears
  for (const s of [-1, 1]) {
    const ear = mesh(new THREE.ConeGeometry(0.07, 0.11, 12), body);
    ear.position.set(0.11 * s, 0.56, 0.36); ear.rotation.x = -0.2; g.add(ear);
  }
  // eyes (glow)
  for (const s of [-1, 1]) {
    const e = mesh(new THREE.SphereGeometry(0.028, 8, 8), eye, false);
    e.position.set(0.08 * s, 0.45, 0.56); g.add(e);
  }

  // four short legs
  const legGeo = new THREE.CylinderGeometry(0.055, 0.05, 0.3, 10);
  for (const [x, z] of [[-0.16, 0.28], [0.16, 0.28], [-0.17, -0.28], [0.17, -0.28]]) {
    const leg = mesh(legGeo, body); leg.position.set(x, 0.15, z); g.add(leg);
  }
  // tail — a small arc that curves up behind
  const tail = mesh(new THREE.TorusGeometry(0.2, 0.03, 8, 20, Math.PI * 1.1), body);
  tail.position.set(0, 0.5, -0.42); tail.rotation.set(Math.PI * 0.5, 0, -0.5); g.add(tail);

  // dark stripes across the back
  for (let i = 0; i < 5; i++) {
    const stripe = mesh(new THREE.BoxGeometry(0.5, 0.02, 0.05), dark, false);
    stripe.position.set(0, 0.58 - Math.abs(i - 2) * 0.02, 0.2 - i * 0.16);
    stripe.rotation.z = (i % 2 ? 0.12 : -0.12);
    g.add(stripe);
  }

  g.userData.faces = true;   // renderer may turn it toward prey
  g.scale.setScalar(0.92);
  return g;
}

// ------------------------------------------------------------------- goat
export function makeGoat(mats) {
  const { body, dark, eye } = mats;
  const g = new THREE.Group();

  // upright stocky body
  const torso = mesh(new THREE.SphereGeometry(0.22, 20, 16), body);
  torso.scale.set(0.82, 0.95, 1.1); torso.position.set(0, 0.4, 0); g.add(torso);

  // head high and forward
  const head = mesh(new THREE.SphereGeometry(0.15, 18, 14), body);
  head.scale.set(0.9, 1, 1.05); head.position.set(0, 0.62, 0.24); g.add(head);
  const muzzle = mesh(new THREE.SphereGeometry(0.08, 14, 12), body);
  muzzle.scale.set(0.9, 0.8, 1.15); muzzle.position.set(0, 0.57, 0.36); g.add(muzzle);

  // curved horns swept back
  for (const s of [-1, 1]) {
    const horn = mesh(new THREE.TorusGeometry(0.1, 0.022, 8, 18, Math.PI * 0.9), dark);
    horn.position.set(0.06 * s, 0.74, 0.2);
    horn.rotation.set(Math.PI * 0.5, 0, -0.6 * s + Math.PI);
    g.add(horn);
  }
  // ears
  for (const s of [-1, 1]) {
    const ear = mesh(new THREE.SphereGeometry(0.05, 10, 8), body);
    ear.scale.set(1.6, 0.5, 0.9); ear.position.set(0.14 * s, 0.66, 0.18); g.add(ear);
  }
  // eyes
  for (const s of [-1, 1]) {
    const e = mesh(new THREE.SphereGeometry(0.022, 8, 8), eye, false);
    e.position.set(0.06 * s, 0.63, 0.35); g.add(e);
  }
  // little beard
  const beard = mesh(new THREE.ConeGeometry(0.05, 0.12, 8), dark);
  beard.position.set(0, 0.48, 0.34); beard.rotation.x = Math.PI; g.add(beard);

  // four slender legs
  const legGeo = new THREE.CylinderGeometry(0.04, 0.035, 0.34, 8);
  for (const [x, z] of [[-0.12, 0.16], [0.12, 0.16], [-0.12, -0.16], [0.12, -0.16]]) {
    const leg = mesh(legGeo, body); leg.position.set(x, 0.17, z); g.add(leg);
  }
  // stubby tail
  const tail = mesh(new THREE.ConeGeometry(0.05, 0.12, 8), body);
  tail.position.set(0, 0.5, -0.28); tail.rotation.x = -0.7; g.add(tail);

  g.scale.setScalar(0.92);
  return g;
}

export function makePiece(kind, mats) {
  return kind === 'T' ? makeTiger(mats) : makeGoat(mats);
}
