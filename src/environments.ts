// Scene environments. Realism comes from what the paint reflects, so each one pairs:
//  - a 1K HDR (Poly Haven, CC0) for image-based lighting and reflections, and
//  - what the camera sees: a ground-projected 4K panorama outdoors, or a glossy reflective floor in the studio.
// Outdoors the sun direction is read from the HDR so the cast shadow matches the photo.
import * as THREE from 'three/webgpu';
import { texture, equirectUV, float, reflector, vec3, mix, uniform, positionWorld, smoothstep, textureBicubic } from 'three/tsl';
import { getGroundProjectedNormal } from 'three/addons/tsl/utils/GroundedSkybox.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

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
  /** Directional "sun" intensity; 0 = studio (no hard shadow). */
  sun: number;
  /** Brightness of the photo backdrop relative to the lit vehicle. */
  bgIntensity?: number;
};

export const envs: EnvDef[] = [
  { id: 'studio', name: 'Studio', hdr: 'env/studio.hdr', exposure: 1.0, rotation: 0, sun: 0 },
  { id: 'lot', name: 'Open lot', hdr: 'env/lot.hdr', bg: 'env/lot.webp', exposure: 0.9, rotation: 2.2, height: 2.2, radius: 60, sun: 2.2, bgIntensity: 1 },
  { id: 'sunset', name: 'Golden hour', hdr: 'env/sunset.hdr', bg: 'env/sunset.webp', exposure: 1.0, rotation: -1.77, height: 2.2, radius: 70, sun: 2.6, bgIntensity: 1 },
];

const hdrLoader = new HDRLoader().setDataType(THREE.FloatType); // float so the sun can be found on the CPU
const texLoader = new THREE.TextureLoader();
const cache = new Map<string, Promise<{ hdr: THREE.DataTexture; bg?: THREE.Texture; sunDir: THREE.Vector3 }>>();

/** Direction of the brightest pixel of an equirectangular HDR (the sun outdoors). */
function findSun(t: THREE.DataTexture) {
  const { data, width: w, height: h } = t.image as { data: Float32Array; width: number; height: number };
  let best = 0, bi = 0;
  for (let i = 0; i < w * h; i++) {
    const l = data[i * 4] * 0.2126 + data[i * 4 + 1] * 0.7152 + data[i * 4 + 2] * 0.0722;
    if (l > best) { best = l; bi = i; }
  }
  const u = ((bi % w) + 0.5) / w, v = 1 - (Math.floor(bi / w) + 0.5) / h; // row 0 is the top of the image
  const phi = (u - 0.5) * 2 * Math.PI, theta = (v - 0.5) * Math.PI;
  // Inverse of three.js equirectUV: u = atan(z, x) / 2π + 0.5, v = asin(y) / π + 0.5
  return new THREE.Vector3(Math.cos(theta) * Math.cos(phi), Math.sin(theta), Math.cos(theta) * Math.sin(phi));
}

function loadEnv(e: EnvDef) {
  if (!cache.has(e.id)) {
    cache.set(e.id, (async () => {
      const [hdr, bg] = await Promise.all([
        hdrLoader.loadAsync(e.hdr) as Promise<THREE.DataTexture>,
        e.bg ? texLoader.loadAsync(e.bg) : undefined,
      ]);
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      if (bg) {
        bg.colorSpace = THREE.SRGBColorSpace;
        bg.generateMipmaps = false; // mip selection breaks at the equirect seam and draws a line
        bg.minFilter = THREE.LinearFilter;
      }
      return { hdr, bg, sunDir: findSun(hdr) };
    })());
  }
  return cache.get(e.id)!;
}

export function createEnvironment(scene: THREE.Scene) {
  // --- outdoor: ground-projected photo backdrop ---
  const bgTex = texture(new THREE.Texture());
  const radius = uniform(60), height = uniform(2), rot = uniform(0), bgIntensity = uniform(1);
  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  skyMat.toneMapped = false; // the panorama is already display-referred
  const dir = getGroundProjectedNormal(radius, height).normalize(); // returns a point; equirectUV needs a unit direction
  // rotate the lookup direction around Y to match scene.environmentRotation
  const c = rot.cos(), s = rot.sin();
  const rotated = vec3(dir.x.mul(c).sub(dir.z.mul(s)), dir.y, dir.x.mul(s).add(dir.z.mul(c)));
  skyMat.colorNode = bgTex.sample(equirectUV(rotated)).rgb.mul(bgIntensity);
  const sky = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 16), skyMat);
  sky.renderOrder = -1;

  // --- studio: glossy floor with blurred real-time reflections fading into a seamless backdrop ---
  const studioColor = uniform(new THREE.Color(0xbfc0bf));
  const reflectivity = uniform(0.32);
  const reflection = reflector({ resolutionScale: 0.5, generateMipmaps: true, bounces: false });
  reflection.target.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshBasicNodeMaterial();
  const fade = smoothstep(float(3), float(16), positionWorld.xz.length());
  const blurred = textureBicubic(reflection, float(0.12)).rgb; // slight blur reads as a polished epoxy floor
  floorMat.colorNode = mix(mix(studioColor, blurred, reflectivity), studioColor, fade);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 96), floorMat);
  floor.rotation.x = -Math.PI / 2;
  const backdropMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  backdropMat.colorNode = studioColor;
  const backdrop = new THREE.Mesh(new THREE.SphereGeometry(45, 32, 16), backdropMat);
  const studio = new THREE.Group();
  studio.add(reflection.target, floor, backdrop);

  // --- sun + shadow catcher (outdoor) ---
  const sun = new THREE.DirectionalLight(0xffffff, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 6;
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 30 });
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowNodeMaterial({ opacity: 0.55 }));
  catcher.rotation.x = -Math.PI / 2;
  catcher.position.y = 0.001;
  catcher.receiveShadow = true;
  scene.add(sun, sun.target);

  let token = 0;
  return {
    uniforms: { reflectivity, studioColor, bgIntensity },
    /** Load (once) and switch to an environment; resolves when it is visible. */
    async set(e: EnvDef, renderer: THREE.WebGPURenderer) {
      const t = ++token;
      const { hdr, bg, sunDir } = await loadEnv(e);
      if (t !== token) return;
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
        catcher.removeFromParent();
      }
      // environmentRotation turns the HDR by +rotation about Y; turn the sun the same way.
      const d = sunDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -e.rotation);
      d.y = Math.max(d.y, 0.25); // a very low sun gives endless, aliased shadows
      sun.position.copy(d.normalize().multiplyScalar(12));
      sun.intensity = e.sun;
      sun.visible = e.sun > 0;
    },
    prefetch: (e: EnvDef) => loadEnv(e).catch(() => {}),
  };
}
