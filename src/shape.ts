import * as THREE from 'three/webgpu';

// A paint "speed shape": the sculpted sample paint suppliers spray to show colour travel.
// A rounded superellipsoid cap with fender and haunch lobes and a cockpit bubble, whose edge folds in
// underneath. Built in code for clean normals, tangents along the length and UVs in metres.
export const shapeLength = 1.8;
const halfLength = shapeLength / 2, halfWidth = 0.42, crown = 0.27, wall = 0.09; // wall: height of the widest edge above the floor
const tuck = 0.12; // how far the skin folds in below that edge
const plan = 2.6; // footprint superellipse exponent: rounded rectangle
const bell = (x: number, c: number, s: number) => Math.exp(-(((x - c) / s) ** 2));

// Normalised plan coordinates: E along the length (-1 tail, +1 nose), X across (-1 right, +1 left).
const lobes = (E: number) => 1 + 0.13 * bell(E, 0.5, 0.22) + 0.19 * bell(E, -0.5, 0.25) - 0.08 * bell(E, 0, 0.17);
const across = (E: number) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(E), plan)), 1 / plan);

function point(E: number, X: number, out = new THREE.Vector3()) {
  const d = Math.min(1, Math.pow(Math.pow(Math.abs(E), plan) + Math.pow(Math.abs(X), plan), 1 / plan));
  const u = X / Math.max(across(E), 1e-6);
  const fenders = 0.3 * bell(Math.abs(u), 0.58, 0.2) * (0.85 * bell(E, 0.48, 0.2) + bell(E, -0.5, 0.24));
  const cockpit = 0.42 * bell(u, 0, 0.28) * bell(E, -0.12, 0.3);
  const bonnet = -0.06 * bell(u, 0, 0.3) * bell(E, 0.48, 0.24);
  const rise = 0.55 + 0.45 * bell(E, -0.15, 0.6);
  const cap = Math.pow(Math.max(0, 1 - Math.pow(d, 2.4)), 1 / 2.2);
  return out.set(X * halfWidth * lobes(E), wall + crown * rise * (1 + fenders + cockpit + bonnet) * cap, E * halfLength);
}

function frame(E: number, X: number) {
  const e = 1e-3, p = point(E, X);
  const dE = point(E + e, X).sub(point(E - e, X));
  const dX = point(E, X + e).sub(point(E, X - e));
  return { p, n: dE.cross(dX).normalize() };
}

/** Below the widest edge: a quarter ellipse from the vertical side at rim point (E, X), f = 0, in to the floor, f = 1. */
function fold(E: number, X: number, f: number, out = new THREE.Vector3()) {
  const e = 1e-3, lobe = lobes(E), slope = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), plan - 1);
  // Outward direction in plan, from the gradient of the footprint's implicit equation.
  const nx = slope(X) / (halfWidth * lobe);
  const nz = (slope(E) - Math.pow(Math.abs(X), plan) * (lobes(E + e) - lobes(E - e)) / (2 * e * lobe)) / halfLength;
  const inset = tuck * (1 - Math.cos(f * Math.PI / 2)) / Math.hypot(nx, nz);
  point(E, X, out);
  return out.set(out.x - nx * inset, wall * (1 - Math.sin(f * Math.PI / 2)), out.z - nz * inset);
}

// The skin is a disc: rings from the middle of the top, over the widest edge and in to the floor. Nothing
// converges at the nose or tail, and there is no seam.
const spokes = 480, over = 130, rings = 160;
function skin(ring: number, spoke: number, out = new THREE.Vector3()) {
  const a = spoke / spokes * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
  const rim = Math.pow(Math.pow(Math.abs(c), plan) + Math.pow(Math.abs(s), plan), -1 / plan), E = c * rim, X = s * rim;
  if (ring > over) return fold(E, X, (ring - over) / (rings - over), out);
  const d = Math.sin(ring / over * Math.PI / 2);
  return point(E * d, X * d, out);
}

/**
 * UVs in metres (u along the length), as if the skin were cloth pressed flat: a coarse net starts as rings at their
 * true distance from the middle, then relaxes until every patch is as near its real size and shape as possible.
 */
function flatten() {
  const step = 5, R = rings / step, S = spokes / step;
  const at = (r: number, s: number) => r ? 1 + (r - 1) * S + (s + S) % S : 0;
  const count = 1 + R * S, flat = new Float64Array(count * 2), solid = [skin(0, 0)];
  for (let r = 1; r <= R; r++) for (let s = 0; s < S; s++) solid.push(skin(r * step, s * step));
  for (let s = 0; s < S; s++) {
    const way = skin(over, s * step), length = Math.hypot(way.x, way.z);
    let distance = 0;
    for (let r = 1; r <= R; r++) {
      distance += solid[at(r, s)].distanceTo(solid[at(r - 1, s)]);
      flat.set([way.z / length * distance, way.x / length * distance], at(r, s) * 2);
    }
  }
  // As-rigid-as-possible (Liu et al. 2008): turn each real triangle to match its flat one, then move the corners to agree.
  type Edge = [a: number, b: number, x: number, y: number, weight: number];
  const patches: Edge[][] = [];
  const patch = (...corner: number[]) => {
    const [p, q, o] = corner.map(i => solid[i]), side = q.clone().sub(p), far = o.clone().sub(p);
    const w = side.length(), x = far.dot(side) / w, y = Math.sqrt(Math.max(far.lengthSq() - x * x, 1e-12));
    const rest = [[0, 0], [w, 0], [x, y]];
    patches.push([0, 1, 2].map(k => {
      const [a, b, c] = [rest[k], rest[(k + 1) % 3], rest[(k + 2) % 3]];
      const cot = ((a[0] - c[0]) * (b[0] - c[0]) + (a[1] - c[1]) * (b[1] - c[1])) / (w * y);
      return [corner[k] * 2, corner[(k + 1) % 3] * 2, b[0] - a[0], b[1] - a[1], Math.max(cot, 0.02)];
    }));
  };
  for (let r = 1; r <= R; r++) for (let s = 0; s < S; s++) {
    patch(at(r - 1, s), at(r, s), at(r, s + 1));
    if (r > 1) patch(at(r - 1, s), at(r, s + 1), at(r - 1, s + 1));
  }
  const sum = new Float64Array(count * 2), weight = new Float64Array(count * 2);
  for (let i = 0; i < 100; i++) {
    sum.fill(0); weight.fill(0);
    for (const edges of patches) {
      let c = 0, d = 0;
      for (const [a, b, x, y, w] of edges) {
        const u = flat[b] - flat[a], v = flat[b + 1] - flat[a + 1];
        c += w * (u * x + v * y); d += w * (v * x - u * y);
      }
      const size = Math.hypot(c, d) || 1; c /= size; d /= size;
      for (const [a, b, x, y, w] of edges) {
        const u = c * x - d * y, v = d * x + c * y;
        sum[a] += w * (flat[b] - u); sum[a + 1] += w * (flat[b + 1] - v); weight[a] += w;
        sum[b] += w * (flat[a] + u); sum[b + 1] += w * (flat[a + 1] + v); weight[b] += w;
      }
    }
    for (let k = 2; k < sum.length; k++) flat[k] += 0.9 * (sum[k] / weight[k - k % 2] - flat[k]);
  }
  // Smooth (Catmull-Rom) lookup between the net's knots; past the middle it continues on the opposite spoke.
  const knot = (r: number, s: number, k: number): number =>
    r < 0 ? knot(-r, s + S / 2, k) : r > R ? 2 * knot(R, s, k) - knot(2 * R - r, s, k) : flat[at(r, s % S) * 2 + k];
  const spline = (p: number[], t: number) => p[1] + 0.5 * t * (p[2] - p[0] + t * (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3] + t * (3 * (p[1] - p[2]) + p[3] - p[0])));
  return (ring: number, spoke: number) => [0, 1].map(k => {
    const r = Math.floor(ring / step), s = Math.floor(spoke / step);
    return spline([-1, 0, 1, 2].map(i => spline([-1, 0, 1, 2].map(j => knot(r + i, s + j, k)), spoke / step - s)), ring / step - r);
  });
}

function body(material: THREE.Material) {
  const flat = flatten(), pos: number[] = [], uvs: number[] = [], index: number[] = [];
  const at = (ring: number, spoke: number) => ring ? 1 + (ring - 1) * spokes + spoke % spokes : 0;
  for (let ring = 0; ring <= rings; ring++) for (let spoke = 0; spoke < (ring ? spokes : 1); spoke++) {
    pos.push(...skin(ring, spoke).toArray());
    uvs.push(...flat(ring, spoke));
    if (ring) index.push(at(ring - 1, spoke), at(ring, spoke), at(ring, spoke + 1));
    if (ring > 1) index.push(at(ring - 1, spoke), at(ring, spoke + 1), at(ring - 1, spoke + 1));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  geometry.computeTangents(); // along u, so brushing and the carbon warp run nose to tail
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Shape body';
  return mesh;
}

function underside() {
  const outline = new THREE.Shape(Array.from({ length: spokes / 2 }, (_, i) => { const p = skin(rings, i * 2); return new THREE.Vector2(p.x, p.z); }));
  const geometry = new THREE.ShapeGeometry(outline, 1).rotateX(Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: 'underside', color: 0x08090b, roughness: 0.8 }));
  mesh.position.y = 0.001;
  return mesh;
}

/** Points on the contour d = level of the footprint, by angle: 0 at the nose tip, ±π at the tail, + is the left side. */
const contour = (level: number, from: number, to: number, steps = 10) =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + (to - from) * i / steps, c = Math.cos(a), s = Math.sin(a);
    return [level * Math.sign(c) * Math.pow(Math.abs(c), 2 / plan), level * Math.sign(s) * Math.pow(Math.abs(s), 2 / plan)] as [number, number];
  });

/** A lamp lens laid on the body along plan points; fitLamps drives it by its circuit name. */
function lamp(circuit: string, points: [number, number][], radius: number) {
  const path = new THREE.CatmullRomCurve3(points.map(([E, X]) => {
    const { p, n } = frame(E, X);
    return p.addScaledVector(n, radius * 0.35);
  }));
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(path, points.length * 6, radius, 8), new THREE.MeshBasicMaterial());
  mesh.name = circuit;
  mesh.userData.lamp = circuit;
  return mesh;
}

export function buildShape(material: THREE.Material) {
  const group = new THREE.Group();
  group.add(body(material), underside());
  // Wrap-around running light across the nose and brake bar across the tail.
  group.add(lamp('running', contour(0.95, -0.62, 0.62, 24), 0.0045));
  group.add(lamp('tail', contour(0.94, Math.PI - 0.58, Math.PI + 0.58, 22), 0.006));
  for (const [side, turn] of [[1, 'left'], [-1, 'right']] as const) {
    const arc = (level: number, a: number, b: number, steps = 6) => contour(level, side * a, side * b, steps);
    group.add(
      lamp('main', arc(0.89, 0.16, 0.3), 0.007),
      lamp('dipped', arc(0.89, 0.34, 0.48), 0.007),
      lamp(turn, arc(0.95, 0.68, 0.86), 0.0045),
      lamp(turn, arc(0.975, 1.3, 1.42), 0.004),
      lamp(turn, arc(0.94, Math.PI - 0.66, Math.PI - 0.82), 0.006),
    );
  }
  return group;
}
