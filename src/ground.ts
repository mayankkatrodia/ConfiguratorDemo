import * as THREE from 'three/webgpu';
import { float, positionWorld, texture, uv } from 'three/tsl';

// Bake the underside once while the model is detached. Height bands give the
// tyres a short, crisp contact and the raised chassis a wider penumbra. `fade`: how fast height lightens it.
export function groundShadow(renderer: THREE.WebGPURenderer, root: THREE.Group, length: number, fade = 5) {
  const span = length * 1.32;
  const target = new THREE.RenderTarget(256, 512, {
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  const camera = new THREE.OrthographicCamera(-span/4, span/4, span/2, -span/2, 0.01, 2);
  camera.position.set(0,-0.1,0);
  camera.up.set(0,0,1);
  camera.lookAt(0,0,0);
  const bake = new THREE.Scene();
  bake.background = new THREE.Color(0);
  const depth = new THREE.MeshBasicNodeMaterial({side:THREE.DoubleSide});
  depth.colorNode = positionWorld.y.max(0).mul(-fade).exp();
  bake.overrideMaterial = depth;
  bake.add(root);
  const previous = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target);
    renderer.render(bake,camera);
  } finally {
    renderer.setRenderTarget(previous);
    bake.remove(root);
    depth.dispose();
  }
  const shadow = new THREE.MeshBasicNodeMaterial({transparent:true,depthWrite:false,color:0x060912});
  const mask = texture(target.texture,uv());
  const near = mask.level(float(1.6)).r.pow(5).mul(0.68);
  const mid = mask.level(float(3.4)).r.pow(2).mul(0.44);
  const wide = mask.level(float(4.8)).r.mul(0.72);
  shadow.opacityNode = near.add(mid).add(wide).min(0.96);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(span/2, span),shadow);
  plane.rotation.x = -Math.PI/2;
  plane.position.y = 0.002;
  plane.renderOrder = 2;
  return plane;
}
