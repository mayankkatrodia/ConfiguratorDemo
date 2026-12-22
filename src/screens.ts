// The M4 CSL's dashboard displays. The model has blank glass there, so the pictures are drawn here.
import * as THREE from 'three/webgpu';
import type { Lighting } from './lamps';

const font = (px: number, weight = 400) => `${weight} ${px}px "Segoe UI", system-ui, sans-serif`;
type Ctx = CanvasRenderingContext2D;

function text(c: Ctx, s: string, x: number, y: number, px: number, colour = '#f2f5f8', align: CanvasTextAlign = 'left', weight = 400) {
  Object.assign(c, { font: font(px, weight), fillStyle: colour, textAlign: align, textBaseline: 'middle' });
  c.fillText(s, x, y);
}
function line(c: Ctx, points: number[][], width: number, colour: string) {
  Object.assign(c, { lineWidth: width, strokeStyle: colour, lineCap: 'round', lineJoin: 'round' });
  c.beginPath();
  for (const [x, y] of points) c.lineTo(x, y);
  c.stroke();
}
function arrow(c: Ctx, x: number, y: number, way: 1 | -1, on: boolean) {
  c.fillStyle = on ? '#35e06a' : '#20262c';
  c.beginPath();
  for (const [dx, dy] of [[34, 0], [0, -28], [0, -12], [-30, -12], [-30, 12], [0, 12], [0, 28]]) c.lineTo(x + dx * way, y + dy);
  c.fill();
}

/** Round scale with ticks; the needle rests on zero because the car is parked. */
function dial(c: Ctx, x: number, y: number, r: number, labels: number[], redFrom: number, big: string, unit: string) {
  const start = Math.PI * 0.75, sweep = Math.PI * 1.5;
  Object.assign(c, { lineWidth: 5, strokeStyle: '#3a444e', lineCap: 'butt' });
  c.beginPath(); c.arc(x, y, r, start, start + sweep); c.stroke();
  const steps = (labels.length - 1) * 5;
  for (let i = 0; i <= steps; i++) {
    const a = start + sweep * i / steps, major = i % 5 === 0, red = i / 5 >= redFrom;
    const inner = r - (major ? 26 : 13);
    line(c, [[x + Math.cos(a) * inner, y + Math.sin(a) * inner], [x + Math.cos(a) * r, y + Math.sin(a) * r]], major ? 5 : 2.5, red ? '#ff3b30' : '#cfd8e0');
    if (major) text(c, String(labels[i / 5]), x + Math.cos(a) * (r - 50), y + Math.sin(a) * (r - 50), 26, red ? '#ff6a60' : '#cfd8e0', 'center');
  }
  line(c, [[x + Math.cos(start) * (r - 78), y + Math.sin(start) * (r - 78)], [x + Math.cos(start) * (r - 4), y + Math.sin(start) * (r - 4)]], 8, '#ff3b30');
  text(c, big, x, y - 6, 92, '#ffffff', 'center', 600);
  text(c, unit, x, y + 54, 26, '#8d99a5', 'center');
}

function driver(c: Ctx, w: number, h: number, lamps: Lighting, left: boolean, right: boolean, doorOpen: boolean) {
  dial(c, 290, h / 2 + 14, 210, [0, 40, 80, 120, 160, 200], 99, '0', 'mph');
  dial(c, w - 290, h / 2 + 14, 210, [0, 1, 2, 3, 4, 5, 6, 7, 8], 7, 'P', '× 1000 rpm');
  arrow(c, w / 2 - 150, 62, -1, left);
  arrow(c, w / 2 + 150, 62, 1, right);
  text(c, '10:24', w / 2, 62, 40, '#f2f5f8', 'center', 600);
  if (doorOpen) {
    text(c, 'Door open', w / 2, h / 2 - 22, 46, '#ff5a4f', 'center', 600);
    text(c, 'Close before driving', w / 2, h / 2 + 30, 28, '#aab4be', 'center');
  } else {
    text(c, 'Ready', w / 2, h / 2 - 22, 46, '#ffffff', 'center', 600);
    text(c, 'Range 310 mi', w / 2, h / 2 + 30, 28, '#aab4be', 'center');
  }
  const beam = { off: ['Lights off', '#5d6872'], drl: ['Daytime lights', '#cfd8e0'], low: ['Low beam', '#35e06a'], high: ['High beam', '#4aa3ff'] }[lamps.beam];
  text(c, beam[0], w / 2, h - 96, 30, beam[1], 'center', 600);
  if (lamps.brake) text(c, 'Brake', w / 2, h - 54, 28, '#ff5a4f', 'center', 600);
}

function centre(c: Ctx, fullWidth: number, fullHeight: number) {
  // The dash trim hides the outer edges: lay everything out in the visible part and let the map run on underneath.
  const w = 1504, h = 714, scale = fullWidth * 0.7 / w;
  c.save();
  c.translate(fullWidth * 0.15, fullHeight * 0.02);
  c.scale(scale, scale);
  const m = w * 0.62;
  c.save();
  c.beginPath(); c.rect(-400, -100, m + 400, h + 400); c.clip();
  c.fillStyle = '#17202a'; c.fillRect(-400, -100, m + 400, h + 400);
  c.fillStyle = '#16323d'; c.beginPath(); c.moveTo(-400, h * 0.72); c.bezierCurveTo(m * 0.3, h * 0.6, m * 0.4, h * 0.95, m * 0.62, h); c.lineTo(m * 0.7, h * 1.5); c.lineTo(-400, h * 1.5); c.fill();
  c.fillStyle = '#1b3327'; c.beginPath(); c.roundRect(m * 0.66, h * 0.08, m * 0.26, h * 0.27, 18); c.fill();
  for (const y of [0.16, 0.42, 0.66, 0.88, 1.12]) line(c, [[-m * 0.5, h * (y + 0.045)], [m, h * (y - 0.09)]], 9, '#2c3947');
  for (const x of [-0.16, 0.14, 0.34, 0.58, 0.8, 0.97]) line(c, [[m * (x + 0.014), -h * 0.2], [m * (x - 0.105), h * 1.5]], 9, '#2c3947');
  line(c, [[-400, h * 0.24], [0, h * 0.3], [m * 0.4, h * 0.36], [m, h * 0.62]], 22, '#3f5064');
  const route = [[m * 0.515, h * 0.8], [m * 0.545, h * 0.44], [m * 0.33, h * 0.33], [m * 0.35, h * 0.1], [m * 0.9, h * 0.03]];
  line(c, route, 15, '#2f8cff');
  c.fillStyle = '#ffffff'; c.beginPath(); c.moveTo(m * 0.515, h * 0.74); c.lineTo(m * 0.515 + 24, h * 0.85); c.lineTo(m * 0.515, h * 0.82); c.lineTo(m * 0.515 - 24, h * 0.85); c.fill();
  c.restore();
  c.fillStyle = 'rgba(8,11,15,.86)'; c.beginPath(); c.roundRect(28, 28, 330, 118, 20); c.fill();
  line(c, [[84, 118], [84, 76], [58, 76]], 9, '#ffffff'); line(c, [[72, 60], [56, 76], [72, 92]], 9, '#ffffff');
  text(c, '0.3 mi', 122, 70, 42, '#ffffff', 'left', 600);
  text(c, 'Turn left', 122, 114, 27, '#aab4be');

  // Tiles
  const x = m + 26, tile = w - x - 26;
  const card = (y: number, height: number) => { c.fillStyle = '#141a21'; c.beginPath(); c.roundRect(x, y, tile, height, 22); c.fill(); };
  text(c, '10:24', w - 40, 48, 34, '#f2f5f8', 'right', 600);
  text(c, '64°F', x + 8, 48, 34, '#aab4be');
  card(88, 232);
  text(c, 'Arrival', x + 30, 128, 27, '#8d99a5');
  text(c, '10:51', x + 30, 188, 66, '#ffffff', 'left', 600);
  text(c, '27 min  ·  18 mi', x + 30, 256, 30, '#cfd8e0');
  card(344, h - 344 - 28);
  text(c, 'Tyre pressure', x + 30, 384, 27, '#8d99a5');
  for (const [i, psi] of ['35', '35', '38', '38'].entries()) {
    text(c, psi, x + 60 + (i % 2) * tile * 0.42, 448 + (i >> 1) * 74, 48, '#ffffff', 'left', 600);
    text(c, 'psi', x + 124 + (i % 2) * tile * 0.42, 454 + (i >> 1) * 74, 25, '#8d99a5');
  }
  c.restore();
}

function climate(c: Ctx, w: number, h: number) {
  text(c, '70°', w * 0.25, h * 0.42, 74, '#ffffff', 'center', 600);
  text(c, '70°', w * 0.75, h * 0.42, 74, '#ffffff', 'center', 600);
  text(c, 'AUTO', w / 2, h * 0.8, 34, '#35e06a', 'center', 600);
}

/** Cuts each display out of the dashboard glass and lights it. Returns a redraw for the driver's display. */
export function fitScreens(src: THREE.Object3D) {
  function screen(name: string, mesh: THREE.Mesh, from: number, to: number, width: number, height: number) {
    const p = mesh.geometry.attributes.position, index = [...mesh.geometry.index!.array];
    const kept: number[] = [], rest: number[] = [];
    for (let i = 0; i < index.length; i += 3) {
      const inside = [0, 1, 2].every(k => p.getX(index[i + k]) > from && p.getX(index[i + k]) < to);
      (inside ? kept : rest).push(index[i], index[i + 1], index[i + 2]);
    }
    const box = new THREE.Box3().setFromPoints(kept.map(i => new THREE.Vector3().fromBufferAttribute(p, i)));
    const size = box.getSize(new THREE.Vector3());
    // In the model's own frame X points to the driver's left and Z points up.
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) uv.set([(box.max.x - p.getX(i)) / size.x, (p.getZ(i) - box.min.z) / size.z], i * 2);
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const glass = new THREE.MeshStandardMaterial({ name, color: 0x050607, roughness: 0.12, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 1 });
    const lit = new THREE.Mesh(mesh.geometry.clone().setAttribute('uv', new THREE.BufferAttribute(uv, 2)).setIndex(kept), glass);
    lit.name = name;
    mesh.parent!.add(lit);
    lit.matrix.copy(mesh.matrix).decompose(lit.position, lit.quaternion, lit.scale);
    mesh.geometry.setIndex(rest);
    mesh.visible = rest.length > 0;
    const c = canvas.getContext('2d')!;
    return (draw: (c: Ctx, w: number, h: number) => void) => {
      c.fillStyle = '#05070a';
      c.fillRect(0, 0, width, height);
      draw(c, width, height);
      map.needsUpdate = true;
    };
  }
  const dash = src.getObjectByName('M4xNME_dash_M4xNME_GlassClear004_0') as THREE.Mesh;
  screen('centre display', dash, -0.2, 0.21, 2256, 960)(centre);
  screen('climate display', src.getObjectByName('M4xNME_dash_M4xNME_hud2003_0') as THREE.Mesh, -1, 1, 384, 224)(climate);
  const cluster = screen('driver display', dash, 0.21, 0.5, 1408, 524);
  return (lamps: Lighting, left: boolean, right: boolean, doorOpen: boolean) =>
    cluster((c, w, h) => driver(c, w, h, lamps, left, right, doorOpen));
}
