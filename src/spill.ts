import * as THREE from 'three/webgpu';
import { float, positionWorld, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import type { Lighting } from './lamps';
import type { Vehicle } from './vehicles';

type Point = THREE.Node<'vec3'>;
type Scalar = THREE.Node<'float'>;

// Integrate an exponential profile between two heights. Factoring out
// the denser endpoint keeps the exponent non-positive even in shallow fog.
export function meanDensity(y0:Scalar, y1:Scalar, height:Scalar, density:Scalar) {
  const delta = y0.sub(y1).abs().div(height);
  const flat = delta.lessThan(0.001);
  const ratio = flat.select(float(1),delta.negate().exp().oneMinus().div(delta.max(0.001)));
  return y0.min(y1).max(0).div(height).negate().exp().mul(density).mul(ratio);
}

// Each projector is evaluated in metres from its lens. The road and the
// participating medium call this same function with different sample points.
function pair(p:Point, lens:Point, high:boolean, intensity:Scalar, density:Scalar) {
  const dz = p.z.sub(lens.z);
  const d = dz.max(0);
  const dy = p.y.sub(lens.y);
  // Evaluate both lenses, including where their beams overlap.
  const dx = vec2(p.x.sub(lens.x),p.x.add(lens.x));
  const r2 = dx.pow2().add(dy.pow2()).add(d.pow2());
  const r = r2.add(0.08).sqrt();
  const width = d.mul(high ? 0.185 : 0.39).add(0.065);
  const height = d.mul(high ? 0.108 : 0.175).add(0.045);
  const slope = dy.add(d.mul(high ? 0.055 : 0.16)).div(height);
  const cone = dx.div(width).pow2().add(slope.pow2()).mul(-1.62).exp();
  const cutoff = high ? float(1) : smoothstep(-0.025,0.055,dy.add(d.mul(0.035))).oneMinus();
  const falloff = smoothstep(0,0.09,dz).mul(smoothstep(high?9:5,high?14:8,d).oneMinus());
  const incoming = cone.mul(cutoff).mul(falloff).mul(intensity)
    .mul(r.mul(density).negate().exp()).div(r2.add(0.22));
  return {incoming, cosine:vec2(lens.y.sub(p.y)).div(r).saturate()};
}

export function createSpill(scene: THREE.Scene) {
  const lowLens = uniform(new THREE.Vector3()), highLens = uniform(new THREE.Vector3());
  const dipped = uniform(0), main = uniform(0), density = uniform(0), height = uniform(1);
  const tailZ = uniform(0), tailX = uniform(0), tail = uniform(0), reverse = uniform(0);
  const left = uniform(0), right = uniform(0), gain = uniform(1);
  const white = vec3(0.76,0.88,1);
  const rearColor = vec3(1,0.007,0.002).mul(tail).add(white.mul(reverse));
  function project(p:Point, road:boolean) {
    const low = pair(p,lowLens,false,dipped,meanDensity(lowLens.y,p.y,height,density));
    const high = pair(p,highLens,true,main,meanDensity(highLens.y,p.y,height,density));
    const incident = road ? low.incoming.mul(low.cosine).add(high.incoming.mul(high.cosine))
      : low.incoming.add(high.incoming);
    return white.mul(incident.x.add(incident.y));
  }
  const ground = vec3(positionWorld.x,0,positionWorld.z);
  const back = ground.z.negate().sub(tailZ);
  const rear = ground.x.abs().sub(tailX).div(back.max(0).mul(0.42).add(0.45)).pow2().negate().exp()
    .mul(smoothstep(-0.25,0.35,back)).mul(smoothstep(0.36,2.25,back).oneMinus());
  const signal = smoothstep(0,0.22,ground.x).mul(left).add(smoothstep(0,0.22,ground.x.negate()).mul(right));
  const pool = ground.z.abs().sub(tailZ).sub(0.15).pow2().mul(-2.3)
    .sub(ground.x.abs().sub(tailX).sub(0.17).pow2().mul(5)).exp().mul(signal);
  const mat = new THREE.MeshBasicNodeMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});
  mat.colorNode = project(ground,true).mul(0.22)
    .add(rearColor.mul(rear)).add(vec3(0.15,0.034,0.001).mul(pool)).mul(gain);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(22,36),mat);
  plane.rotation.x = -Math.PI/2;
  plane.position.y = 0.003;
  plane.renderOrder = 3;
  scene.add(plane);
  function update(kind:Vehicle['id'], mode:string, state:Lighting, flash:{left:boolean;right:boolean},
    centers:{low:THREE.Vector3;high:THREE.Vector3}) {
    lowLens.value.copy(centers.low);
    highLens.value.copy(centers.high);
    const bike = kind==='bike'||kind==='sample';
    [tailZ.value,tailX.value] = {concept:[1.8,0.47],car:[2.21,0.62],bike:[0.925,0.04],sample:[0.9,0.2]}[kind];
    gain.value = mode==='night' ? 0.8 : mode==='studio' ? 0.52 : mode==='sunset' ? 0.22 : 0.09;
    dipped.value = state.beam==='low'||state.beam==='high' ? (bike?36:60) : 0;
    main.value = state.beam==='high' ? (bike?84:145) : 0;
    tail.value = state.brake ? 0.22 : dipped.value ? 0.035 : 0;
    reverse.value = state.reverse ? 0.11 : 0;
    left.value = Number(flash.left);
    right.value = Number(flash.right);
    // The sample's lenses are a fraction of a headlamp's size.
    if (kind==='sample') { dipped.value*=0.35; main.value*=0.35; }
    plane.visible = !!(dipped.value||tail.value||reverse.value||flash.left||flash.right);
  }
  return {update, project, lowLens, dipped, density, height, tailZ, tailX, rearColor};
}
export type BeamField = ReturnType<typeof createSpill>;
