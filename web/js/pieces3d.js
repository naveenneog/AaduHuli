// Procedural 3D world objects for Aadu Huli (Three.js): a crouching tiger and a
// horned goat, built from primitives and styled by the supplied materials. Each
// builder takes a small material set { body, dark, eye } and returns a Group
// whose base sits at y = 0, facing +Z. Realistic worlds use matte painted PBR;
// stylised material sets can still add emissive colour without changing geometry.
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

  const sphere = (radius, scale, position, mat = body) => {
    const part = mesh(new THREE.SphereGeometry(radius, 20, 14), mat);
    part.scale.set(...scale);
    part.position.set(...position);
    g.add(part);
    return part;
  };
  const limb = (from, to, radius) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const part = mesh(new THREE.CylinderGeometry(radius * 0.9, radius, a.distanceTo(b), 10), body);
    part.position.copy(a).add(b).multiplyScalar(0.5);
    part.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(part);
  };

  // A low stalking body: broad raised haunches taper into a lower chest.
  sphere(1, [0.30, 0.23, 0.48], [0, 0.35, -0.04]);
  sphere(1, [0.32, 0.27, 0.30], [0, 0.40, -0.31]);
  sphere(1, [0.27, 0.20, 0.30], [0, 0.30, 0.30]);
  sphere(1, [0.19, 0.17, 0.20], [0, 0.34, 0.48]);

  // Rounded skull, broad two-lobed muzzle and blunt nose.
  sphere(1, [0.19, 0.16, 0.19], [0, 0.39, 0.59]);
  sphere(1, [0.078, 0.055, 0.09], [-0.048, 0.32, 0.75]);
  sphere(1, [0.078, 0.055, 0.09], [0.048, 0.32, 0.75]);
  sphere(1, [0.043, 0.027, 0.036], [0, 0.325, 0.825], dark);

  // Small rounded ears with dark inset faces.
  for (const s of [-1, 1]) {
    sphere(1, [0.067, 0.052, 0.038], [0.13 * s, 0.51, 0.53]);
    sphere(1, [0.037, 0.029, 0.014], [0.132 * s, 0.515, 0.562], dark);
    sphere(1, [0.044, 0.023, 0.014], [0.073 * s, 0.42, 0.752], dark);
    sphere(1, [0.014, 0.011, 0.008], [0.073 * s, 0.422, 0.765], eye);
  }

  // Curved forehead markings follow the skull instead of hovering above it.
  for (const s of [-1, 0, 1]) {
    const curve = new THREE.CatmullRomCurve3(s === 0
      ? [new THREE.Vector3(0, 0.545, 0.57), new THREE.Vector3(0, 0.50, 0.64), new THREE.Vector3(0, 0.455, 0.69)]
      : [new THREE.Vector3(0.105 * s, 0.51, 0.57), new THREE.Vector3(0.085 * s, 0.475, 0.64), new THREE.Vector3(0.068 * s, 0.445, 0.69)]);
    g.add(mesh(new THREE.TubeGeometry(curve, 10, 0.011, 6, false), dark, false));
  }

  // Four planted, bent legs. Flattened paws sit exactly on the y=0 ground plane.
  for (const s of [-1, 1]) {
    limb([0.20 * s, 0.31, 0.32], [0.22 * s, 0.13, 0.47], 0.065);
    limb([0.22 * s, 0.13, 0.47], [0.22 * s, 0.065, 0.57], 0.055);
    sphere(1, [0.085, 0.045, 0.12], [0.22 * s, 0.045, 0.59]);

    sphere(1, [0.18, 0.20, 0.20], [0.22 * s, 0.34, -0.30]);
    limb([0.23 * s, 0.31, -0.31], [0.27 * s, 0.14, -0.45], 0.075);
    limb([0.27 * s, 0.14, -0.45], [0.24 * s, 0.06, -0.31], 0.055);
    sphere(1, [0.09, 0.045, 0.13], [0.24 * s, 0.045, -0.25]);
  }

  // Long tube tail sweeps behind the rump and curls upward at its tip.
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.42, -0.48),
    new THREE.Vector3(-0.10, 0.39, -0.62),
    new THREE.Vector3(-0.28, 0.34, -0.78),
    new THREE.Vector3(-0.42, 0.40, -0.72),
    new THREE.Vector3(-0.37, 0.51, -0.58),
  ]);
  g.add(mesh(new THREE.TubeGeometry(tailCurve, 28, 0.036, 8, false), body));
  for (const t of [0.38, 0.62, 0.82]) {
    const point = tailCurve.getPoint(t), tangent = tailCurve.getTangent(t);
    const band = mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.045, 10), dark, false);
    band.position.copy(point);
    band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
    g.add(band);
  }

  // Thin raised bands hug the torso's curved surface, wrapping across back and flanks.
  const bands = [
    [-0.36, 0.40, 0.330, 0.80],
    [-0.23, 0.39, 0.335, 0.78],
    [-0.09, 0.36, 0.315, 0.75],
    [0.06, 0.34, 0.305, 0.72],
    [0.20, 0.32, 0.275, 0.70],
  ];
  const arc = Math.PI * 1.08;
  for (const [z, y, radius, yScale] of bands) {
    const stripe = mesh(new THREE.TorusGeometry(radius, 0.023, 7, 28, arc), dark, false);
    stripe.position.set(0, y, z);
    stripe.rotation.z = -(arc - Math.PI) / 2;
    stripe.scale.y = yScale;
    g.add(stripe);
  }

  g.userData.faces = true;   // renderer may turn it toward prey
  g.scale.setScalar(0.88);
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
