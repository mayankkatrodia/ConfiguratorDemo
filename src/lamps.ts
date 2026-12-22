import * as THREE from 'three/webgpu';
import type { Vehicle } from './vehicles';

export const beams = ['off', 'drl', 'low', 'high'] as const;
export const signals = ['off', 'left', 'hazard', 'right'] as const;
export type Lighting = {
  beam: typeof beams[number];
  signal: typeof signals[number];
  brake: boolean;
  reverse: boolean;
};

export function readLighting(p: URLSearchParams, noReverse: boolean): Lighting {
  return {
    beam: beams.find(v=>v===p.get('beam')) ?? 'low',
    signal: signals.find(v=>v===p.get('signal')) ?? 'off',
    brake: p.get('brake')==='1',
    reverse: !noReverse && p.get('reverse')==='1',
  };
}

// The downloaded meshes combine both sides. Trace the lens contours once in
// the normalized frame instead of illuminating the entire shared material.
export function fitLamps(root: THREE.Group, kind: Vehicle['id']) {
  const bike = kind === 'bike';
  const parts = new THREE.Group();
  parts.name = 'Light assemblies';
  const channels = {
    left: new THREE.MeshBasicMaterial(), right: new THREE.MeshBasicMaterial(),
    dipped: new THREE.MeshBasicMaterial(), main: new THREE.MeshBasicMaterial(),
    tail: new THREE.MeshBasicMaterial(), reverse: new THREE.MeshBasicMaterial(),
    running: new THREE.MeshBasicMaterial(),
  };
  const centers = {low:new THREE.Vector3(),high:new THREE.Vector3()};
  const ray = new THREE.Raycaster();
  type Circuit = keyof typeof channels;
  type XY = [number,number];
  function strip(channel: Circuit, ids: number[], side: number, rear: boolean, a: XY, b: XY, radius: number) {
    const faces = ids.map(id=>root.getObjectByName('Object_'+id)!);
    const sign = rear ? -1 : 1;
    const points: THREE.Vector3[] = [];
    const steps = Math.max(4, Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/0.012));
    for (let i=0;i<=steps;i++) {
      const x = side*THREE.MathUtils.lerp(a[0],b[0],i/steps);
      const y = THREE.MathUtils.lerp(a[1],b[1],i/steps);
      ray.set(new THREE.Vector3(x,y,sign*3),new THREE.Vector3(0,0,-sign));
      const hit = ray.intersectObjects(faces,false)[0];
      if (!hit) continue;
      hit.point.z += sign * radius * 0.35;
      points.push(hit.point);
    }
    if (points.length < 2) throw new Error('Missing lens for '+channel);
    const path = new THREE.CatmullRomCurve3(points);
    if (side===1 && channel==='dipped') path.getPoint(0.5,centers.low);
    if (side===1 && channel==='main') path.getPoint(0.5,centers.high);
    const lamp = new THREE.Mesh(new THREE.TubeGeometry(path,steps*2,radius,8),channels[channel]);
    lamp.name = channel;
    parts.add(lamp);
  }
  // The concept car has a separate mesh for every lens: light the lens itself, a hair in front of the unlit one.
  function lens(channel: Circuit, name: string, side = 0, from = 0) {
    const source = root.getObjectByName(name) as THREE.Mesh;
    (source.material as THREE.MeshPhysicalMaterial).emissive.set(0);
    const geometry = source.geometry.clone().applyMatrix4(source.matrixWorld);
    const p = geometry.attributes.position, index = geometry.index!.array, kept: number[] = [];
    for (let i=0;i<index.length;i+=3) {
      const x = (p.getX(index[i])+p.getX(index[i+1])+p.getX(index[i+2]))/3;
      if (!side || x*side > from) kept.push(index[i],index[i+1],index[i+2]);
    }
    if (!kept.length) throw new Error('Missing lens for '+channel);
    geometry.setIndex(kept);
    const lamp = new THREE.Mesh(geometry,channels[channel]);
    Object.assign(channels[channel],{polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-4});
    // Circuits share a lens: high beam covers low, low covers daytime running, a flashing indicator covers all.
    lamp.renderOrder = ['running','dipped','main','left','right'].indexOf(channel)+1;
    lamp.name = channel;
    parts.add(lamp);
    if (channel==='dipped') {
      new THREE.Box3().setFromBufferAttribute(new THREE.Float32BufferAttribute(kept.flatMap(i=>[Math.abs(p.getX(i)),p.getY(i),p.getZ(i)]),3)).getCenter(centers.low);
      centers.high.copy(centers.low);
    }
    return lamp;
  }
  if (kind === 'concept') {
    root.updateWorldMatrix(true,true);
    for (const c of ['running','dipped','main'] as const) lens(c,'BodyHeadlights');
    lens('tail','BodyTaillights');
    for (const [c,side] of [['left',1],['right',-1]] as const) {
      lens(c,'BodyTurnsignalsRear',side);
      lens(c,'BodyHeadlights',side,0.69);
    }
  }
  // The M4 CSL has a mesh per lens and side. Its yellow daytime strips flash as indicators, as on the real car.
  if (kind === 'car') {
    root.updateWorldMatrix(true,true);
    for (const [turn,end] of [['left','L'],['right','R']] as const) {
      const front = `M4xNME_headlight_${end}_yellow_M4xNME_`, rear = `M4xNME_taillight_${end}_csl_M4xNME_`;
      lens('running',front+'runningY_0');
      lens('dipped',front+'fog_0');
      lens('main',front+'highbeam_0');
      lens(turn,front+'runningY_0');
      root.getObjectByName('Door'+end)!.attach(lens(turn,`M4xNME_mirror_${end}_M4xNME_signal_${end}_0`)); // swings with the door
      lens(turn,rear+'brake002_0');
      lens('tail',rear+'taillight_top001_0');
      lens('tail',rear+'LS8001_0');
    }
    lens('tail','M4xNME_tailgatelight_csl_M4xNME_taillight_top001_0');
    lens('reverse','M4xNME_tailgatelight_csl_M4xNME_LS8001_0');
  }
  // The speed shape models its own lenses; only wire them to their circuits.
  if (kind === 'sample') root.traverse(o => {
    const circuit = o.userData.lamp as Circuit | undefined;
    if (!circuit) return;
    (o as THREE.Mesh).material = channels[circuit];
    const center = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
    if (center.x > 0 && (circuit === 'dipped' || circuit === 'main')) centers[circuit === 'dipped' ? 'low' : 'high'].copy(center);
  });
  // Looking forward along +Z, the driver's left is +X.
  if (bike) for (const side of [1,-1]) {
    const turn = side===1 ? 'left' : 'right';
    strip(turn,[93],side,false,[0.268,1.09],[0.341,1.105],0.005);
    strip(turn,[9],side,true,[0.112,0.847],[0.154,0.846],0.006);
    strip('running',[84],side,false,[0.052,0.724],[0.151,0.742],0.0028);
    strip('dipped',[84],side,false,[0.076,0.71],[0.11,0.71],0.009);
    strip('main',[84],side,false,[0.046,0.708],[0.064,0.71],0.009);
  }
  if (bike) strip('tail',[10],1,true,[-0.041,0.847],[0.041,0.847],0.009);
  root.add(parts);
  const amber = new THREE.Color(1,0.22,0.008);
  const white = new THREE.Color(0.78,0.9,1);
  const red = new THREE.Color(1,0.008,0.002);
  // Whole lenses instead of thin strips: at strip brightness red and amber would clip to white.
  const tint = kind==='concept' || kind==='car' ? 0.25 : 1;
  const daytime = kind==='car' ? new THREE.Color(1,0.62,0.12) : white;
  function drive(key:Circuit, color:THREE.Color, level:number) {
    channels[key].visible = level>0;
    channels[key].color.copy(color).multiplyScalar(level);
  }
  return (state: Lighting, lit: boolean) => {
    const {beam,signal,brake,reverse}=state;
    const left = lit && (signal==='left' || signal==='hazard');
    const right = lit && (signal==='right' || signal==='hazard');
    drive('left',amber,left?13*tint:0);
    drive('right',amber,right?13*tint:0);
    drive('running',daytime,beam==='off'?0:3);
    drive('dipped',white,beam==='low'||beam==='high'?8:0);
    drive('main',white,beam==='high'?17:0);
    drive('tail',red,(brake?19:beam==='low'||beam==='high'?3:0)*tint);
    drive('reverse',white,reverse?5:0);
    return {left,right,centers};
  };
}
