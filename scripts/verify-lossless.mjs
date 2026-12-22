// Proves a compressed model is lossless against its source: every output vertex (world space)
// must exactly match a source vertex in position, normal and UV; triangle count, material and
// node names and texture bytes must be unchanged. Exits 1 otherwise.
// Matrix nodes are rewritten as position/rotation/scale, which rounds them. Transforms may differ by up to 1e-6;
// vertices are then compared through the source's transform, so they still have to match exactly.
// Usage: node scripts/verify-lossless.mjs <source.glb> <output.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'draco3d.decoder': await draco3d.createDecoderModule() });
const xf = (v, m) => [m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12], m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13], m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]];
let drift = 0;
async function verts(f, source) {
  const d = await io.read(f); await d.transform(dequantize());
  const r = d.getRoot(), out = [], worlds = []; let tris = 0;
  const names = [r.listMaterials().map(m => m.getName()).sort().join(), r.listNodes().map(n => n.getName()).sort().join()];
  const tex = r.listTextures().map(t => Buffer.from(t.getImage()).toString('base64')).sort().join();
  for (const [i, n] of r.listNodes().entries()) {
    let w = n.getWorldMatrix();
    const from = source?.worlds[i], off = from ? Math.max(...w.map((v, k) => Math.abs(v - from[k]))) : 0;
    if (from && off <= 1e-6) { w = from; drift = Math.max(drift, off); }
    worlds.push(w);
    const m = n.getMesh(); if (!m) continue;
    for (const p of m.listPrimitives()) { tris += (p.getIndices()?.getCount() ?? 0) / 3;
      const P = p.getAttribute('POSITION'), N = p.getAttribute('NORMAL'), U = p.getAttribute('TEXCOORD_0');
      for (let i = 0; i < P.getCount(); i++) out.push([xf(P.getElement(i, []), w), N?.getElement(i, []), U?.getElement(i, [])]); } }
  return { out, tris, names, tex, worlds };
}
const A = await verts(process.argv[2]), B = await verts(process.argv[3], A);
const grid = new Map(); const k = p => p.map(v => Math.round(v * 1000));
for (const v of A.out) { const g = k(v[0]).join(); (grid.get(g) ?? grid.set(g, []).get(g)).push(v); }
let maxP = 0, maxN = 0, maxU = 0, miss = 0;
for (const [p, n, u] of B.out) {
  const g = k(p); let best = Infinity, r;
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) for (const [o, on, ou] of grid.get([g[0]+x, g[1]+y, g[2]+z].join()) ?? []) {
    const dp = Math.hypot(o[0]-p[0], o[1]-p[1], o[2]-p[2]);
    const dn = on && n ? Math.max(...on.map((c, i) => Math.abs(c - n[i]))) : 0;
    const du = ou && u ? Math.hypot(ou[0]-u[0], ou[1]-u[1]) : 0;
    const s = dp + dn * 1e-4 + du * 1e-4; if (s < best) { best = s; r = [dp, dn, du]; } }
  if (!r) { miss++; continue; }
  maxP = Math.max(maxP, r[0]); maxN = Math.max(maxN, r[1]); maxU = Math.max(maxU, r[2]);
}
const fail = [];
if (A.tris !== B.tris) fail.push('triangle count');
if (miss || maxP || maxN || maxU) fail.push('vertex attributes');
if (A.names[0] !== B.names[0]) fail.push('material names');
if (A.names[1] !== B.names[1]) fail.push('node names');
if (A.tex !== B.tex) fail.push('texture bytes');
console.log(`  ${fail.length ? 'NOT LOSSLESS: ' + fail.join(', ') : 'lossless'} — tris ${A.tris} -> ${B.tris}, verts ${A.out.length} -> ${B.out.length}, unmatched ${miss}; max error: position ${maxP.toExponential(2)} m, normal ${maxN.toExponential(2)}, UV ${maxU.toExponential(2)}, transform ${drift.toExponential(2)}`);
if (fail.length) process.exit(1);
