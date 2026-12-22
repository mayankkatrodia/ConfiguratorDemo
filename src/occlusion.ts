import type { BeamField } from './spill';
import type { Quality } from './light-panel';
import { createAtmosphere } from './atmosphere';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { bilateralBlur } from 'three/addons/tsl/display/BilateralBlurNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { ssao } from 'three/addons/tsl/display/SSAONode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { sss } from 'three/addons/tsl/display/SSSNode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { lensflare } from 'three/addons/tsl/display/LensflareNode.js';
import { reprojectedBeauty } from 'three/addons/tsl/display/ReprojectedBeautyNode.js';
import * as THREE from 'three/webgpu';
import {
  uniform, mix, normalView, pass, vec2, vec3, vec4, mrt, output, velocity, velocityViewZ, metalness, roughness,
  screenUV, builtinAOContext, builtinIndirectSpecularContext, builtinIndirectDiffuseContext, builtinShadowContext,
  toneMapping, renderOutput, float, smoothstep, interleavedGradientNoise, screenCoordinate,
  cameraViewMatrix, lightPosition, lightTargetPosition, positionWorld, step,
} from 'three/tsl';

export const geometryLayer = 1;

// Lens glare spreads about 4% of the light and adds none (Jimenez 2014, "Next Generation Post Processing in
// Call of Duty: Advanced Warfare"). No threshold, so nothing pops. The bloom node sums five blurs weighing 3 in total.
const glare = 0.04;

export type Look = { quality: Quality; bloom: boolean; portrait: boolean; rays: boolean; flare: boolean };

/**
 * WebGPU: a deferred-style frame. A cheap pre-pass writes depth, normals, roughness/metalness and
 * motion; GTAO/SSGI, SSR and screen-space contact shadows are computed from it (tracing the
 * reprojected previous frame), then injected into the materials' own lighting through built-in
 * contexts, so occlusion only darkens indirect light and SSR goes through each BRDF. TRAA resolves
 * jittered frames into a supersampled image and keeps refining while the camera is still.
 * WebGL 2 fallback: MSAA beauty with screen-space AO composited on top.
 */
export function createPipeline(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
  light: boolean, field: BeamField, gpu: boolean, sun: THREE.DirectionalLight, hdrPeak: number) {
  // Only solid model parts and the ground participate, never decals on the ground,
  // the panorama, glass, or the recursive studio floor reflector.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }));
  ground.rotation.x = -Math.PI / 2;
  ground.layers.set(geometryLayer);
  scene.add(ground);

  const pipeline = new THREE.RenderPipeline(renderer);
  const exposure = uniform(1), focus = uniform(5), depthRange = uniform(4);
  const beauty = pass(scene, camera, gpu ? { samples: 0 } : undefined); // TRAA replaces MSAA
  const air = createAtmosphere(camera, beauty.getTextureNode('depth'), light, field);

  let build: (look: Look) => THREE.Node<'vec3'>;
  if (gpu) {
    const pre = pass(scene, camera, { samples: 0 });
    pre.setLayers(ground.layers);
    pre.transparent = false;
    pre.setMRT(mrt({ output: normalView, metalrough: vec2(metalness, roughness), velocity: vec3(velocity as unknown as THREE.Node<'vec2'>, velocityViewZ) }));
    const depth = pre.getTextureNode('depth'), normal = pre.getTextureNode(), mr = pre.getTextureNode('metalrough');
    beauty.setMRT(mrt({ output, velocity }));
    const previous = reprojectedBeauty(beauty, pre) as unknown as THREE.Node<'vec4'>; // typings lag r188

    const gtao = ao(depth, normal, camera);
    gtao.radius.value = 0.38;
    gtao.thickness.value = 0.32;
    gtao.samples.value = 16; // TRAA accumulates the rest
    gtao.resolutionScale = light ? 0.6 : 1;
    const fast = ssao(depth, normal, camera);
    fast.radius.value = 0.32;
    fast.resolutionScale = 0.5;
    // One-bounce diffuse GI with its own AO term, fed back through the previous frame (multi-bounce).
    const gi = ssgi(previous, depth, normal, camera);
    gi.sliceCount.value = 2;
    gi.stepCount.value = 8;
    gi.radius.value = 3.5;
    gi.thickness.value = 0.35;
    gi.giIntensity.value = 2.2;
    gi.aoIntensity.value = 1;
    const reflections = ssr(previous, depth, normal as unknown as THREE.Node<'vec3'>, { camera, metalnessNode: mr.r, roughnessNode: mr.g, reflectNonMetals: true, binaryRefine: true });
    reflections.maxDistance.value = 6;
    reflections.thickness.value = 0.06;
    reflections.quality.value = 0.75;
    const contact = sss(depth, camera, sun);
    contact.shadowIntensity.value = 0.85;
    const rays = godrays(depth, camera, sun);

    const aa = traa(beauty.getTextureNode(), beauty.getTextureNode('depth'), beauty.getTextureNode('velocity'), camera);
    const color = (aa as unknown as { getTextureNode(): THREE.TextureNode }).getTextureNode();
    const glow = bloom(color, 1, 0.5, 0);
    glow.setResolutionScale(light ? 0.35 : 0.6);
    const flare = lensflare(glow, { ghostTint: vec3(0.85, 0.9, 1), threshold: float(11), ghostSamples: float(4), ghostSpacing: float(0.32), ghostAttenuationFactor: float(28), downSampleRatio: 4 });
    const portrait = dof(color, beauty.getViewZNode(), focus, depthRange, 1.65) as unknown as THREE.Node<'vec4'>;

    let lit: Quality | undefined; // materials rebuild only when the quality changes
    build = (look) => {
      const s = (t: { sample: (uv: THREE.Node) => THREE.Node }) => t.sample(screenUV) as THREE.Node<'vec4'>;
      if (look.quality !== lit) {
        const occlusion = look.quality === 'Ultra' ? s(gi.getAONode()).r : look.quality === 'High' ? s(gtao.getTextureNode()).r : s(fast.getTextureNode()).r;
        let ctx = builtinAOContext(occlusion);
        if (look.quality !== 'Performance') {
          // Single-ray SSR only approximates glossy lobes; on rough surfaces (satin paint, matte plastic) its noisy
          // mirror hits over-brighten at grazing angles and TRAA smears them into haze. Fade it out there and let the
          // prefiltered environment carry rough reflections. Premultiplied, so scaling rgb and coverage together is exact.
          const glossy = smoothstep(0.5, 0.3, s(mr).g);
          ctx = builtinIndirectSpecularContext(s(reflections.getTextureNode()).mul(glossy), ctx);
          // Where the sun only grazes a panel, the trace hits the next flat triangle of the same panel and draws
          // hard-edged patches. Fade it out there; the ground is truly flat, so it keeps its shadow in low sun.
          const toSun = cameraViewMatrix.transformDirection(lightPosition(sun).sub(lightTargetPosition(sun)));
          const reliable = smoothstep(0.1, 0.3, s(normal).xyz.dot(toSun)).max(step(positionWorld.y, 0.01));
          ctx = builtinShadowContext(mix(1, s(contact.getTextureNode()).r, reliable), sun, ctx);
        }
        if (look.quality === 'Ultra') ctx = builtinIndirectDiffuseContext(vec4(s(gi.getGINode()).rgb, 0), ctx);
        beauty.contextNode = ctx;
        beauty.needsUpdate = true; // the pass caches its context by version; without this a new quality waits for a reload
        lit = look.quality;
      }
      const base = look.portrait ? portrait.rgb : color.rgb;
      // Ghosts only at night, from the lamps; in daylight they read as smudges on the paint.
      let image = look.bloom ? mix(base, glow.rgb.div(3), glare) : base;
      if (look.bloom && look.flare) image = image.add(flare.getTextureNode().rgb.mul(0.07));
      if (look.rays) image = image.add(uniform(sun.color).mul(rays.getTextureNode().r).mul(0.12));
      return image;
    };
  } else {
    const geometry = pass(scene, camera, { samples: 0 });
    geometry.setLayers(ground.layers);
    geometry.transparent = false;
    geometry.setResolutionScale(light ? 0.7 : 1);
    const normalMaterial = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    normalMaterial.fragmentNode = vec4(normalView, 1);
    geometry.overrideMaterial = normalMaterial;
    const fast = ssao(geometry.getTextureNode('depth'), geometry.getTextureNode(), camera);
    fast.radius.value = 0.32;
    fast.samples.value = 12;
    fast.resolutionScale = 0.5;
    const color = beauty.getTextureNode();
    const glow = bloom(color, 1, 0.5, 0);
    glow.setResolutionScale(light ? 0.35 : 0.6);
    const portrait = dof(color, beauty.getViewZNode(), focus, depthRange, 1.65) as unknown as THREE.Node<'vec4'>;
    const filtered = bilateralBlur(fast.getTextureNode(), undefined, 1, 0.22);
    build = (look) => {
      const base = look.portrait ? portrait.rgb : color.rgb;
      const shaded = base.mul(mix(1, filtered.getTextureNode().r, 0.78));
      return look.bloom ? mix(shaded, glow.rgb.div(3), glare) : shaded;
    };
  }

  // Lens: gentle optical vignette and sensor grain (below 8-bit banding level, also dithers gradients).
  const vignette = smoothstep(1.25, 0.35, screenUV.sub(0.5).mul(vec2(1.35, 1)).length()).mul(0.12).add(0.88);
  const grain = interleavedGradientNoise(screenCoordinate.xy).sub(0.5).mul(1.5 / 255);

  // HDR screens: tone map into the display's headroom instead of clipping at SDR white.
  // Neutral is linear below ~0.76, so midtones are identical to SDR; only highlights extend.
  const peak = float(hdrPeak);
  pipeline.outputColorTransform = false;

  function select(look: Look) {
    const lit = build(look);
    const graded = lit.mul(air.integrate.a).add(air.integrate.rgb).mul(exposure).mul(vignette);
    const mapped = (toneMapping(THREE.NeutralToneMapping, float(1), graded.div(peak)) as unknown as THREE.Node<'vec3'>).mul(peak);
    pipeline.outputNode = renderOutput(vec4(mapped.rgb, 1), THREE.NoToneMapping, THREE.SRGBColorSpace).add(vec4(vec3(grain), 0));
    pipeline.needsUpdate = true;
  }
  function render(length: number, distance: number, ev: number) {
    focus.value = Math.max(0.15, distance - length * 0.16);
    depthRange.value = length * 1.05;
    exposure.value = Math.pow(2, ev);
    pipeline.render();
  }
  return { select, render, atmosphere: air.update, temporal: gpu };
}
