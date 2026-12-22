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

/** Grid in (s, t) ∈ [-1, 1]², packed towards the rim where the cap turns vertical. */
function grid(rows: number, cols: number, at: (s: number, t: number, out: THREE.Vector3) => void) {
  const pos = new Float32Array((rows + 1) * (cols + 1) * 3), uvs = new Float32Array((rows + 1) * (cols + 1) * 2);
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  const along = new Float32Array(cols + 1);
  for (let i = 0; i <= rows; i++) {
    let around = 0;
    for (let j = 0; j <= cols; j++) {
      const k = i * (cols + 1) + j;
      at(i / rows, j / cols, p);
      p.toArray(pos, k * 3);
      if (j) around += p.distanceTo(q.fromArray(pos, (k - 1) * 3));
      if (i) along[j] += p.distanceTo(q.fromArray(pos, (k - cols - 1) * 3));
      uvs[k * 2] = along[j];
      uvs[k * 2 + 1] = around;
    }
  }
  const index: number[] = [];
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const a = i * (cols + 1) + j, b = a + cols + 1;
    index.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Tangents follow the rows (the length), so brushing and the carbon warp run nose to tail.
  const normal = geometry.getAttribute('normal');
  const tangents = new Float32Array((rows + 1) * (cols + 1) * 4);
  const n = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
    const k = i * (cols + 1) + j;
    t.fromArray(pos, (Math.min(i + 1, rows) * (cols + 1) + j) * 3).sub(q.fromArray(pos, (Math.max(i - 1, 0) * (cols + 1) + j) * 3));
    n.fromBufferAttribute(normal, k);
    t.addScaledVector(n, -n.dot(t));
    if (t.lengthSq() < 1e-12) t.set(0, 0, 1);
    t.normalize().toArray(tangents, k * 4);
    tangents[k * 4 + 3] = 1;
  }
  geometry.setAttribute('tangent', new THREE.BufferAttribute(tangents, 4));
  return geometry;
}

const pack = (t: number) => Math.sin(Math.PI / 2 * (2 * t - 1));

/** Below the widest edge: a quarter ellipse from the vertical side (f = 0) in to the floor (f = 1). */
function fold(E: number, side: number, f: number, out = new THREE.Vector3()) {
  const X = across(E), e = 1e-3, lobe = lobes(E);
  // Outward direction in plan, from the gradient of the footprint's implicit equation.
  const nx = side * Math.pow(X, plan - 1) / (halfWidth * lobe);
  const nz = (Math.sign(E) * Math.pow(Math.abs(E), plan - 1) - Math.pow(X, plan) * (lobes(E + e) - lobes(E - e)) / (2 * e * lobe)) / halfLength;
  const inset = tuck * (1 - Math.cos(f * Math.PI / 2)) / Math.hypot(nx, nz);
  point(E, side * X, out);
  return out.set(out.x - nx * inset, wall * (1 - Math.sin(f * Math.PI / 2)), out.z - nz * inset);
}

/** One skin from the floor on the right, over the top, to the floor on the left: no seam at the widest edge. */
function body(material: THREE.Material) {
  const under = 24, over = 180, cols = over + 2 * under;
  const mesh = new THREE.Mesh(grid(260, cols, (s, t, out) => {
    const E = pack(s), c = Math.round(t * cols) - under;
    if (c < 0) fold(E, -1, -c / under, out);
    else if (c > over) fold(E, 1, (c - over) / under, out);
    else point(E, pack(c / over) * across(E), out);
  }), material);
  mesh.name = 'Shape body';
  return mesh;
}

function underside() {
  const outline = new THREE.Shape(), p = new THREE.Vector3();
  for (const side of [-1, 1]) for (let i = 0; i <= 160; i++) {
    fold(pack((side < 0 ? i : 160 - i) / 160), side, 1, p);
    side < 0 && !i ? outline.moveTo(p.x, p.z) : outline.lineTo(p.x, p.z);
  }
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
