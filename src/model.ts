import * as THREE from 'three/webgpu';
import { texture, uniform, mix, smoothstep, fwidth, max } from 'three/tsl';

/**
 * Two-colour decals (white logo on red) with alpha-tested magnification (Green, Valve 2007): the bilinear
 * blend between the two colours is read as a coverage value and cut with an edge one screen pixel wide,
 * so the model's own low-resolution logo keeps crisp edges up close instead of smearing.
 * shortcut: assumes a red background (sampled from the bottom-left texel) and white ink; a multi-colour
 * decal would need a real multi-channel SDF.
 */
export function sharpDecal(old: THREE.MeshStandardMaterial) {
  const decal = new THREE.MeshPhysicalNodeMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(decal, old);
  const map = old.map!;
  const image = map.image as CanvasImageSource & { width: number; height: number };
  const canvas = new OffscreenCanvas(1, 1);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 2, image.height - 3, 1, 1, 0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  const ground = new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
  const background = uniform(ground), ink = uniform(new THREE.Color(1, 1, 1));
  // Green channel separates white ink from red ground best.
  const coverage = texture(map).g.sub(background.g).div(ink.g.sub(background.g)).clamp(0, 1);
  const edge = max(fwidth(coverage), 0.02).mul(0.75);
  decal.colorNode = mix(background, ink, smoothstep(edge.oneMinus().mul(0.5), edge.add(1).mul(0.5), coverage)).mul(uniform(decal.color));
  return decal;
}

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

// The M4's door pieces all pivot at the car's centre. Gather each side around a hinge just behind the front wing.
export function hangDoors(src: THREE.Group) {
  for (const [name,end,side] of [['DoorL','L',1],['DoorR','R',-1]] as const) {
    const door = new THREE.Group();
    door.name = name;
    door.position.copy(src.worldToLocal(new THREE.Vector3(side*0.85,0.6,0.79)));
    src.add(door);
    door.updateMatrixWorld(true);
    for (const part of ['door_F'+end,'doorpanel_F'+end,'doorglass_F'+end,'mirror_'+end]) door.attach(src.getObjectByName('M4xNME_'+part)!);
  }
}

// dispersion = 20 / Abbe number: soda-lime glass V≈58, polycarbonate V≈30.
const carGlass = {ior:1.52, thickness:0.005, dispersion:20/58, label:'Glass'};
export const optics = {
  car: carGlass, concept: carGlass,
  bike: {ior:1.586, thickness:0.003, dispersion:20/30, label:'Polycarbonate'}
};

export function configureGlass(mesh: THREE.Mesh, glass: THREE.MeshPhysicalMaterial, id: keyof typeof optics) {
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
