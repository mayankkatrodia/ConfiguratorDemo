import * as THREE from 'three/webgpu';
import { texture3D, vec3 } from 'three/tsl';

// RGB stores transmittance to each voxel from +X/+Y/+Z and -X/-Y/-Z.
// Alpha holds smoke density. Bake once with six linear sweeps, no network
// textures or per-frame CPU simulation.
function makeMist() {
  const nx=40, ny=24, nz=48;
  const count=nx*ny*nz;
  const density=new Float32Array(count);
  const positive=new Uint8Array(count*4), negative=new Uint8Array(count*4);
  for(let z=0;z<nz;z++) for(let y=0;y<ny;y++) for(let x=0;x<nx;x++){
    const u=x/(nx-1), v=y/(ny-1), w=z/(nz-1);
    const i=x+nx*(y+ny*z);
    const wave=Math.sin(14*u+3*Math.sin(7*w)+4*v)+Math.sin(12*w-9*v+Math.cos(15*u));
    const curl=Math.sin(27*u+5*wave+11*w)*Math.cos(19*v+9*w);
    const edge=Math.sin(Math.PI*u)*Math.sin(Math.PI*w)*Math.sin(Math.PI*v);
    density[i]=Math.max(0,Math.min(1,(0.64+wave*0.33+curl*0.31)*edge*1.9));
    positive[i*4+3]=negative[i*4+3]=Math.round(255*density[i]);
  }
  const strides=[1,nx,nx*ny], sizes=[nx,ny,nz], lengths=[6,2,7];
  for(let axis=0;axis<3;axis++) {
    const stride=strides[axis], n=sizes[axis];
    for(const sign of [-1,1]) {
      const map=sign>0?positive:negative;
      for(let j=0;j<count;j++) {
        const i=sign>0?count-1-j:j;
        const k=Math.floor(i/stride)%n;
        const light=(sign>0?k===n-1:k===0)?255:map[(i+sign*stride)*4+axis];
        map[i*4+axis]=Math.round(light*Math.exp(-0.74*density[i]*lengths[axis]/n));
      }
    }
  }
  return [positive,negative].map(data=>{
    const tex=new THREE.Data3DTexture(data,nx,ny,nz);
    tex.minFilter=tex.magFilter=THREE.LinearFilter;
    tex.needsUpdate=true;
    return tex;
  });
}

const maps=makeMist();
type Point=THREE.Node<'vec3'>;
export function sixWay(p:Point, lens:Point, sun:Point) {
  const uvw=vec3(p.x.div(6).add(0.5),p.y.div(2),p.z.sub(lens.z).div(7));
  const pos=texture3D(maps[0],uvw,0).toConst();
  const neg=texture3D(maps[1],uvw,0).toConst();
  // Squared directional cosines form a partition of unity.
  const response=(l:Point)=>pos.rgb.dot(l.max(0).pow2()).add(neg.rgb.dot(l.min(0).pow2()));
  const towardLamp=vec3(lens.x.mul(p.x.sign()),lens.y,lens.z).sub(p);
  return {density:pos.a, key:response(sun), lamp:response(towardLamp.normalize())};
}
