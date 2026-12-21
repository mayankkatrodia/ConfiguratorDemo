import * as THREE from 'three/webgpu';

// Correct the offset in this asset after normalization, in world metres.
// Move the rotating assembly with its fasteners, keeping the fixed through
// axle, swingarm and chain on the chassis side.
export function alignRearWheel(src: THREE.Group) {
  const tire = src.getObjectByName('Object_192')!;
  const front = src.getObjectByName('Object_185')!;
  const centerX = (mesh: THREE.Object3D) =>
    new THREE.Box3().setFromObject(mesh,true).getCenter(new THREE.Vector3()).x;
  const shift = centerX(front) - centerX(tire);
  for (const id of [192,194,196,198,200,206]) {
    const mesh = src.getObjectByName('Object_'+id)!;
    const position = mesh.getWorldPosition(new THREE.Vector3());
    position.x += shift;
    mesh.position.copy(mesh.parent!.worldToLocal(position));
  }
  // Pitch the complete assembly by the difference between the two contact
  // heights, preserving the fork and axle relationships.
  const bounds = (mesh: THREE.Object3D) => new THREE.Box3().setFromObject(mesh,true);
  const rearPatch = bounds(tire), frontPatch = bounds(front);
  const wheelbase = frontPatch.getCenter(new THREE.Vector3()).z - rearPatch.getCenter(new THREE.Vector3()).z;
  src.rotateOnWorldAxis(new THREE.Vector3(1,0,0),Math.atan2(frontPatch.min.y-rearPatch.min.y,wheelbase));
  src.updateMatrixWorld(true);
  src.position.y -= Math.min(bounds(tire).min.y,bounds(front).min.y);
  src.updateMatrixWorld(true);
}

export const optics = {
  // dispersion = 20 / Abbe number: soda-lime glass V≈58, polycarbonate V≈30.
  car: {ior:1.52, thickness:0.005, dispersion:20/58, label:'Glass'},
  bike: {ior:1.586, thickness:0.003, dispersion:20/30, label:'Polycarbonate'}
};

export function configureGlass(mesh: THREE.Mesh, glass: THREE.MeshPhysicalMaterial, id: 'car'|'bike') {
  const spec = optics[id];
  glass.ior = spec.ior;
  glass.dispersion = spec.dispersion;
  glass.metalness = 0;
  glass.roughness = 0.045;
  glass.transmission = 1;
  glass.opacity = 1;
  glass.transparent = false;
  glass.side = THREE.DoubleSide;
  glass.forceSinglePass = true;
  glass.depthWrite = false;
  glass.color.set(0xffffff);
  glass.thickness = spec.thickness / mesh.getWorldScale(new THREE.Vector3()).length() * Math.sqrt(3);
  glass.attenuationDistance = spec.thickness;
  mesh.castShadow = false;
}
