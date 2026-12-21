// Off-main-thread HDR pipeline: fetch, RGBE decode, studio softboxes, sun search and
// outdoor sun clamp are all CPU loops over ~0.5M float pixels, so they run here.
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { FloatType } from 'three';

export type HdrRequest = { id: number; url: string; studio: boolean; clamp: boolean };
export type HdrResult = { id: number; width: number; height: number; data: Float32Array; sun: [number, number, number] } | { id: number; error: string };

const loader = new HDRLoader().setDataType(FloatType);

function addSoftboxes(data: Float32Array, width: number, height: number) {
  for (const [u, v, w, h, power] of [[0.24, 0.69, 0.26, 0.026, 12], [0.75, 0.62, 0.21, 0.018, 9], [0.49, 0.55, 0.012, 0.18, 7]]) {
    for (let y = Math.floor((v - h / 2) * height); y < (v + h / 2) * height; y++) {
      for (let x = Math.floor((u - w / 2) * width); x < (u + w / 2) * width; x++) {
        const i = ((height - 1 - y) * width + x) * 4;
        data[i] += power;
        data[i + 1] += power;
        data[i + 2] += power * 1.04;
      }
    }
  }
}

/** Direction of the brightest pixel of an equirectangular HDR (the sun outdoors). */
function findSun(data: Float32Array, w: number, h: number): [number, number, number] {
  let best = 0, bi = 0;
  for (let i = 0; i < w * h; i++) {
    const l = data[i * 4] * 0.2126 + data[i * 4 + 1] * 0.7152 + data[i * 4 + 2] * 0.0722;
    if (l > best) { best = l; bi = i; }
  }
  const u = ((bi % w) + 0.5) / w, v = 1 - (Math.floor(bi / w) + 0.5) / h; // row 0 is the top of the image
  const phi = (u - 0.5) * 2 * Math.PI, theta = (v - 0.5) * Math.PI;
  // Inverse of three.js equirectUV: u = atan(z, x) / 2π + 0.5, v = asin(y) / π + 0.5
  return [Math.cos(theta) * Math.cos(phi), Math.sin(theta), Math.cos(theta) * Math.sin(phi)];
}

self.onmessage = async ({ data: req }: MessageEvent<HdrRequest>) => {
  try {
    const res = await fetch(req.url);
    if (!res.ok) throw new Error(`${req.url}: HTTP ${res.status}`);
    const { width, height, data } = loader.parse(await res.arrayBuffer()) as { width: number; height: number; data: Float32Array };
    if (req.studio) addSoftboxes(data, width, height);
    const sun = findSun(data, width, height);
    // Avoid a second, unshadowed solar disc in the diffuse IBL. Retain the
    // sky and a finite highlight for glossy reflections.
    if (req.clamp) for (let i = 0; i < data.length; i += 4) {
      const scale = 32 / Math.max(32, data[i], data[i + 1], data[i + 2]);
      for (let j = 0; j < 3; j++) data[i + j] *= scale;
    }
    (self as unknown as Worker).postMessage({ id: req.id, width, height, data, sun } satisfies HdrResult, [data.buffer]);
  } catch (e) {
    (self as unknown as Worker).postMessage({ id: req.id, error: String(e) } satisfies HdrResult);
  }
};
