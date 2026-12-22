import { findSpots, placeSpots, type Spot } from './spots';
import { fitLamps, readLighting, beams, type Lighting } from './lamps';
import { buildShape } from './shape';
import { createFinishes, type Finishes, type FinishId } from './finishes';
import { createSpill } from './spill';
import { lightsPanel, scenePanel, sceneDefaults, type Effects, type Quality } from './light-panel';
import { alignRearWheel, configureGlass, optics, sharpDecal } from './model';
// Panigale's two-colour logo decals: tank wordmark and front badge.
const decals = ['body_red_paint.004', 'body_red_paint.002'];
import { createPipeline, geometryLayer } from './occlusion';
import { automotivePaint, createPaintSamples, setFinish, wheelSurface } from './paint';
import { startEngine, stopEngine, setThrottle, updateEngine, setRoom, engineRunning } from './audio';
import { groundShadow } from './ground';
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { vehicles, type Vehicle, type Group, type Choice } from './vehicles';
import { envs, createEnvironment, prefetchEnvironments } from './environments';
import './style.css';

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

// ---------- renderer / scene ----------
const canvas = $<HTMLCanvasElement>('#scene');
// WebGPU first; three.js falls back to WebGL2 automatically on browsers without it.
// ?webgl forces the fallback path, for testing.
const forceWebGL = new URLSearchParams(location.search).has('webgl');
// HDR screens get an extended-range canvas; highlights (chrome, lamps, sun glints) go past SDR white.
const hdr = !forceWebGL && matchMedia('(dynamic-range: high)').matches;
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL, outputType: hdr ? THREE.HalfFloatType : undefined });
const coarse = matchMedia('(pointer: coarse)').matches;
const light = coarse || navigator.hardwareConcurrency <= 4;
// Fidelity first: Ultra supersamples 1x screens to 1.5x on top of 4x MSAA. Weak or touch devices start on High.
const qualities: Quality[] = ['Ultra','High','Performance'];
let quality = qualities.find(q => q === localStorage.getItem('quality')) ?? (light ? 'High' : 'Ultra');
const pixelRatio = () => quality === 'Ultra' ? Math.min(Math.max(devicePixelRatio, 1.5), 2) : Math.min(devicePixelRatio, quality === 'High' ? 1.5 : 1);
renderer.setPixelRatio(pixelRatio());
let dirty = true, settle = 0;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
// Khronos PBR Neutral: keeps paint on screen matching its swatch (ACES pushes saturated reds toward orange).
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const environment = createEnvironment(scene, light);
const spill = createSpill(scene);
const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 100);
const controls = new OrbitControls(camera, canvas);
Object.assign(controls, { enableDamping: true, enablePan: false, minDistance: 1.2, maxDistance: 20, maxPolarAngle: Math.PI / 2 - 0.03 });

// ---------- loading ----------
// Meshopt decode runs on a worker pool (WASM SIMD); textures decode via createImageBitmap, also off-thread.
MeshoptDecoder.useWorkers(Math.max(1, Math.min(4, navigator.hardwareConcurrency - 1)));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const gltfCache = new Map<string, Promise<THREE.Group>>();
function loadGLTF(url: string, onProgress?: (p: number) => void) {
  if (!gltfCache.has(url)) {
    gltfCache.set(url, new Promise((res, rej) =>
      loader.load(url, (g) => res(g.scene), (e) => e.total && onProgress?.(e.loaded / e.total), rej)));
  }
  return gltfCache.get(url)!;
}

type FinishMaterial = THREE.MeshPhysicalMaterial | THREE.MeshPhysicalNodeMaterial;
type Loaded = { lamps:ReturnType<typeof fitLamps>; v: Vehicle; root: THREE.Group; surface: ReturnType<typeof automotivePaint>; mats: Map<string, FinishMaterial>; box: THREE.Box3; finishes?: Finishes; swing: (door: number, open: number) => void; spots: Spot[] };
const loaded = new Map<string, Loaded>();

// The M4's author left the cover on top of the dash in the bodywork mesh; give those triangles the dash material.
function dashCover(body: THREE.Mesh, dash: THREE.Material) {
  const inDash = new THREE.Box3(new THREE.Vector3(-0.4, 0.9, 0.5), new THREE.Vector3(0.4, 1.05, 0.95));
  const g = body.geometry, index = g.index!, p = new THREE.Vector3();
  const paint: number[] = [], cover: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const inside = tri.every(k => inDash.containsPoint(p.fromBufferAttribute(g.attributes.position, k).applyMatrix4(body.matrixWorld)));
    (inside ? cover : paint).push(...tri);
  }
  g.setIndex([...paint, ...cover]);
  g.addGroup(0, paint.length, 0);
  g.addGroup(paint.length, cover.length, 1);
  body.material = [body.material as THREE.Material, dash];
}

async function prepare(v: Vehicle, onProgress?: (p: number) => void): Promise<Loaded> {
  if (loaded.has(v.id)) return loaded.get(v.id)!;
  // The paint sample is generated, not downloaded; its finishes are complete node materials.
  const finishes = v.id === 'sample' ? createFinishes(environment.sun) : undefined;
  const src = finishes ? buildShape(finishes.materials.metallic) : await loadGLTF(v.file, onProgress);
  if (loaded.has(v.id)) return loaded.get(v.id)!;
  const root = new THREE.Group();
  root.add(src);

  // Normalise: longest horizontal side to real length along Z, centred, wheels on the floor.
  src.rotation.y = v.yaw;
  let box = new THREE.Box3().setFromObject(src, true);
  let size = box.getSize(new THREE.Vector3());
  src.scale.setScalar(v.length / Math.max(size.x, size.z));
  box = new THREE.Box3().setFromObject(src, true);
  const c = box.getCenter(new THREE.Vector3());
  src.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
  src.updateMatrixWorld(true);
  if (v.id === 'bike') alignRearWheel(src);

  box = new THREE.Box3().setFromObject(src, true);

  // Upgrade every material to physical so paint can get clearcoat; split shared ones the config needs alone.
  const surface = automotivePaint();
  const mats = new Map<string, FinishMaterial>();
  src.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.lamp) return;
    m.castShadow = true;
    m.receiveShadow = true;
    const old = m.material as THREE.MeshStandardMaterial;
    const key = v.split[m.name] ?? v.split[old.name] ?? (['body_red_paint','body_red_paint.005','body_red_paint.001'].includes(old.name) ? 'paint' : old.name);
    if (!mats.has(key)) {
      const rubber = key==='rubber_tyre' || key==='Meshesm8rim0011Mtl';
      const p = finishes ? old as FinishMaterial : key === 'paint' ? surface.paint : decals.includes(key) ? sharpDecal(old) :
        (rubber || key==='rims') ? wheelSurface(rubber) : new THREE.MeshPhysicalMaterial();
      if (!finishes && key !== 'paint' && !decals.includes(key)) THREE.MeshStandardMaterial.prototype.copy.call(p, old);
      p.name = key;
      const t = v.tune[key];
      if (t) Object.assign(p, { ...t, color: t.color ? new THREE.Color(t.color) : p.color, sheenColor: t.sheenColor ? new THREE.Color(t.sheenColor) : p.sheenColor });
      mats.set(key, p);
    }
    m.material = mats.get(key)!;
    if (v.id!=='sample' && ['screen','Mesheswindows1Mtl','Glass'].includes(key)) {
      configureGlass(m, m.material as THREE.MeshPhysicalMaterial, v.id);
    } else if (!m.material.transparent) m.layers.enable(geometryLayer);
  });
  // Full anisotropic filtering: decals and trim on curved panels are mostly seen at grazing angles.
  const anisotropy = renderer.getMaxAnisotropy();
  for (const mat of mats.values()) for (const t of Object.values(mat)) if ((t as THREE.Texture | null)?.isTexture) (t as THREE.Texture).anisotropy = anisotropy;
  if (v.id === "car") {
    // A dark radiator behind the open intake prevents the bright floor showing through.
    const radiator = new THREE.Mesh(new THREE.BoxGeometry(1.46,0.52,0.1),
      new THREE.MeshStandardMaterial({color:0x090b0f,roughness:0.95}));
    radiator.position.set(0,0.42,1.99);
    root.add(radiator);
    dashCover(root.getObjectByName('Object_6') as THREE.Mesh, mats.get('Meshespillars1Mtl')!);
  }
  root.add(groundShadow(renderer, root, v.length));
  // Doors turn around the vertical through their own origin, which sits on the hinge.
  const doors = Object.entries(v.doors ?? {}).map(([name, angle]) => {
    const node = root.getObjectByName(name)!;
    const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(node.getWorldQuaternion(new THREE.Quaternion()).invert());
    return { node, angle, axis, shut: node.quaternion.clone() };
  });
  const swing = (door: number, open: number) => {
    const d = doors[door];
    d?.node.quaternion.setFromAxisAngle(d.axis, d.angle * open).premultiply(d.shut);
  };
  const lamps = fitLamps(root,v.id);
  const l = { v, root, surface, mats, box, lamps, finishes, swing, spots: findSpots(root, doors.map(d => d.node)) };
  loaded.set(v.id, l);
  return l;
}

// ---------- applying choices ----------
const colorTweens = new Map<THREE.Color, { to: THREE.Color; t: number }>();
function tweenColor(c: THREE.Color, hex: string) {
  colorTweens.set(c, { to: new THREE.Color(hex), t: 0 });
}

function applyChoice(l: Loaded, g: Group, ch: Choice) {
  dirty = true;
  const t = g.target;
  if (t.kind === 'material') {
    const finish = l.finishes!.materials[ch.id as FinishId];
    l.root.traverse(o => { if (o.name === 'Shape body') (o as THREE.Mesh).material = finish; });
    return;
  }
  if (t.kind === 'coat') return l.finishes!.setCoat(ch.id);
  if (t.kind === 'accessory') {
    const decals = l.mats.get('Mesheslivery1Mtl');
    const panel = l.root.getObjectByName('Object_28') as THREE.Mesh;
    panel.material = ch.id === 'race' ? decals! : l.mats.get('paint')!;
    return;
  }
  const m = l.mats.get(t.material);
  if (!m) return console.warn('material not found', t.material);
  if (t.kind === 'color') tweenColor(m.color, ch.swatch!);
  if (t.kind === 'finish') {
    setFinish(l.surface,ch.id);
  }
  if (t.kind === 'glass') {
    // Optical density varies with tint, while the IOR stays constant.
    const visible = 1 - Number(ch.value);
    m.attenuationColor.setRGB(visible * 0.9,visible,visible * 0.98);
  }
}

// ---------- state ----------
type State = Record<string, Record<string, string>>;
const state: State = {};
const defaults = (v: Vehicle): Record<string, string> =>
  Object.fromEntries(v.groups.map(g => [g.id, v.id === 'sample' && g.id === 'paint' ? 'black' : g.choices[0].id]));
for (const v of Object.values(vehicles)) state[v.id] = defaults(v);
const past: Record<Vehicle['id'], Record<string, string>[]> = { concept: [], car: [], bike: [], sample: [] };
let current: Vehicle = vehicles.concept;
let env = envs[0];
let activeEnvironment = env;
const lighting:Record<Vehicle['id'],Lighting> = {
  sample:readLighting(new URLSearchParams(),true), concept:readLighting(new URLSearchParams(),true),
  car:readLighting(new URLSearchParams(),false), bike:readLighting(new URLSearchParams(),true)
};
const scenes = new Map<string,Effects>(envs.map(e=>[e.id,sceneDefaults(e.id,light)]));
let fx = scenes.get(env.id)!;
function applyScene() {
  environment.setPolish(fx.polish);
  environment.setKey(env,fx.key);
  changeAO();
}
let blinkStart = 0;
let illuminated = true;
let doorsOpen = [false, false]; // left, right
const doorSwing = [0, 0];

// URL hash holds the full build, so a link reproduces it: #car&paint=blue&rims=black
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const id = (['sample','bike','car'] as const).find(k => p.has(k)) ?? 'concept';
  const view = p.get('view');
  activeView = view && Object.hasOwn(vehicles[id].views,view) ? view : 'Front';
  lighting[id] = readLighting(p,id!=='car');
  const doors = p.get('doors') ?? '';
  doorsOpen = [doors[0]==='1', doors==='1' || doors[1]==='1']; // a plain 1 in older links means both
  env = envs.find(e=>e.id===p.get('env')) ?? envs[0];
  const base = sceneDefaults(env.id,light);
  const flag=(name:string, fallback:boolean)=>p.has(name)?p.get(name)==='1':fallback;
  const value=(name:string, fallback:number, min:number, max:number)=>{
    const n=Number(p.get(name));
    return p.has(name)&&Number.isFinite(n)?THREE.MathUtils.clamp(n,min,max):fallback;
  };
  fx = {
    bloom:flag('glow',base.bloom), portrait:flag('dof',false), polish:!env.bg&&flag('polish',base.polish),
    volume:flag('volume',true), mist:flag('mist',base.mist),
    height:value('height',base.height,0.2,4), fog:value('fog',base.fog,0,100),
    ev:value('ev',base.ev,-1.5,1.5), key:value('key',100,0,180)
  };
  scenes.set(env.id,fx);
  applyScene();
  for (const g of vehicles[id].groups) {
    const val = p.get(g.id);
    if (val && g.choices.some((c) => c.id === val)) state[id][g.id] = val;
  }
  return vehicles[id];
}
function writeHash() {
  const p = new URLSearchParams({ env: env.id, ...state[current.id] });
  const lamps = lighting[current.id];
  if (activeView && activeView!=='Front') p.set('view',activeView);
  if (lamps.beam!=='low') p.set('beam',lamps.beam);
  if (lamps.signal!=='off') p.set('signal',lamps.signal);
  if (lamps.brake) p.set('brake','1');
  if (lamps.reverse) p.set('reverse','1');
  if (current.doors && doorsOpen.includes(true)) p.set('doors',doorsOpen.map(Number).join(''));
  p.set('glow',fx.bloom?'1':'0');
  if (fx.portrait) p.set('dof','1');
  if (!env.bg) p.set('polish',fx.polish?'1':'0');
  p.set('fog',String(fx.fog));
  p.set('mist',fx.mist?'1':'0');
  if (!fx.volume) p.set('volume','0');
  p.set('height',String(fx.height));
  p.set('ev',String(fx.ev));
  if (fx.key!==100) p.set('key',String(fx.key));
  history.replaceState(null, '', `#${current.id}&${p}`);
  localStorage.setItem('build', location.hash);
}

const choiceOf = (v: Vehicle, g: Group) => g.choices.find((c) => c.id === state[v.id][g.id])!;
const total = (v: Vehicle) => v.groups.reduce((s, g) => s + choiceOf(v, g).price, v.basePrice);

// ---------- UI ----------
const menuIcons: Record<string, string> = {
  Material: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  Wheels: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM12 3v6.5M12 14.5V21M3 12h6.5M14.5 12H21',
  Body: 'M5 17H3v-4l3-1 3-4h6l4 4 2 1v4h-2M9 17h6M7 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM17 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  Seats: 'M8 3h2.5L12 13h6a2 2 0 0 1 2 2v2H9.5a2 2 0 0 1-2-1.7L6 5a2 2 0 0 1 2-2zM10 17v4M18 17v4',
  Lights: 'M11 5C6 5 3 8 3 12s3 7 8 7c1.6 0 2.5-3 2.5-7S12.6 5 11 5zM16.5 8H21M16.5 12H21M16.5 16H21',
  Scene: 'M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM2 20l6-6 4 4 5-7 5 9z'
};
const beamNames = { off: 'Off', drl: 'Daytime', low: 'Low beam', high: 'High beam' };
const sectionsOf = (v: Vehicle) => [...new Set<string>(v.groups.map(g => g.section))];
let sheetOpen = false;
let activeView = 'Front';
function bFocus(selector:string) { $(selector)?.focus({preventScroll:true}); }
let section = 'Paint';
let advanced = false; // fog, exposure, render quality: useful to few, so never shown until asked for
const inStudio = () => section === 'Scene' || section === 'Lights';
let samples: ReturnType<typeof createPaintSamples> | undefined;
function updateChips() {
  const paint = current.groups.find(g=>g.id==='paint')!;
  const finish = current.groups.find(g=>g.id==='finish');
  samples?.(paint.choices.map(c=>c.swatch!),finish?.choices.map(c=>c.id) ?? [],
    choiceOf(current,paint).swatch!,finish ? choiceOf(current,finish).id : 'gloss')
    .catch(error => console.warn('Paint preview unavailable',error));
}

function renderPanel() {
  const v = current;
  document.body.classList.toggle('sample', v.id==='sample');
  const colorCount = v.groups.find(g=>g.id==='paint')!.choices.length;
  $('#name').textContent = v.name;
  $('#tagline').textContent = v.tagline;
  if (!inStudio() && !sectionsOf(v).includes(section)) section = sectionsOf(v)[0];
  $('#panelTitle').textContent = section;
  $('#groups').innerHTML = v.groups
    .filter((g) => g.section === section)
    .map((g) => {
      const sel = choiceOf(v, g);
      const swatches = g.choices.some((c) => c.swatch);
      const priced = g.choices.some((c) => c.price);
      return `<fieldset class="group group-${g.id}"><legend>${g.label}<span>${sel.name}${sel.price ? ` · +${fmt.format(sel.price)}` : ''}</span></legend>
        <div class="${swatches ? 'swatches' : 'pills'}">${g.choices
          .map((c,i) => `<button data-group="${g.id}" data-choice="${c.id}" aria-pressed="${c.id === sel.id}" title="${c.name}${c.price ? ` +${fmt.format(c.price)}` : ''}" aria-label="${c.name}"
            ${c.swatch ? `style="--sw:${c.swatch}"` : ''}>${g.id==='paint' || g.id==='finish' ? `<canvas width="128" height="128" aria-hidden="true" data-chip="${i+(g.id==='finish'?colorCount:0)}"></canvas>` : ''}${swatches ? '' : `${c.name}${priced ? `<small>${c.price ? `+${fmt.format(c.price)}` : 'Included'}</small>` : ''}`}</button>`)
          .join('')}</div>${g.target.kind === 'glass' && v.id!=='sample' ? `<small class="optics">${optics[v.id].label} · IOR ${optics[v.id].ior}</small>` : ''}</fieldset>`;
    })
    .join('');
  refreshControls();
  updateChips();
  if (section === 'Body' && v.reference) {
    $('#groups').insertAdjacentHTML('beforeend', '<a class="reference" target="_blank" rel="noopener" href="'+v.reference+'">View real accessory photos ↗</a>');
  }
  $('#total').textContent = v.basePrice ? fmt.format(total(v)) : '';
  $('#undo').hidden = inStudio() || !past[v.id].length;
  $('#resetBuild').hidden = inStudio();
  $('#advanced').hidden = section !== 'Scene';
  $('#advanced').textContent = advanced ? 'Back to scenes' : 'Advanced';
  if (section === 'Scene' && advanced) $('#panelTitle').textContent = 'Advanced';
  $('#views').style.visibility = v.views.Interior ? '' : 'hidden'; // keeps its place, so the menu does not jump
  document.querySelectorAll<HTMLButtonElement>('#switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vehicle === v.id)));
}

$('#groups').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-choice]');
  if (!b) return;
  choose(b.dataset.group!, b.dataset.choice!);
  bFocus('#groups [data-group="'+b.dataset.group+'"][aria-pressed=true]');
});
function choose(group: string, choice: string) {
  if (state[current.id][group] === choice) return;
  past[current.id].push({ ...state[current.id] });
  setBuild({ ...state[current.id], [group]: choice });
}
// Every option change goes through here, so undo and reset repaint the model the same way a click does.
function setBuild(picks: Record<string, string>) {
  const before = state[current.id];
  state[current.id] = picks;
  const l = loaded.get(current.id);
  if (l) for (const g of current.groups) if (before[g.id] !== picks[g.id]) applyChoice(l, g, choiceOf(current, g));
  writeHash();
  renderPanel();
}
function undo() {
  const picks = past[current.id].pop();
  if (picks) setBuild(picks);
}
$('#undo').addEventListener('click', () => { undo(); if ($('#undo').hidden) bFocus('#resetBuild'); });
$('#resetBuild').addEventListener('click', () => {
  const picks = defaults(current);
  if (current.groups.every(g => state[current.id][g.id] === picks[g.id])) return toast('Already the standard build');
  past[current.id].push({ ...state[current.id] });
  setBuild(picks);
  toast('Build reset. Undo brings it back');
});

$('#views').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-view]');
  if (b) goTo(b.dataset.view!);
});

$('#switch').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-vehicle]');
  if (b && b.dataset.vehicle !== current.id) {
    if (activeView!=='Beam') activeView='Front';
    show(vehicles[b.dataset.vehicle as Vehicle['id']]);
  }
});

function renderEnvs() {
  document.body.dataset.theme = env.id;
  setRoom(env.id);
  refreshControls();
}
async function setEnv(id: string) {
  if (id === env.id) return;
  const previous = activeEnvironment;
  const selected = envs.find(x=>x.id===id)!;
  env = selected;
  fx = scenes.get(env.id)!;
  renderEnvs();
  document.body.setAttribute('aria-busy','true');
  writeHash();
  try {
    await environment.set(selected,renderer);
    if (selected!==env) return;
    activeEnvironment=selected;
  } catch {
    if (selected!==env) return;
    env=previous;
    fx=scenes.get(env.id)!;
    renderEnvs();
    writeHash();
    toast('Could not load that environment');
  }
  document.body.removeAttribute('aria-busy');
  applyScene();
  const l = loaded.get(current.id);
  if (l) updateLamps(l);
}

$('#spin').addEventListener('click', (e) => {
  controls.autoRotate = !controls.autoRotate;
  (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(controls.autoRotate));
});

function snapshot(type = 'image/png') {
  renderFrame(); // render and read in the same task so the frame is still there
  return canvas.toDataURL(type, 0.9);
}
$('#shot').addEventListener('click', () => {
  const a = document.createElement('a');
  a.download = `${current.id}-build.png`;
  a.href = snapshot();
  a.click();
});

async function share() {
  if (coarse && navigator.share) {
    return navigator.share({ title: current.name, url: location.href }).catch(() => {}); // rejects when the visitor closes the share menu
  }
  try {
    await navigator.clipboard.writeText(location.href);
    toast('Build link copied');
  } catch { window.prompt('Copy your build link', location.href); }
}
$('#share').addEventListener('click', share);

$('#summaryBtn').addEventListener('click', () => {
  const v = current;
  const price = (n: number, none = '') => v.basePrice ? (n ? fmt.format(n) : none) : '';
  // The picture is a 2.3:1 strip of the stage, centred on the free area the vehicle is framed in.
  const strip = Math.min(0.99, camera.aspect / 2.3);
  const focus = THREE.MathUtils.clamp(((1 - hiddenPart) / 2 - strip / 2) / (1 - strip), 0, 1);
  $('#summaryBody').innerHTML = `<img style="object-position:50% ${Math.round(focus * 100)}%" src="${snapshot('image/jpeg')}" alt="Your ${v.name}"><h2>${v.name}</h2>
    <dl class="specs">${v.specs.map(([k, val]) => `<div><dt>${k}</dt><dd>${val}</dd></div>`).join('')}</dl><table>
    ${v.basePrice ? `<tr><td>Base price</td><td></td><td>${fmt.format(v.basePrice)}</td><td></td></tr>` : ''}
    ${v.groups.map((g) => { const c = choiceOf(v, g); return `<tr><td>${g.label}</td><td>${c.swatch ? `<i style="--sw:${c.swatch}"></i>` : ''}${c.name}</td><td>${price(c.price, 'Included')}</td><td><button data-edit="${g.section}" aria-label="Change ${g.label}">Change</button></td></tr>`; }).join('')}
    ${v.basePrice ? `<tr class="sum"><td>Total</td><td></td><td>${fmt.format(total(v))}</td><td></td></tr>` : ''}</table>`;
  $<HTMLDialogElement>('#summary').showModal();
});
$('#summaryBody').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-edit]');
  if (!b) return;
  $<HTMLDialogElement>('#summary').close();
  openSection(b.dataset.edit!);
});
$('#summaryShare').addEventListener('click', share);

// Vehicle only: hides every control, and uses real full screen where the browser has it (iPhones do not).
function setClean(on: boolean) {
  document.body.classList.toggle('clean', on);
  if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen();
  if (activeView) goTo(activeView);
  bFocus(on ? '#exitClean' : '#clean');
}
$('#clean').addEventListener('click', () => { setSheet(false); setClean(true); });
$('#exitClean').addEventListener('click', () => setClean(false));
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('clean')) setClean(false); });

let toastTimer = 0;
function toast(msg: string) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('on'), 2200);
}

// ---------- camera moves ----------
const orbit = new THREE.Spherical();
let fly: { from: THREE.Spherical; to: THREE.Spherical; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number } | null = null;
// Fraction of the stage hidden by the controls along its bottom edge.
let hiddenPart = 0;
function measureHidden() {
  const box = canvas.getBoundingClientRect();
  if (!sheetOpen) return 0;
  const top = $('#panel').getBoundingClientRect().top;
  return THREE.MathUtils.clamp((box.bottom - top) / box.height, 0, 0.7);
}
// Lifts the subject into the free area above the controls. The aim point moves down the screen; the camera follows
// only sideways, never in height, so level views keep their viewpoint and the top view slides instead of flipping.
function liftSubject(to: THREE.Vector3, tTo: THREE.Vector3, hidden: number) {
  const back = to.clone().sub(tTo), distance = back.length();
  const right = new THREE.Vector3(0, 1, 0).cross(back.normalize()).normalize();
  const shift = right.cross(back).multiplyScalar(hidden * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  tTo.add(shift);
  to.add(shift.setY(0));
}
// The controls changed size: keep the vehicle in the free area, from a preset or from wherever the visitor orbited to.
function reframe() {
  if (inside) return;
  if (activeView) return goTo(activeView);
  const before = hiddenPart;
  hiddenPart = measureHidden();
  const to = camera.position.clone(), tTo = controls.target.clone();
  liftSubject(to, tTo, hiddenPart - before);
  flyTo(to, tTo);
}
// Inside the cabin the camera turns on the spot, like a head, instead of circling the vehicle.
let inside = false, cutTimer = 0;
const lookRadius = 0.05;
// A cabin gets little of the scene's light, so it has its own fill and exposure, as a photographer would set.
// The light stays in the scene at zero: adding or removing one would rebuild every shader.
const cabinFill = new THREE.HemisphereLight(0xffffff, 0x8a8580, 0);
scene.add(cabinFill);
const renderFrame = () => pipeline.render(inside ? 0.72 : current.length, inside ? 0.9 : controls.getDistance(), fx.ev + (inside ? 0.6 : 0));
function goTo(view: string, instant = false) {
  const vw = current.views[view];
  if (!vw) return;
  clearTimeout(cutTimer);
  canvas.classList.remove('cut');
  // Flying would go through the bodywork, so entering and leaving the cabin is a short fade.
  if (!!vw.inside !== inside && !instant && !reduced.matches) {
    canvas.classList.add('cut');
    cutTimer = window.setTimeout(() => { goTo(view, true); writeHash(); }, 180);
    return;
  }
  inside = !!vw.inside;
  camera.fov = !inside ? 36 : camera.aspect < 1 ? 80 : 62;
  camera.updateProjectionMatrix();
  cabinFill.intensity = inside ? 1.6 : 0;
  $('.hint').textContent = inside ? 'Drag to look around' : coarse ? 'Drag to rotate · Pinch to zoom' : 'Drag to rotate · Scroll to zoom';
  controls.rotateSpeed = inside ? -0.4 : 1;
  controls.maxDistance = inside ? lookRadius : 20;
  const tTo = new THREE.Vector3(...vw.target);

  // Views are framed for landscape; back off on narrow/portrait viewports so the vehicle still fits.
  const bike = current.id === 'bike';
  const verticalFit = bike ? 0.94 : 0.72;
  hiddenPart = measureHidden();
  const k = Math.max(verticalFit / Math.min(1, 1.2 * (1 - hiddenPart)), (bike ? 1.04 : 1.21) / camera.aspect);
  const to = new THREE.Vector3(...vw.pos).sub(tTo).multiplyScalar(k).add(tTo);
  if (current.id==='sample' && view==='Side' && lighting.sample.signal==='right') to.x*=-1;
  if (inside) {
    to.set(...vw.pos);
    tTo.sub(to).setLength(lookRadius).add(to);
  } else liftSubject(to, tTo, hiddenPart);
  controls.minDistance = inside ? lookRadius : 1.2;
  activeView = view;
  if (!instant) writeHash();
  dirty = true;
  flyTo(to, tTo, instant);
  document.querySelectorAll<HTMLButtonElement>('#views button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.view === 'Interior') === inside)));
}

function flyTo(to: THREE.Vector3, tTo: THREE.Vector3, instant = false) {
  dirty = true;
  if (instant || reduced.matches) {
    fly = null;
    camera.position.copy(to);
    controls.target.copy(tTo);
    return;
  }
  const start = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
  const end = new THREE.Spherical().setFromVector3(to.sub(tTo));
  // Orbit around the subject instead of cutting through the cabin on a rear view change.
  const delta = end.theta - start.theta;
  end.theta = start.theta + Math.atan2(Math.sin(delta),Math.cos(delta));
  fly = {from:start,to:end,tFrom:controls.target.clone(),tTo,t:0};
}

// ---------- vehicle switching ----------
let showToken = 0;
async function show(v: Vehicle) {
  const token = ++showToken;
  silence();
  current = v;
  section = activeView==='Beam' ? 'Lights' : sectionsOf(v)[0];
  renderPanel();
  writeHash();
  const ld = $('#loader');
  ld.classList.add('on');
  const bar = $('#bar'), label = ld.querySelector('p')!, track = bar.parentElement!;
  // The bar only moves on real signals: downloaded bytes, then "setup finished".
  // Shader compilation reports nothing useful (the driver finishes its slow pipelines in one block),
  // so that stage holds the bar and shows an activity sweep instead of an invented percentage.
  const step = (text: string, fill: number) => {
    if (token !== showToken) return;
    label.textContent = text;
    bar.style.transform = `scaleX(${fill})`;
  };
  track.classList.remove('working');
  step('Downloading ' + v.name + '…', 0);
  let l: Loaded;
  try {
    [l] = await Promise.all([
      prepare(v, p => step(p < 1 ? 'Downloading ' + v.name + '…' : 'Preparing materials…', 0.65 * p)),
      environment.set(env, renderer)
    ]);
  } catch (error) {
    console.error(error);
    if (token === showToken) ld.querySelector('p')!.textContent = 'Could not load 3D. Reload to retry.';
    return;
  }
  if (token !== showToken) return;
  step('Compiling shaders…', 0.75);
  for (const o of loaded.values()) o.root.removeFromParent();
  scene.add(l.root);
  doorsOpen.forEach((open, i) => l.swing(i, doorSwing[i] = Number(open))); // the animation may have run before the model arrived
  $('#spots').innerHTML = l.spots.map(() => '<button hidden><span></span></button>').join('');
  labelSpots();
  activeEnvironment=env;
  document.body.removeAttribute('aria-busy');
  applyScene();
  illuminated = true;
  blinkStart = performance.now();
  updateLamps(l);
  for (const g of v.groups) applyChoice(l, g, choiceOf(v, g));
  for (const [c, tw] of colorTweens) c.copy(tw.to); // first appearance: no colour fade
  colorTweens.clear();

  goTo(activeView || 'Front', true);
  // Build every shader before revealing, so the first interaction doesn't hitch.
  track.classList.add('working');
  try {
    await renderer.compileAsync(scene, camera);
  } catch {
    if (token === showToken) rendererError();
    return;
  } finally {
    if (token === showToken) track.classList.remove('working');
  }
  if (token !== showToken) return;
  bar.style.transform = 'scaleX(1)';
  dirty = true;
  ld.classList.remove('on');
  updateChips();
  // Once the first vehicle is on screen, warm the other model and scenes in idle time.
  const idle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 300));
  idle(() => {
    for (const o of Object.values(vehicles)) if (o.file) loadGLTF(o.file).catch(() => {});
    prefetchEnvironments();
  });
  bar.style.transform = 'scaleX(0)';

}

// ---------- loop ----------
function resize() {
  const { clientWidth: w, clientHeight: h } = canvas.parentElement!;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (activeView && !inside) goTo(activeView,true);
  dirty = true;
}
new ResizeObserver(resize).observe(canvas.parentElement!);
resize();

controls.addEventListener('change', () => { dirty = true; });
function freeLook() {
  fly = null;
  $('.hint').hidden=true;
  if (inside) return;
  activeView = '';
  writeHash();
}
controls.addEventListener('start', freeLook);
const turn = 0.12, zoom = 0.92;
const orbitKeys: Record<string, () => void> = {
  ArrowLeft: () => controls.rotateLeft(inside ? -turn : turn), ArrowRight: () => controls.rotateLeft(inside ? turn : -turn),
  ArrowUp: () => controls.rotateUp(inside ? -turn : turn), ArrowDown: () => controls.rotateUp(inside ? turn : -turn),
  '+': () => controls.dollyIn(zoom), '=': () => controls.dollyIn(zoom), '-': () => controls.dollyOut(zoom)
};
canvas.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || !Object.hasOwn(orbitKeys, e.key)) return;
  e.preventDefault();
  freeLook();
  orbitKeys[e.key]();
});
const timer = new THREE.Timer();
function animate() {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.05);
  if (lighting[current.id].signal !== 'off') {
    const pulse = (performance.now()-blinkStart)%800 < 400;
    if (illuminated !== pulse) {
      illuminated = pulse;
      const l = loaded.get(current.id);
      if (l) updateLamps(l);
    }
  }
  if (fly || colorTweens.size) dirty = true;
  doorsOpen.forEach((open, i) => {
    const left = Number(open) - doorSwing[i];
    if (!left) return;
    const step = reduced.matches ? 1 : dt / 0.9;
    doorSwing[i] += THREE.MathUtils.clamp(left, -step, step);
    loaded.get(current.id)?.swing(i, THREE.MathUtils.smootherstep(doorSwing[i], 0, 1));
    dirty = true;
  });
  if (fly) {
    fly.t = Math.min(1, fly.t + dt / 0.9);
    const e = 1 - Math.pow(1 - fly.t, 3);
    controls.target.lerpVectors(fly.tFrom, fly.tTo, e);
    orbit.set(
      THREE.MathUtils.lerp(fly.from.radius,fly.to.radius,e),
      THREE.MathUtils.lerp(fly.from.phi,fly.to.phi,e),
      THREE.MathUtils.lerp(fly.from.theta,fly.to.theta,e)
    );
    camera.position.setFromSpherical(orbit).add(controls.target);
    if (fly.t === 1) fly = null;
  }
  for (const [c, tw] of colorTweens) {
    tw.t = Math.min(1, reduced.matches ? 1 : tw.t + dt / 0.35);
    c.lerp(tw.to, tw.t);
    if (tw.t === 1) colorTweens.delete(c);
  }
  // The aim point can sit below the floor (see liftSubject), so limit the tilt by camera height, not only by angle.
  controls.minPolarAngle = inside ? 1 : 0;
  controls.maxPolarAngle = inside ? 2.3 : Math.min(Math.PI / 2 - 0.03, Math.acos(THREE.MathUtils.clamp((0.12 - controls.target.y) / controls.getDistance(), -1, 1)));
  controls.update(dt);
  if (engineRunning()) updateEngine(dt, camera, current.id === 'bike' ? exhaust.set(0.12,0.45,-0.55) : exhaust.set(0,0.35,0.1-current.length/2));
  // Temporal effects (TRAA, SSGI, SSR) keep converging for a moment after the view stops changing.
  if (dirty) settle = pipeline.temporal ? 64 : 1;
  if (settle > 0 && !document.hidden) {
    dirty = false;
    settle--;
    renderFrame();
    const l = loaded.get(current.id);
    if (l?.root.parent) placeSpots(l.spots, $('#spots').children, camera, inside, canvas.clientWidth, canvas.clientHeight);
    if (!raysOn && env.id === 'sunset' && quality === 'Ultra' && environment.sun.shadow.map) changeAO();
  }
}

// Renderer backend for the badge (WebGPU or WebGL2 fallback).
renderPanel();
await renderer.init().catch(error => {
  $('#loader p').textContent = '3D needs WebGL 2 or WebGPU. Enable hardware acceleration and reload.';
  throw error;
});
const gpu = (renderer.backend as {isWebGPUBackend?:boolean}).isWebGPUBackend === true;
samples = createPaintSamples(renderer,gpu);
const pipeline = createPipeline(renderer,scene,camera,light,spill,gpu,environment.sun,gpu && hdr ? 3 : 1);
const backend = gpu ? 'WebGPU' : 'WebGL 2';
let raysOn = false;
function changeAO() {
  // God rays sample the sun's shadow map, which exists only after the first shadowed frame.
  raysOn = env.id === 'sunset' && quality === 'Ultra' && !!environment.sun.shadow.map;
  pipeline.select({ quality, bloom: fx.bloom, portrait: fx.portrait, rays: raysOn, flare: env.id === 'night' });
  dirty = true;
}
function setQuality(q: Quality) {
  quality = q;
  localStorage.setItem('quality', q);
  renderer.setPixelRatio(pixelRatio());
  resize();
  changeAO();
}
renderer.setAnimationLoop(animate);
show(readHash());
renderEnvs();
if (import.meta.env.DEV) Object.assign(window, { cfg: { scene, camera, controls, loaded, THREE, environment, renderer } });
window.addEventListener('hashchange', () => { const v = readHash(); show(v); renderEnvs(); });


function silence() {
  stopEngine();
  $('#sound').setAttribute('aria-pressed','false');
  $('#rev').hidden = true;
}
$('#sound').addEventListener('click', async () => {
  if ($('#sound').getAttribute('aria-pressed') === 'true') return silence();
  $('#sound').setAttribute('aria-pressed','true');
  try {
    await startEngine(current.id === 'bike');
    $('#rev').hidden = false;
  } catch { silence(); toast('Audio unavailable in this browser'); }
});
const rev = $('#rev');
const throttle = (on: boolean) => { setThrottle(on); rev.classList.toggle('on', on); };
rev.addEventListener('pointerdown', e => { rev.setPointerCapture(e.pointerId); throttle(true); });
for (const t of ['pointerup','pointercancel','lostpointercapture']) rev.addEventListener(t, () => throttle(false));
rev.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (e.code !== 'Space' || e.repeat || !engineRunning() || (e.target as Element).closest?.('button,input,select')) return;
  e.preventDefault();
  throttle(true);
});
addEventListener('keyup', e => { if (e.code === 'Space') throttle(false); });
document.addEventListener('visibilitychange', () => { if (document.hidden) silence(); });
const exhaust = new THREE.Vector3();
function updateLamps(l: Loaded) {
  const state = lighting[l.v.id];
  const flash = l.lamps(state,illuminated);
  pipeline.atmosphere(fx,env.id,environment.sun);
  spill.update(l.v.id,env.id,state,flash,flash.centers);
  const beam = state.beam;
  for (const [key,m] of l.mats) {
    const running = key==='Meshesled111Mtl' || key==='Material.037';
    const projector = key==='Material.027';
    const rear = key==='Meshesredlight1Mtl' || key==='Material.033';
    if (!running && !projector && !rear) continue;
    m.emissive.set(rear ? 0xff0a02 : 0xd6edff);
    const on = beam==='low'||beam==='high';
    if (rear) m.emissiveIntensity = state.brake ? 8 : on ? 1.8 : 0;
    else if (projector) m.emissiveIntensity = on ? (beam==='high'?5:2) : 0;
    else m.emissiveIntensity = beam==='off'?0:beam==='drl'?3:1.6;
  }
  dirty = true;
}

function refreshControls() {
  renderMenu();
  if (section==='Lights') $('#groups').innerHTML = lightsPanel(current.id==='bike'||current.id==='sample',current.id==='car',lighting[current.id]);
  if (section==='Scene') $('#groups').innerHTML = scenePanel(env,fx,quality,backend,advanced);
}
// ---------- main menu: one entry per thing you can change, showing what is chosen now ----------
function renderMenu() {
  const colour = choiceOf(current, current.groups.find(g=>g.id==='paint')!);
  const value = (s: string) => s==='Lights' ? beamNames[lighting[current.id].beam] : s==='Scene' ? env.name : choiceOf(current, current.groups.find(g=>g.section===s)!).name;
  $('#menu').innerHTML = [...sectionsOf(current),'Lights','Scene'].map(s =>
    `<button data-section="${s}" aria-controls="panel" aria-expanded="${sheetOpen && s===section}">${s==='Paint' ? `<i class="dot" style="--sw:${colour.swatch}"></i>` : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${menuIcons[s]}"/></svg>`}<span>${s}<small>${value(s)}</small></span></button>`).join('');
  labelSpots();
}
$('#menu').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-section]');
  if (!b) return;
  if (sheetOpen && b.dataset.section===section) closeSheet();
  else openSection(b.dataset.section!);
});
// ---------- points on the vehicle ----------
function labelSpots() {
  const lamps = lighting[current.id];
  loaded.get(current.id)?.spots.forEach((s, i) => {
    const b = $('#spots').children[i] as HTMLElement | undefined;
    if (!b) return;
    const on = s.kind==='door' ? doorsOpen[s.door] : s.kind==='front' ? lamps.beam!=='off' : lamps.brake;
    const text = s.kind==='door' ? (on ? 'Close door' : 'Open door') : s.kind==='front' ? 'Headlights: '+beamNames[lamps.beam] : on ? 'Release brake' : 'Brake lights';
    b.firstElementChild!.textContent = text;
    b.setAttribute('aria-pressed', String(on));
  });
}
$('#spots').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button');
  const l = loaded.get(current.id);
  if (!b || !l) return;
  const spot = l.spots[[...$('#spots').children].indexOf(b)], lamps = lighting[current.id];
  if (spot.kind==='door') doorsOpen[spot.door] = !doorsOpen[spot.door];
  else if (spot.kind==='front') lamps.beam = beams[(beams.indexOf(lamps.beam)+1) % beams.length];
  else lamps.brake = !lamps.brake;
  updateLamps(l);
  writeHash();
  refreshControls();
});
$('#advanced').addEventListener('click', () => {
  advanced = !advanced;
  renderPanel();
  reframe();
});
// Opens the tray and points the camera at what it changes.
function openSection(name: string) {
  section = name;
  advanced = false;
  renderPanel();
  $('#groups').scrollTop = 0;
  setSheet(true);
  if (name==='Seats') goTo('Interior');
  else if (name==='Wheels') goTo('Side');
  else if (name!=='Scene' && (name!=='Lights' || inside)) goTo('Front');
  bFocus('#menu [data-section="'+name+'"]');
}
const closeSheet = () => { setSheet(false); bFocus('#menu [data-section="'+section+'"]'); };
addEventListener('keydown', e => {
  if ($<HTMLDialogElement>('#summary').open) return;
  if (e.key==='Escape') {
    if (document.body.classList.contains('clean')) return setClean(false);
    if (sheetOpen) closeSheet();
  } else if (e.key.toLowerCase()==='z' && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
    e.preventDefault();
    undo();
  }
});
function setSheet(open: boolean) {
  sheetOpen = open;
  document.body.classList.toggle('sheet', open);
  renderMenu();
  reframe();
}
$('#closeSheet').addEventListener('click', closeSheet);
$('#groups').addEventListener('click', e => {
  const b=(e.target as HTMLElement).closest<HTMLButtonElement>('.lights-panel button, .scene-panel button');
  if (!b) return;
  if (b.dataset.env) return void setEnv(b.dataset.env);
  if (b.dataset.quality) {
    setQuality(b.dataset.quality as Quality);
    refreshControls();
    return bFocus('[data-quality="'+quality+'"]');
  }
  const lamps=lighting[current.id];
  const {beam,signal,effect}=b.dataset;
  let selector='';
  if (b.id==='inspectBeam') {
    goTo('Beam');
    return;
  }
  if (beam) {
    lamps.beam=beam as Lighting['beam'];
    selector='[data-beam="'+beam+'"]';
    if (activeView==='Rear') goTo('Front');
  } else if (signal) {
    lamps.signal=signal as Lighting['signal'];
    selector='[data-signal="'+signal+'"]';
    blinkStart=performance.now();
    illuminated=true;
  } else if (effect==='brake'||effect==='reverse') {
    lamps[effect]=!lamps[effect];
    if (lamps[effect] && activeView!=='Rear') goTo('Rear');
  } else if (effect==='mist'||effect==='volume') {
    const airOn=fx.volume && fx.fog>0;
    if (effect==='mist') {
      fx.mist=!(airOn && fx.mist);
      if (fx.mist) fx.volume=true;
    } else fx.volume = !airOn;
    if (fx.volume && !fx.fog) fx.fog=sceneDefaults(env.id,light).fog || 18;
  } else if (effect==='bloom'||effect==='portrait'||effect==='polish') {
    fx[effect]=!fx[effect];
    if (effect==='polish') environment.setPolish(fx.polish);
    else changeAO();
  } else if (b.id==='resetFx') {
    fx=sceneDefaults(env.id,light);
    scenes.set(env.id,fx);
    applyScene();
    selector='#resetFx';
  }
  const l=loaded.get(current.id);
  if (l) updateLamps(l);
  writeHash();
  refreshControls();
  bFocus(selector||'[data-effect="'+effect+'"]');
});
$('#groups').addEventListener('input', e=>{
  const input=e.target as HTMLInputElement;
  const value=Number(input.value);
  if(input.id==='exposure') {
    fx.ev=value;
    $('#ev').textContent=value.toFixed(1)+' EV';
  } else if (input.id==='key') {
    fx.key=value;
    $('#keyValue').textContent=value+'%';
    environment.setKey(env,value);
    pipeline.atmosphere(fx,env.id,environment.sun);
  } else if (input.id==='height'||input.id==='fog') {
    fx[input.id]=value;
    $('#'+input.id+'Value').textContent=input.id==='fog'?value+'%':value.toFixed(1)+' m';
    pipeline.atmosphere(fx,env.id,environment.sun);
    const on=fx.volume && fx.fog>0;
    $('[data-effect=volume]').setAttribute('aria-pressed',String(on));
    $('[data-effect=mist]').setAttribute('aria-pressed',String(on&&fx.mist));
  } else return;
  writeHash();
  dirty=true;
});

function rendererError() {
  const url = new URL(location.href);
  const message = $('#loader p');
  message.textContent = '3D unavailable. Enable hardware acceleration and reload. ';
  if (!url.searchParams.has('webgl')) {
    url.searchParams.set('webgl','');
    const retry = document.createElement('a');
    retry.href = url.href;
    retry.textContent = 'Try WebGL 2';
    message.append(retry);
  }
}
