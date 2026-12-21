import type { BeamField } from './spill';
import { createAtmosphere } from './atmosphere';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { bilateralBlur } from 'three/addons/tsl/display/BilateralBlurNode.js';
import * as THREE from 'three/webgpu';
import { uniform, mix, normalView, pass, vec4 } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { ssao } from 'three/addons/tsl/display/SSAONode.js';

export const geometryLayer = 1;
export type Occlusion = 'GTAO' | 'SSAO' | 'Off';

export function createPipeline(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, light: boolean, field:BeamField) {
  // Only solid model parts and the ground participate, never decals on the
  // ground, the panorama, glass, or the recursive studio floor reflector.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60,60),new THREE.MeshBasicMaterial());
  ground.rotation.x = -Math.PI/2;
  ground.layers.set(geometryLayer);
  scene.add(ground);
  const geometry = pass(scene,camera,{samples:0});
  geometry.setLayers(ground.layers);
  geometry.transparent = false;
  geometry.setResolutionScale(light ? 0.7 : 1);
  const normalMaterial = new THREE.MeshBasicNodeMaterial({side:THREE.DoubleSide});
  normalMaterial.fragmentNode = vec4(normalView,1);
  geometry.overrideMaterial = normalMaterial;
  const normal = geometry.getTextureNode();
  const depth = geometry.getTextureNode('depth');
  const high = ao(depth,normal,camera);
  high.radius.value = 0.38;
  high.thickness.value = 0.32;
  high.samples.value = 30;
  high.resolutionScale = light ? 0.6 : 0.85;
  const filtered = bilateralBlur(high.getTextureNode(), undefined, 1, 0.22);
  const fast = ssao(depth,normal,camera);
  fast.radius.value = 0.32;
  fast.samples.value = 12;
  fast.resolutionScale = 0.5;
  const beauty = pass(scene,camera);
  const color = beauty.getTextureNode();
  const air = createAtmosphere(camera,beauty.getTextureNode('depth'),light,field);
  const pipeline = new THREE.RenderPipeline(renderer);
  const glow = bloom(color, 0.23, 0.24, 1.18);
  glow.setResolutionScale(light ? 0.35 : 0.6);
  const exposure = uniform(1), focus = uniform(5), depthRange = uniform(4);
  // Keep the effect node itself in the graph so its render passes execute.
  // The installed declarations omit the vec4 result type.
  const portrait = dof(color, beauty.getViewZNode(), focus, depthRange, 1.65) as unknown as THREE.Node<'vec4'>;
  function select(mode: Occlusion, halo: boolean, portraitMode: boolean) {
    const visibility = mode === 'GTAO' ? filtered.getTextureNode() : fast.getTextureNode();
    const base = portraitMode ? portrait.rgb : color.rgb;
    const shaded = mode === 'Off' ? base : base.mul(mix(1,visibility.r,0.78));
    const lit = halo ? shaded.add(glow.rgb) : shaded;
    pipeline.outputNode = vec4(lit.mul(air.integrate.a).add(air.integrate.rgb).mul(exposure),color.a);
    pipeline.needsUpdate = true;
  }
  function render(length: number, distance: number, ev: number) {
    focus.value = Math.max(0.15,distance - length*0.16);
    depthRange.value = length*1.05;
    exposure.value = Math.pow(2,ev);
    pipeline.render();
  }
  return { select, render, atmosphere:air.update };
}
