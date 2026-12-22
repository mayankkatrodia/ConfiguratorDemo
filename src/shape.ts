import * as THREE from 'three/webgpu';

// A paint "speed shape": the sculpted sample body paint suppliers use to show colour travel.
// Built as a parametric surface so it has clean normals, tangents along its length and UVs in metres.
export const shapeLength = 1.8;
const width = 0.31, height = 0.4, exponent = 2.8;
const bell = (x: number, c: number, s: number) => Math.exp(-(((x - c) / s) ** 2));

/** s: 0 tail → 1 nose. a: 0 right sill → π left sill, over the roof. */
function surface(s: number, a: number, out = new THREE.Vector3()) {
  const plan = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * s - 1), 2.4)), 0.45);
  const w = width * plan * (1 + 0.075 * bell(s, 0.23, 0.075) + 0.085 * bell(s, 0.75, 0.08));
  const h = height * (0.42 + 0.58 * bell(s, 0.44, 0.3)) * (0.55 + 0.45 * Math.sqrt(plan));
  const c = Math.cos(a);
  const y = Math.pow(Math.sin(a), 2 / exponent);
  // Shoulder crease and a tucked-in sill, so highlights break and flop like on a car body.
  const flare = (1 + 0.028 * bell(y, 0.6, 0.05)) * (1 - 0.07 * Math.pow(1 - y, 5));
  return out.set(-Math.sign(c) * Math.pow(Math.abs(c), 2 / exponent) * w * flare, h * y, (s - 0.5) * shapeLength);
}

function outward(s: number, a: number) {
  const e = 1e-3, p = surface(s, a);
  const ds = surface(Math.min(s + e, 1), a).sub(surface(Math.max(s - e, 0), a));
  const da = surface(s, a + e).sub(surface(s, a - e));
  return { p, n: ds.cross(da).normalize() };
}

function body(material: THREE.Material) {
  const S = 220, A = 140;
  const pos = new Float32Array((S + 1) * (A + 1) * 3), uvs = new Float32Array((S + 1) * (A + 1) * 2);
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  const along = new Float32Array(A + 1);
  for (let i = 0; i <= S; i++) {
    let around = 0;
    for (let j = 0; j <= A; j++) {
      const k = i * (A + 1) + j;
      surface(i / S, (j / A) * Math.PI, p).toArray(pos, k * 3);
      if (j) around += p.distanceTo(q.fromArray(pos, (k - 1) * 3));
      if (i) along[j] += p.distanceTo(q.fromArray(pos, (k - A - 1) * 3));
      uvs[k * 2] = along[j];
      uvs[k * 2 + 1] = around;
    }
  }
  const index: number[] = [];
  for (let i = 0; i < S; i++) for (let j = 0; j < A; j++) {
    const a = i * (A + 1) + j, b = a + A + 1;
    index.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Tangents follow the length, so brushing and the carbon warp run nose to tail.
  const normal = geometry.getAttribute('normal');
  const tangents = new Float32Array((S + 1) * (A + 1) * 4);
  const n = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i <= S; i++) for (let j = 0; j <= A; j++) {
    const k = i * (A + 1) + j;
    t.fromArray(pos, Math.min(i + 1, S) * (A + 1) * 3 + j * 3).sub(q.fromArray(pos, Math.max(i - 1, 0) * (A + 1) * 3 + j * 3));
    n.fromBufferAttribute(normal, k);
    t.addScaledVector(n, -n.dot(t));
    if (t.lengthSq() < 1e-12) t.set(0, 0, 1);
    t.normalize().toArray(tangents, k * 4);
    tangents[k * 4 + 3] = 1;
  }
  geometry.setAttribute('tangent', new THREE.BufferAttribute(tangents, 4));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Shape body';
  return mesh;
}

function underside() {
  const outline = new THREE.Shape();
  for (let i = 0; i <= 120; i++) { const p = surface(i / 120, 0); i ? outline.lineTo(p.x, p.z) : outline.moveTo(p.x, p.z); }
  for (let i = 120; i >= 0; i--) { const p = surface(i / 120, Math.PI); outline.lineTo(p.x, p.z); }
  const geometry = new THREE.ShapeGeometry(outline, 1).rotateX(Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: 'underside', color: 0x08090b, roughness: 0.8 }));
  mesh.position.y = 0.001;
  return mesh;
}

/** A lamp lens following the surface through (s, a) points; fitLamps drives it by its circuit name. */
function lamp(circuit: string, points: [number, number][], radius: number) {
  const path = new THREE.CatmullRomCurve3(points.map(([s, a]) => {
    const { p, n } = outward(s, a);
    return p.addScaledVector(n, radius * 0.35);
  }));
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(path, points.length * 6, radius, 8), new THREE.MeshBasicMaterial());
  mesh.name = circuit;
  mesh.userData.lamp = circuit;
  return mesh;
}
const run = (s0: number, s1: number, a: number, steps = 8) =>
  Array.from({ length: steps + 1 }, (_, i): [number, number] => [s0 + (s1 - s0) * i / steps, a]);
const mirror = (points: [number, number][]) => points.map(([s, a]): [number, number] => [s, Math.PI - a]);

export function buildShape(material: THREE.Material) {
  const group = new THREE.Group();
  group.add(body(material), underside());
  const tip = 0.998, tail = 0.002;
  // Wrap-around running light and brake bar; both halves meet at the nose and tail.
  const drl = run(0.9, tip, 0.15 * Math.PI);
  group.add(lamp('running', [...drl, ...mirror(drl).reverse()], 0.0045));
  const brake = run(0.11, tail, 0.3 * Math.PI);
  group.add(lamp('tail', [...brake, ...mirror(brake).reverse()], 0.006));
  for (const [side, turn] of [[1, 'left'], [-1, 'right']] as const) {
    const flip = (points: [number, number][]) => side === 1 ? mirror(points) : points;
    group.add(
      lamp('main', flip(run(0.958, 0.985, 0.1 * Math.PI, 4)), 0.007),
      lamp('dipped', flip(run(0.928, 0.952, 0.1 * Math.PI, 4)), 0.007),
      lamp(turn, flip(run(0.86, 0.893, 0.15 * Math.PI, 4)), 0.0045),
      lamp(turn, flip(run(0.655, 0.69, 0.2 * Math.PI, 4)), 0.004),
      lamp(turn, flip(run(0.118, 0.15, 0.3 * Math.PI, 4)), 0.006),
    );
  }
  return group;
}
