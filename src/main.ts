import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { vehicles, type Vehicle, type Group, type Choice } from './vehicles';
import { envs, createEnvironment } from './environments';
import './style.css';

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

// ---------- renderer / scene ----------
const canvas = $<HTMLCanvasElement>('#scene');
// WebGPU first; three.js falls back to WebGL2 automatically on browsers without it.
// ?webgl forces the fallback path, for testing.
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: new URLSearchParams(location.search).has('webgl') });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
// Khronos PBR Neutral: keeps paint on screen matching its swatch (ACES pushes saturated reds toward orange).
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const environment = createEnvironment(scene);
const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 100);
const controls = new OrbitControls(camera, canvas);
Object.assign(controls, { enableDamping: true, enablePan: false, minDistance: 1.2, maxDistance: 20, maxPolarAngle: Math.PI / 2 - 0.03 });

// Contact shadow under the vehicle (baked texture for the car, generated blob otherwise).
const shadowMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true, toneMapped: false });
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat);
shadow.rotation.x = -Math.PI / 2;
shadow.position.y = 0.002;
scene.add(shadow);
const carShadowTex = new THREE.TextureLoader().load('models/car_shadow.png');
const blobShadowTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(0,0,0,1)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = grd;
  g.globalAlpha = 0.75;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();

// ---------- loading ----------
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const gltfCache = new Map<string, Promise<THREE.Group>>();
function loadGLTF(url: string, onProgress?: (p: number) => void) {
  if (!gltfCache.has(url)) {
    gltfCache.set(url, new Promise((res, rej) =>
      loader.load(url, (g) => res(g.scene), (e) => e.total && onProgress?.(e.loaded / e.total), rej)));
  }
  return gltfCache.get(url)!;
}

type Loaded = { v: Vehicle; root: THREE.Group; mats: Map<string, THREE.MeshPhysicalMaterial>; box: THREE.Box3; acc: Map<string, THREE.Object3D> };
const loaded = new Map<string, Loaded>();

async function prepare(v: Vehicle, onProgress?: (p: number) => void): Promise<Loaded> {
  if (loaded.has(v.id)) return loaded.get(v.id)!;
  const src = await loadGLTF(v.file, onProgress);
  const root = new THREE.Group();
  root.add(src);

  // Normalise: longest horizontal side to real length along Z, centred, wheels on the floor.
  src.rotation.y = v.yaw;
  let box = new THREE.Box3().setFromObject(src);
  let size = box.getSize(new THREE.Vector3());
  src.scale.setScalar(v.length / Math.max(size.x, size.z));
  box = new THREE.Box3().setFromObject(src);
  const c = box.getCenter(new THREE.Vector3());
  src.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
  box = new THREE.Box3().setFromObject(src);

  // Upgrade every material to physical so paint can get clearcoat; split shared ones the config needs alone.
  const mats = new Map<string, THREE.MeshPhysicalMaterial>();
  src.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    const old = m.material as THREE.MeshStandardMaterial;
    const key = v.split[m.name] ?? old.name;
    if (!mats.has(key)) {
      const p = new THREE.MeshPhysicalMaterial();
      THREE.MeshStandardMaterial.prototype.copy.call(p, old);
      p.name = key;
      const t = v.tune[key];
      if (t) Object.assign(p, { ...t, color: t.color ? new THREE.Color(t.color) : p.color });
      mats.set(key, p);
    }
    m.material = mats.get(key)!;
  });
  const l = { v, root, mats, box, acc: new Map() };
  loaded.set(v.id, l);
  return l;
}

// ---------- applying choices ----------
const colorTweens = new Map<THREE.Color, { to: THREE.Color; t: number }>();
function tweenColor(c: THREE.Color, hex: string) {
  colorTweens.set(c, { to: new THREE.Color(hex), t: 0 });
}

const ray = new THREE.Raycaster();
async function placeAccessory(l: Loaded, id: string) {
  const a = l.v.accessories[id];
  if (l.acc.has(id)) return l.acc.get(id)!;
  const obj = (await loadGLTF(a.file)).clone();
  obj.rotation.y = a.rotY ?? 0;
  let b = new THREE.Box3().setFromObject(obj);
  const s = b.getSize(new THREE.Vector3());
  obj.scale.setScalar((a.size * l.v.length) / Math.max(s.x, s.z));
  b = new THREE.Box3().setFromObject(obj);
  const c = b.getCenter(new THREE.Vector3());
  const size = l.box.getSize(new THREE.Vector3());
  const x = a.at[0] * size.x, z = a.at[1] * size.z;
  // Drop it onto the vehicle surface below the anchor point.
  ray.set(new THREE.Vector3(x, l.box.max.y + 1, z), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObject(l.root.children[0], true)[0];
  obj.position.set(x - c.x, (hit?.point.y ?? l.box.max.y) - b.min.y + (a.lift ?? 0), z - c.z);
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) Object.assign(m, { castShadow: true, raycast: () => {} });
  });
  l.acc.set(id, obj);
  return obj;
}

function applyChoice(l: Loaded, g: Group, ch: Choice) {
  const t = g.target;
  if (t.kind === 'accessory') {
    for (const c of g.choices) l.acc.get(c.id)?.removeFromParent();
    if (ch.id !== 'none') placeAccessory(l, ch.id).then((o) => state[l.v.id][g.id] === ch.id && l.root.add(o));
    return;
  }
  const m = l.mats.get(t.material);
  if (!m) return console.warn('material not found', t.material);
  if (t.kind === 'color') tweenColor(m.color, ch.swatch!);
  if (t.kind === 'finish') {
    const f = { gloss: [0.2, 0.35, 1, 0.03], metallic: [0.9, 0.38, 1, 0.03], satin: [0.3, 0.6, 0, 0] }[ch.value as 'gloss'];
    [m.metalness, m.roughness, m.clearcoat, m.clearcoatRoughness] = f;
  }
  if (t.kind === 'glass') {
    m.transparent = true;
    m.opacity = +ch.value!;
    m.color.set(0x0c0d10);
    m.roughness = 0;
    m.metalness = 0.2;
  }
}

// ---------- state ----------
type State = Record<string, Record<string, string>>;
const state: State = { car: {}, bike: {} };
for (const v of Object.values(vehicles)) for (const g of v.groups) state[v.id][g.id] = g.choices[0].id;
let current: Vehicle = vehicles.car;
let env = envs[0];

// URL hash holds the full build, so a link reproduces it: #car&paint=blue&rims=black
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const id = p.has('bike') ? 'bike' : 'car';
  env = envs.find((e) => e.id === p.get('env')) ?? env;
  for (const g of vehicles[id].groups) {
    const val = p.get(g.id);
    if (val && g.choices.some((c) => c.id === val)) state[id][g.id] = val;
  }
  return vehicles[id];
}
function writeHash() {
  const p = new URLSearchParams({ env: env.id, ...state[current.id] });
  history.replaceState(null, '', `#${current.id}&${p}`);
}

const choiceOf = (v: Vehicle, g: Group) => g.choices.find((c) => c.id === state[v.id][g.id])!;
const total = (v: Vehicle) => v.groups.reduce((s, g) => s + choiceOf(v, g).price, v.basePrice);

// ---------- UI ----------
let section = 'Exterior';
function renderPanel() {
  const v = current;
  $('#name').textContent = v.name;
  $('#tagline').textContent = v.tagline;
  $('#specs').innerHTML = v.specs.map(([k, val]) => `<div><dt>${k}</dt><dd>${val}</dd></div>`).join('');
  const sections = [...new Set(v.groups.map((g) => g.section))];
  if (!sections.includes(section as Group['section'])) section = sections[0];
  $('#tabs').innerHTML = sections
    .map((s) => `<button role="tab" aria-selected="${s === section}" data-section="${s}">${s}</button>`)
    .join('');
  $('#groups').innerHTML = v.groups
    .filter((g) => g.section === section)
    .map((g) => {
      const sel = choiceOf(v, g);
      const swatches = g.choices.some((c) => c.swatch);
      return `<fieldset class="group"><legend>${g.label}<span>${sel.name}${sel.price ? ` · +${fmt.format(sel.price)}` : ''}</span></legend>
        <div class="${swatches ? 'swatches' : 'pills'}">${g.choices
          .map((c) => `<button data-group="${g.id}" data-choice="${c.id}" aria-pressed="${c.id === sel.id}" title="${c.name}${c.price ? ` +${fmt.format(c.price)}` : ''}" aria-label="${c.name}"
            ${c.swatch ? `style="--sw:${c.swatch}"` : ''}>${swatches ? '' : `${c.name}<small>${c.price ? `+${fmt.format(c.price)}` : 'Included'}</small>`}</button>`)
          .join('')}</div></fieldset>`;
    })
    .join('');
  $('#total').textContent = fmt.format(total(v));
  $('#monthly').textContent = `or ${fmt.format(Math.round((total(v) * 0.85 * 0.0122)))}/mo · 60 mo · 15% down`;
  $('#views').innerHTML = Object.keys(v.views).map((k) => `<button data-view="${k}">${k}</button>`).join('');
  document.querySelectorAll<HTMLButtonElement>('#switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vehicle === v.id)));
}

$('#tabs').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-section]');
  if (!b) return;
  section = b.dataset.section!;
  renderPanel();
  if (section === 'Interior' && current.views.Interior) goTo('Interior');
  else if (section === 'Wheels') goTo('Side');
});

$('#groups').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-choice]');
  if (!b) return;
  const g = current.groups.find((x) => x.id === b.dataset.group)!;
  state[current.id][g.id] = b.dataset.choice!;
  const l = loaded.get(current.id);
  if (l) applyChoice(l, g, choiceOf(current, g));
  writeHash();
  renderPanel();
});

$('#views').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-view]');
  if (b) goTo(b.dataset.view!);
});

$('#switch').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-vehicle]');
  if (b && b.dataset.vehicle !== current.id) show(vehicles[b.dataset.vehicle as 'car' | 'bike']);
});

function renderEnvs() {
  $('#envs').innerHTML = envs.map((e) => `<button data-env="${e.id}" aria-pressed="${e === env}">${e.name}</button>`).join('');
}
$('#envs').addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-env]');
  if (!b || b.dataset.env === env.id) return;
  env = envs.find((x) => x.id === b.dataset.env)!;
  renderEnvs();
  writeHash();
  b.classList.add('busy');
  await environment.set(env, renderer).catch(() => toast('Could not load that environment'));
  b.classList.remove('busy');
});

$('#spin').addEventListener('click', (e) => {
  controls.autoRotate = !controls.autoRotate;
  (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(controls.autoRotate));
});

$('#shot').addEventListener('click', () => {
  renderer.render(scene, camera); // render and read in the same task so the frame is still there
  const a = document.createElement('a');
  a.download = `${current.id}-build.png`;
  a.href = canvas.toDataURL('image/png');
  a.click();
});

async function share() {
  await navigator.clipboard?.writeText(location.href).catch(() => {});
  toast('Link to this build copied');
}
$('#share').addEventListener('click', share);

$('#summaryBtn').addEventListener('click', () => {
  const v = current;
  $('#summaryBody').innerHTML = `<h2>${v.name}</h2><table>
    <tr><td>Base price</td><td></td><td>${fmt.format(v.basePrice)}</td></tr>
    ${v.groups.map((g) => { const c = choiceOf(v, g); return `<tr><td>${g.label}</td><td>${c.swatch ? `<i style="--sw:${c.swatch}"></i>` : ''}${c.name}</td><td>${c.price ? fmt.format(c.price) : '—'}</td></tr>`; }).join('')}
    <tr class="sum"><td>Total</td><td></td><td>${fmt.format(total(v))}</td></tr></table>`;
  $<HTMLDialogElement>('#summary').showModal();
});
$('#summaryShare').addEventListener('click', share);

let toastTimer = 0;
function toast(msg: string) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('on'), 2200);
}

// ---------- camera moves ----------
let fly: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number } | null = null;
function goTo(view: string, instant = false) {
  const vw = current.views[view];
  if (!vw) return;
  const tTo = new THREE.Vector3(...vw.target);
  const inside = view === 'Interior';
  // Views are framed for landscape; back off on narrow/portrait viewports so the vehicle still fits.
  const k = inside ? 1 : Math.max(1, 1.25 / camera.aspect);
  const to = new THREE.Vector3(...vw.pos).sub(tTo).multiplyScalar(k).add(tTo);
  controls.minDistance = inside ? 0.01 : 1.2;
  if (instant) {
    camera.position.copy(to);
    controls.target.copy(tTo);
  } else fly = { from: camera.position.clone(), to, tFrom: controls.target.clone(), tTo, t: 0 };
  document.querySelectorAll<HTMLButtonElement>('#views button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
}

// ---------- vehicle switching ----------
let showToken = 0;
async function show(v: Vehicle) {
  const token = ++showToken;
  current = v;
  renderPanel();
  writeHash();
  const ld = $('#loader');
  ld.classList.add('on');
  const bar = $('#bar');
  const [l] = await Promise.all([
    prepare(v, (p) => (bar.style.transform = `scaleX(${p})`)),
    environment.set(env, renderer),
  ]).catch((e) => {
    ld.querySelector('p')!.textContent = 'Could not load the 3D model. Please reload.';
    throw e;
  });
  if (token !== showToken) return;
  for (const o of loaded.values()) o.root.removeFromParent();
  scene.add(l.root);
  for (const g of v.groups) applyChoice(l, g, choiceOf(v, g));
  for (const [c, tw] of colorTweens) c.copy(tw.to); // first appearance: no colour fade
  colorTweens.clear();

  const size = l.box.getSize(new THREE.Vector3());
  shadowMat.map = v.id === 'car' ? carShadowTex : blobShadowTex;
  shadowMat.needsUpdate = true;
  shadow.scale.set(size.x * (v.id === 'car' ? 1.9 : 2.2), size.z * (v.id === 'car' ? 1.15 : 1.3), 1);
  goTo('Front', true);
  // Build every shader before revealing, so the first interaction doesn't hitch.
  await renderer.compileAsync(scene, camera);
  if (token !== showToken) return;
  ld.classList.remove('on');
  bar.style.transform = 'scaleX(0)';
  // Warm the other vehicle in the background so switching is instant.
  requestIdleCallback?.(() => prepare(vehicles[v.id === 'car' ? 'bike' : 'car']).catch(() => {}));
}

// ---------- loop ----------
function resize() {
  const { clientWidth: w, clientHeight: h } = canvas.parentElement!;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas.parentElement!);
resize();

const timer = new THREE.Timer();
renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.05);
  if (fly) {
    fly.t = Math.min(1, fly.t + dt / 0.9);
    const e = 1 - Math.pow(1 - fly.t, 3);
    camera.position.lerpVectors(fly.from, fly.to, e);
    controls.target.lerpVectors(fly.tFrom, fly.tTo, e);
    if (fly.t === 1) fly = null;
  }
  for (const [c, tw] of colorTweens) {
    tw.t = Math.min(1, tw.t + dt / 0.45);
    c.lerp(tw.to, tw.t);
    if (tw.t === 1) colorTweens.delete(c);
  }
  controls.update(dt);
  renderer.render(scene, camera);
});

// Renderer backend for the badge (WebGPU or WebGL2 fallback).
await renderer.init();
$('#backend').textContent = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
show(readHash());
renderEnvs();
if (import.meta.env.DEV) Object.assign(window, { cfg: { scene, camera, controls, loaded, THREE, environment, renderer } });
window.addEventListener('hashchange', () => { const v = readHash(); if (v !== current) show(v); });
