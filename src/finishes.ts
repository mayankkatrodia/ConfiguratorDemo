import * as THREE from 'three/webgpu';
import { uv, vec2, vec3, float, uniform, dFdx, dFdy, max, select, mix, smoothstep, exp2,
  positionWorld, cameraPosition, normalWorldGeometry, tangentWorld, normalView, tangentView, bitangentView,
  positionViewDirection, mx_cell_noise_vec3, mx_cell_noise_float, materialColor } from 'three/tsl';
import { triplanar } from './paint';

type Node = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

// The speed shape's UVs are in metres (see shape.ts), so every pattern below has a real-world size.
const metres = uv();
const footprint = max(dFdx(metres).length(), dFdy(metres).length()).max(1e-6);

// Two-beam / Fabry-Pérot interference, averaged over three wavelengths per channel (nm).
const bands = [[610, 640, 670], [520, 545, 570], [440, 465, 490]];
function interference(cosI: Node, thickness: Node, n: number, finesse: number, floor: number): V3 {
  const cosT = cosI.pow2().oneMinus().div(n * n).oneMinus().sqrt();
  const path = cosT.mul(thickness).mul(2 * n);
  const channel = (waves: number[]) => waves
    .map(w => path.mul(Math.PI / w).sin().pow2().mul(finesse).add(1).reciprocal())
    .reduce((a, b) => a.add(b)).div(waves.length).mul(1 - floor).add(floor);
  return vec3(channel(bands[0]), channel(bands[1]), channel(bands[2]));
}

/**
 * Sparkle from discrete flakes, after Deliot & Belcour 2023 (binomial flake counts on a grid).
 * Each grid cell holds 4^level flakes; the number aligned with the key light's half vector is drawn
 * from the count distribution, so the mean equals the smooth flake lobe and glints fade with distance.
 */
function glints(key: { direction: V3; color: V3 }, o: { size: number; tilt: number; window: number; tint: (r: V3) => V3 }) {
  const n = normalWorldGeometry;
  const t = tangentWorld.sub(n.mul(n.dot(tangentWorld))).normalize();
  const b = n.cross(t);
  const v = cameraPosition.sub(positionWorld).normalize();
  const h = key.direction.add(v).normalize();
  const nh = n.dot(h).max(1e-3);
  const slope = vec2(h.dot(t), h.dot(b)).div(nh);
  const s2 = o.tilt * o.tilt;
  // Beckmann distribution of flake normals around the panel normal.
  const lobe = slope.dot(slope).negate().div(s2).exp().div(nh.pow2().pow2().mul(Math.PI * s2));
  const p = lobe.mul(nh).mul(o.window).min(1);
  // A glint persists while the half vector stays inside one slope cell.
  const slopeCell = slope.div(Math.sqrt(o.window)).floor();
  const lod = footprint.div(o.size).max(1).log2();
  const l0 = lod.floor();
  const level = (l: Node) => {
    const cell = metres.div(exp2(l).mul(o.size)).floor();
    const r = mx_cell_noise_vec3(vec3(cell.x, cell.y, l.add(slopeCell.x.mul(16)).add(slopeCell.y.mul(1024))));
    const mean = exp2(l.mul(2)).mul(p).max(1e-5);
    const gauss = r.x.max(1e-6).log().mul(-2).sqrt().mul(r.y.mul(2 * Math.PI).cos());
    const many = mean.add(mean.mul(p.oneMinus()).sqrt().mul(gauss)).max(0);
    const e = mean.negate().exp();
    const few = r.z.greaterThan(e).select(1, 0)
      .add(r.z.greaterThan(e.mul(mean.add(1))).select(1, 0))
      .add(r.z.greaterThan(e.mul(mean.add(1).add(mean.pow2().mul(0.5)))).select(1, 0));
    return select(mean.lessThan(4), few, many).div(mean);
  };
  const ratio = mix(level(l0), level(l0.add(1)), lod.sub(l0));
  const nl = n.dot(key.direction).max(0);
  const nv = n.dot(v).max(0.05);
  const flakeColour = o.tint(mx_cell_noise_vec3(vec3(metres.div(o.size).floor(), 7)));
  return key.color.mul(flakeColour).mul(lobe.mul(ratio).mul(nl).div(nv.mul(4))).min(40);
}

/**
 * Carbon fibre: 2x2 twill; each tow stretches the highlight across its fibres.
 * Needs UVs in metres and matching tangents. `tow` is the width of one bundle in metres.
 */
export function weave(carbon: THREE.MeshPhysicalNodeMaterial, tow: number) {
  const grid = metres.div(tow);
  const cell = grid.floor(), f = grid.fract();
  const phase = cell.x.add(cell.y).mod(4);
  const warp = phase.lessThan(2);
  const across = select(warp, f.y, f.x);
  const along = select(warp, phase.add(f.x), phase.sub(2).add(f.y)).mul(0.5);
  const visible = smoothstep(0.7, 0.25, footprint.div(tow));
  const bulge = across.mul(2).sub(1).mul(0.55);
  const dive = along.mul(2).sub(1);
  const plunge = dive.pow2().pow2().mul(dive.sign()).mul(0.5);
  const slopeU = select(warp, plunge, bulge).mul(visible);
  const slopeV = select(warp, bulge, plunge).mul(visible);
  const gap = smoothstep(0, 0.09, across).mul(smoothstep(1, 0.91, across));
  const towShade = mx_cell_noise_float(vec3(select(warp, cell.y, cell.x), select(warp, 0, 1), 5));
  carbon.colorNode = vec3(0.028).mul(towShade.mul(0.35).add(0.8)).mul(mix(1, gap.mul(0.7).add(0.3), visible));
  carbon.normalNode = normalView.sub(tangentView.mul(slopeU)).sub((bitangentView as unknown as V3).mul(slopeV)).normalize();
  carbon.roughnessNode = mix(float(0.42), float(0.26).add(gap.oneMinus().mul(0.3)), visible);
  carbon.anisotropyNode = select(warp, vec2(0, 1), vec2(1, 0)).mul(visible.mul(0.8));
  return carbon;
}

/** Lays flat carbon cloth over a part that has no usable UVs: each triangle takes the axis it faces most. */
export function layCloth(mesh: THREE.Mesh) {
  const g = mesh.geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  const { position, normal } = g.attributes, count = position.count;
  const metres = new Float32Array(count * 2), tangents = new Float32Array(count * 4);
  const toLocal = mesh.matrixWorld.clone().invert();
  const at = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3(), face = new THREE.Vector3();
  // Per facing axis (x, y, z): the world axes the cloth's two thread directions follow.
  const axes = [[2, 1], [0, 2], [0, 1]];
  for (let i = 0; i < count; i += 3) {
    face.set(0, 0, 0);
    for (let k = 0; k < 3; k++) face.add(n.fromBufferAttribute(normal, i + k).transformDirection(mesh.matrixWorld));
    const size = face.toArray().map(Math.abs), [u, v] = axes[size.indexOf(Math.max(...size))];
    for (let k = i; k < i + 3; k++) {
      at.fromBufferAttribute(position, k).applyMatrix4(mesh.matrixWorld);
      metres.set([at.getComponent(u), at.getComponent(v)], k * 2);
      n.fromBufferAttribute(normal, k).transformDirection(mesh.matrixWorld);
      t.set(0, 0, 0).setComponent(u, 1).addScaledVector(n, -n.getComponent(u)).normalize();
      const flip = Math.sign(n.clone().cross(t).getComponent(v)) || 1;
      t.transformDirection(toLocal);
      tangents.set([t.x, t.y, t.z, flip], k * 4);
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(metres, 2));
  g.setAttribute('tangent', new THREE.BufferAttribute(tangents, 4));
}

export const materialIds = ['metallic', 'pearl', 'chameleon', 'candy', 'crystal', 'carbon', 'brushed', 'chrome', 'solid'] as const;
export type FinishId = typeof materialIds[number];

export function createFinishes(sun: THREE.DirectionalLight) {
  const direction = new THREE.Vector3(), light = new THREE.Color();
  const key = {
    direction: uniform(direction).onRenderUpdate(() => direction.subVectors(sun.position, sun.target.position).normalize()),
    color: uniform(light).onRenderUpdate(() => light.copy(sun.color).multiplyScalar(sun.visible ? sun.intensity : 0)),
  } as unknown as { direction: V3; color: V3 };
  // One colour object shared by every finish, so the colour picker tints whichever is on the body.
  const tint = new THREE.Color('#a3120f');
  const coat = { weight: uniform(1), roughness: uniform(0.03), peel: uniform(0.012) };
  const peel = triplanar(0.94);
  const cosV = normalView.dot(positionViewDirection).clamp(0.02, 1);

  function finish(props: Partial<THREE.MeshPhysicalNodeMaterial>) {
    const m = new THREE.MeshPhysicalNodeMaterial();
    Object.assign(m, props);
    m.color = tint;
    m.name = 'paint';
    m.clearcoatNode = coat.weight;
    m.clearcoatRoughnessNode = coat.roughness;
    m.clearcoatNormalNode = normalView.add(peel.gradient.mul(coat.peel)).normalize();
    return m;
  }
  const silverFlake = (r: V3) => mix(vec3(1), materialColor.rgb.add(0.08), 0.55).mul(r.x.mul(0.5).add(0.75));

  // Metallic: aluminium flakes in a pigmented base.
  const metallic = finish({ metalness: 0.62, roughness: 0.33 });
  metallic.emissiveNode = glints(key, { size: 0.00035, tilt: 0.2, window: 0.02, tint: silverFlake }).mul(0.6);

  // Pearl tri-coat: pastel base, mica platelets whose titanium-dioxide layer tints the highlight.
  const pearl = finish({ metalness: 0.2, roughness: 0.28, iridescence: 1, iridescenceIOR: 1.8 });
  pearl.colorNode = mix(materialColor.rgb, vec3(1), 0.25).mul(0.86);
  pearl.iridescenceThicknessNode = float(290).add(mx_cell_noise_float(vec3(metres.mul(40).floor(), 3)).mul(80));
  pearl.emissiveNode = glints(key, { size: 0.0006, tilt: 0.3, window: 0.03,
    tint: r => interference(float(0.85), r.y.mul(120).add(380), 2.4, 1.6, 0.35) }).mul(0.35);

  // Chameleon (ChromaFlair-type): metal-dielectric flakes whose reflection peak moves with angle.
  const chameleon = finish({ metalness: 1, roughness: 0.27 });
  const flop = interference(cosV, float(395), 1.38, 6, 0.03);
  chameleon.colorNode = flop;
  chameleon.emissiveNode = glints(key, { size: 0.0005, tilt: 0.18, window: 0.02, tint: () => flop }).mul(0.7);

  // Candy: silver base under a transparent dye layer; longer paths at grazing angles deepen the colour.
  const candy = finish({ metalness: 1, roughness: 0.22 });
  const cosT = cosV.pow2().oneMinus().div(2.25).oneMinus().sqrt();
  candy.colorNode = materialColor.rgb.max(0.002).pow(vec3(cosT.reciprocal())).mul(0.96);
  candy.emissiveNode = glints(key, { size: 0.0003, tilt: 0.16, window: 0.015,
    tint: () => materialColor.rgb.max(0.002).pow(vec3(cosT.reciprocal().mul(0.5))) }).mul(0.45);

  // Crystal (Xirallic): sparse, large alumina flakes with an interference coating.
  const crystal = finish({ metalness: 0.3, roughness: 0.36 });
  crystal.emissiveNode = glints(key, { size: 0.0012, tilt: 0.34, window: 0.03,
    tint: r => mix(vec3(1), interference(float(0.9), r.y.mul(160).add(110), 2.4, 2, 0.2), 0.6) }).mul(2.2);

  const carbon = weave(finish({ metalness: 0.3, roughness: 0.3 }), 0.0032);

  // Brushed aluminium, brushed along the length.
  const brushed = finish({ metalness: 1, roughness: 0.2 });
  const streak = mx_cell_noise_float(vec3(metres.x.mul(25).floor(), metres.y.mul(900).floor(), 9));
  const fine = smoothstep(0.6, 0.15, footprint.mul(900));
  brushed.colorNode = vec3(0.86, 0.87, 0.875).mul(streak.sub(0.5).mul(0.14).mul(fine).add(1));
  brushed.roughnessNode = float(0.2).add(streak.sub(0.5).mul(0.16).mul(fine));
  brushed.anisotropyNode = vec2(0, 0.92);

  const chrome = finish({ metalness: 1, roughness: 0.035 });
  chrome.colorNode = vec3(0.55, 0.556, 0.554);

  const solid = finish({ metalness: 0, roughness: 0.32 });

  const materials: Record<FinishId, THREE.MeshPhysicalNodeMaterial> =
    { metallic, pearl, chameleon, candy, crystal, carbon, brushed, chrome, solid };

  const coats: Record<string, [number, number, number]> = {
    gloss: [1, 0.03, 0.012], ceramic: [1, 0.012, 0.004], matte: [1, 0.42, 0], bare: [0, 0.03, 0],
  };
  function setCoat(id: string) {
    const [weight, roughness, orangePeel] = coats[id] ?? coats.gloss;
    coat.weight.value = weight;
    coat.roughness.value = roughness;
    coat.peel.value = orangePeel;
  }
  return { materials, tint, setCoat };
}
export type Finishes = ReturnType<typeof createFinishes>;
