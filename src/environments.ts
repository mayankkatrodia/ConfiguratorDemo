// Scene environments. Realism comes from what the paint reflects, so each one pairs:
//  - a 1K HDR (Poly Haven, CC0) for image-based lighting and reflections, and
//  - what the camera sees: a ground-projected 4K panorama outdoors, or a glossy reflective floor in the studio.
// Outdoors the sun direction is read from the HDR so the cast shadow matches the photo.
import * as THREE from 'three/webgpu';
import { texture, equirectUV, float, reflector, context, vec3, mix, uniform, cameraPosition, positionWorld, smoothstep, textureBicubic } from 'three/tsl';
import { getGroundProjectedNormal } from 'three/addons/tsl/utils/GroundedSkybox.js';
import type { HdrRequest, HdrResult } from './hdr.worker';

export type EnvDef = {
  id: string;
  name: string;
  hdr: string;
  /** Tonemapped panorama shown as a ground-projected backdrop (outdoor only). */
  bg?: string;
  exposure: number;
  /** Turns the panorama so the best light falls on the front view. */
  rotation: number;
  /** Capture height and radius of the ground projection, in metres. */
  height?: number;
  radius?: number;
  /** Directional "sun" intensity; studio uses a fixed soft key. */
  sun: number;
  /** Brightness of the photo backdrop relative to the lit vehicle. */
  bgIntensity?: number;
};

export const envs: EnvDef[] = [
  { id: 'studio', name: 'Studio', hdr: 'env/studio.hdr', exposure: 1.0, rotation: 0.55, sun: 1.55 },
  { id: 'night', name: 'Night', hdr: 'env/studio.hdr', exposure: 1, rotation: 0.55, sun: 0.19 },
  { id: 'lot', name: 'Open lot', hdr: 'env/lot.hdr', bg: 'env/lot.webp', exposure: 0.9, rotation: 2.2, height: 2.2, radius: 60, sun: 2.2, bgIntensity: 1 },
  { id: 'sunset', name: 'Golden hour', hdr: 'env/sunset.hdr', bg: 'env/sunset.webp', exposure: 1.0, rotation: -1.77, height: 2.2, radius: 70, sun: 3.1, bgIntensity: 1 },
];

const texLoader = new THREE.TextureLoader();
const cache = new Map<string, Promise<{ hdr: THREE.DataTexture; bg?: THREE.Texture; sunDir: THREE.Vector3 }>>();

// HDR decode and pixel work run on a worker thread; the main thread only uploads.
const worker = new Worker(new URL('./hdr.worker.ts', import.meta.url), { type: 'module' });
const pending = new Map<number, { resolve: (r: Extract<HdrResult, { data: Float32Array }>) => void; reject: (e: Error) => void }>();
let nextId = 0;
worker.onmessage = ({ data }: MessageEvent<HdrResult>) => {
  const p = pending.get(data.id)!;
  pending.delete(data.id);
  if ('error' in data) p.reject(new Error(data.error)); else p.resolve(data);
};
function decodeHDR(url: string, studio: boolean, clamp: boolean) {
  const id = nextId++;
  return new Promise<Extract<HdrResult, { data: Float32Array }>>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, url: new URL(url, location.href).href, studio, clamp } satisfies HdrRequest);
  });
}

function loadEnv(e: EnvDef) {
  if (!cache.has(e.hdr)) {
    cache.set(e.hdr, (async () => {
      const [px, bg] = await Promise.all([
        decodeHDR(e.hdr, !e.bg, !!e.bg),
        e.bg ? texLoader.loadAsync(e.bg) : undefined,
      ]);
      const hdr = new THREE.DataTexture(px.data, px.width, px.height, THREE.RGBAFormat, THREE.FloatType);
      Object.assign(hdr, { colorSpace: THREE.LinearSRGBColorSpace, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        generateMipmaps: false, flipY: true, needsUpdate: true, mapping: THREE.EquirectangularReflectionMapping });
      const sunDir = new THREE.Vector3(...px.sun);
      if (bg) {
        bg.colorSpace = THREE.SRGBColorSpace;
        bg.generateMipmaps = true;
        bg.minFilter = THREE.LinearMipmapLinearFilter;
      }
      return { hdr, bg, sunDir };
    })().catch(error=>{
      cache.delete(e.hdr);
      throw error;
    }));
  }
  return cache.get(e.hdr)!;
}

/** The neutral studio light, for previews that must look the same in every scene. */
export const studioLight = async () => ({ ...envs[0], map: (await loadEnv(envs[0])).hdr });

/** Warm every environment in the background so switching is instant. */
export const prefetchEnvironments = () => envs.forEach(e => loadEnv(e).catch(() => {}));

export function createEnvironment(scene: THREE.Scene, light: boolean) {
  // --- outdoor: ground-projected photo backdrop ---
  const bgTex = texture(new THREE.Texture());
  const radius = uniform(60), height = uniform(2), rot = uniform(0), bgIntensity = uniform(1);
  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  skyMat.toneMapped = false; // the panorama is already display-referred
  skyMat.lights = false; // unlit: otherwise screen-space occlusion darkens the whole photo
  // Only the ground should have parallax. Keep the sky (in particular the
  // low solar disc) at infinity so orbiting does not move it relative to the sun.
  const groundDir = getGroundProjectedNormal(radius, height).normalize();
  const ray = positionWorld.sub(cameraPosition).normalize();
  const dir = mix(groundDir,ray,smoothstep(-0.03,0.07,ray.y)).normalize();
  // rotate the lookup direction around Y to match scene.environmentRotation
  const c = rot.cos(), s = rot.sin();
  const rotated = vec3(dir.x.mul(c).sub(dir.z.mul(s)), dir.y, dir.x.mul(s).add(dir.z.mul(c)));
  skyMat.colorNode = bgTex.sample(equirectUV(rotated)).level(float(light ? 1.0 : 0.55)).rgb.mul(bgIntensity);
  const sky = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 16), skyMat);
  sky.renderOrder = -1;

  // --- studio: glossy floor with blurred real-time reflections fading into a seamless backdrop ---
  const studioColor = uniform(new THREE.Color(0xcdd2db));
  const reflectivity = uniform(0.13);
  const reflection = reflector({ resolutionScale: light ? 0.25 : 0.5, generateMipmaps: true, bounces: false });
  reflection.target.rotateX(-Math.PI / 2);
  // The mirror re-renders the scene inside the main beauty pass, whose renderer.contextNode injects
  // screen-space AO/SSR/GI/contact shadows computed for the *main* camera. three.js r188 does not reset it
  // for the mirror camera, so those inputs land on the wrong pixels as ghost silhouettes on the floor.
  const mirror = reflection.reflector as unknown as { updateBefore(frame: { renderer: THREE.WebGPURenderer }): unknown };
  const neutral = context();
  const renderMirror = mirror.updateBefore.bind(mirror);
  mirror.updateBefore = (frame) => {
    const previous = frame.renderer.contextNode;
    frame.renderer.contextNode = neutral;
    try { return renderMirror(frame); } finally { frame.renderer.contextNode = previous; }
  };
  const floorMat = new THREE.MeshBasicNodeMaterial();
  floorMat.lights = false;
  const fade = smoothstep(float(3), float(16), positionWorld.xz.length());
  const blurred = textureBicubic(reflection, float(0.12)).rgb; // slight blur reads as a polished epoxy floor
  const litFloor = studioColor.mul(mix(float(1.14),float(0.8),smoothstep(float(1),float(8),positionWorld.xz.length())));
  floorMat.colorNode = mix(mix(litFloor, blurred, reflectivity), studioColor, fade);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 96), floorMat);
  floor.rotation.x = -Math.PI / 2;
  const backdropMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  backdropMat.lights = false;
  backdropMat.colorNode = studioColor.mul(mix(float(1),float(0.52),smoothstep(0,17,positionWorld.y)));
  const backdrop = new THREE.Mesh(new THREE.SphereGeometry(45, 32, 16), backdropMat);
  const studio = new THREE.Group();
  studio.add(reflection.target, floor, backdrop);

  // --- sun + shadow catcher (outdoor) ---
  const sun = new THREE.DirectionalLight(0xffffff, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(light ? 1024 : 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.006;
  sun.shadow.radius = 4;
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 45 });
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(48, 48), new THREE.ShadowNodeMaterial({ depthWrite: false, opacity: 0.55 }));
  catcher.rotation.x = -Math.PI / 2;
  catcher.position.y = 0.001;
  catcher.receiveShadow = true;
  const rim = new THREE.DirectionalLight(0xdbe8ff, 1.9);
  rim.position.set(-3, 3, -4);
  scene.add(sun, sun.target, rim);

  function setKey(e:EnvDef, percent:number) {
    const gain = percent/100;
    sun.intensity = e.sun*gain;
    // Approximate direct light as a fraction of direct + ambient irradiance.
    const contrast = e.bg ? 0.69 : e.id==='night' ? 0.15 : 0.24;
    catcher.material.opacity = contrast*gain/(1-contrast+contrast*gain);
  }
  let token = 0;
  return {
    sun, rim, setKey,
    setPolish(enabled: boolean) { reflectivity.value = enabled ? 0.44 : 0.13; },
    /** Load (once) and switch to an environment; resolves when it is visible. */
    async set(e: EnvDef, renderer: THREE.WebGPURenderer) {
      const t = ++token;
      const { hdr, bg, sunDir } = await loadEnv(e);
      if (t !== token) return;
      const night = e.id === 'night';
      studioColor.value.set(night ? 0x202936 : 0xcdd2db);
      rim.intensity = night ? 0.95 : 1.9;
      scene.environment = hdr;
      scene.environmentRotation.y = e.rotation;
      renderer.toneMappingExposure = e.exposure;
      if (bg) {
        bgTex.value = bg;
        radius.value = e.radius!;
        height.value = e.height!;
        rot.value = e.rotation;
        bgIntensity.value = e.bgIntensity ?? 1;
        sky.scale.setScalar(e.radius!);
        scene.add(sky, catcher);
        studio.removeFromParent();
      } else {
        scene.add(studio);
        sky.removeFromParent();
        scene.add(catcher);
      }
      // World-to-panorama lookup uses R(-yaw), so the measured sun needs
      // its inverse R(+yaw). Preserve the actual solar elevation.
      const d = sunDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), e.rotation);
      rim.visible = !bg;
      scene.environmentIntensity = night ? 0.145 : e.id === 'sunset' ? 1.28 : bg ? 1 : 0.82;
      if (!bg) d.set(3, 8, 3);
      sun.color.set(night ? 0xc0d4ff : e.id === 'sunset' ? 0xffc17c : bg ? 0xfff4e2 : 0xffffff);
      sun.shadow.radius = bg ? 2 : 4;
      sun.shadow.normalBias = bg ? 0.002 : 0.006;
      sun.shadow.bias = -0.00008;
      sun.position.copy(d.normalize().multiplyScalar(12));
      setKey(e,100);
      sun.visible = e.sun > 0;
    },

  };
}

// Narrow strip lights in the HDR give the clear coat long continuous highlights.
// Adjust the linear radiance once, before the renderer prefilters the environment.
