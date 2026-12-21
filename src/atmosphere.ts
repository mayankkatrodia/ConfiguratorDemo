import * as THREE from 'three/webgpu';
import { Fn, If, Loop, float, getViewPosition, screenCoordinate, screenUV, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { Effects } from './light-panel';
import { meanDensity, type BeamField } from './spill';
import { sixWay } from './mist';

// Camera-ray integration in metres. Stop at opaque geometry, or where the ray
// meets the road in the ground-projected panorama.
export function createAtmosphere(camera: THREE.Camera, depth: THREE.TextureNode, light: boolean, field:BeamField) {
  const invProjection = uniform(camera.projectionMatrixInverse);
  const world = uniform(camera.matrixWorld);
  const eye = uniform(camera.position);
  const {density,height} = field;
  const haze = uniform(new THREE.Color()), sun = uniform(new THREE.Vector3());
  const solar = uniform(new THREE.Color());
  const enabled = uniform(0), mist = uniform(0);
  const count = light ? 16 : 36;

  const integrate = Fn(() => {
    const result = vec3(0).toVar();
    const transmission = float(1).toVar();
    If(density.greaterThan(0),()=>{
      const view = getViewPosition(screenUV,depth.r,invProjection).toConst();
      const dir = world.mul(vec4(view.normalize(),0)).xyz.toConst();
      const road = eye.y.div(dir.y.negate().max(0.0001));
      const distance = view.length().min(road).min(65).toConst();

      const farY = eye.y.add(dir.y.mul(distance));
      transmission.assign(meanDensity(eye.y,farY,height,density).mul(distance).negate().exp());
      const sunLobe = dir.dot(sun).max(0).pow(14);
      const ambient = haze.rgb.add(solar.rgb.mul(sunLobe));
      result.assign(ambient.mul(transmission.oneMinus()));

      If(enabled.greaterThan(0),()=>{
        const safeAxis = (v:THREE.Node<'float'>) => v.abs().lessThan(0.00001).select(float(0.00001),v);
        const safe = vec3(safeAxis(dir.x),safeAxis(dir.y),safeAxis(dir.z));
        const a = vec3(-5,0,field.lowLens.z.sub(0.15)).sub(eye).div(safe);
        const b = vec3(5,2.5,17).sub(eye).div(safe);
        const lo = a.min(b), hi = a.max(b);
        const start = lo.x.max(lo.y).max(lo.z).max(0).toConst();
        const end = hi.x.min(hi.y).min(hi.z).min(distance).toConst();
        If(end.greaterThan(start).and(field.dipped.add(mist).greaterThan(0)),()=>{
          const span=end.sub(start);
          // Concentrate samples near the narrow projector rather than far down the road.
          const towards=dir.z.lessThan(0);
          const phase = float(0.06554).div(dir.z.mul(0.84).add(1.1764).pow(1.5)).toConst();
          const column = vec3(0).toVar();
          const extraT = float(1).toVar();
          // Fixed interleaved sampling breaks up slices without temporal shimmer.
          const jitter = screenCoordinate.xy.dot(vec2(0.06711056,0.00583715)).fract().mul(52.982).fract().toConst();
          Loop(count,({i})=>{
            const u = float(i).add(jitter).div(count);
            const f = towards.select(u.oneMinus(),u);
            const travel = f.mul(f.mul(0.75).add(0.25)).mul(span);
            const ds = f.mul(1.5).add(0.25).mul(span).div(count);
            const t = towards.select(end.sub(travel),start.add(travel)).toConst();
            const p = eye.add(dir.mul(t)).toConst();
            const sigma = p.y.max(0).div(height).negate().exp().mul(density);
            const path = meanDensity(eye.y,p.y,height,density).mul(t).negate().exp();
            const beams = field.project(p,false).mul(phase).toConst();
            const radiance = beams.mul(sigma).toVar();
            If(mist.greaterThan(0),()=>{
              const smoke = sixWay(p,field.lowLens,sun);
              const extra = smoke.density.mul(sigma).mul(4.5);
              radiance.addAssign(beams.mul(smoke.lamp).add(ambient.mul(smoke.key)).mul(extra));
              extraT.mulAssign(extra.mul(ds).negate().exp());
            });
            column.addAssign(radiance.mul(path).mul(extraT).mul(ds));
          });
          transmission.mulAssign(extraT);
          result.addAssign(column);
        });

        // Rear lamps have a much shorter throw. Integrate the local glow
        // around each lamp without spending the headlight samples behind it.
        const source=vec3(field.tailX.mul(dir.x.negate().sign()),0.86,field.tailZ.negate().sub(0.16));
        const t=source.sub(eye).dot(dir).clamp(0,distance);
        const p=eye.add(dir.mul(t));
        const nearest=vec3(p.x.abs().sub(field.tailX),p.y.sub(0.86),p.z.sub(source.z));
        const rearGlow=nearest.dot(nearest).mul(-9).exp().mul(density).mul(9);
        result.addAssign(field.rearColor.mul(rearGlow));
      });
    });
    return vec4(result,transmission);
  })();

  function update(fx:Effects, mode:string, key:THREE.DirectionalLight) {
    density.value = fx.fog*0.0016;
    height.value = fx.height;
    const night = mode==='night', golden = mode==='sunset';
    haze.value.set(night ? 0x293954 : golden ? 0xd4b7a3 : 0xc7d2df);
    solar.value.copy(key.color).multiplyScalar(mode==='lot'||golden ? fx.key*0.015 : 0);
    sun.value.copy(key.position).normalize();
    enabled.value = Number(fx.volume);
    mist.value = Number(fx.mist);
  }
  return {integrate,update};
}
