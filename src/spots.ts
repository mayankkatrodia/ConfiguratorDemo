// Clickable points that sit on the vehicle: each door, the headlights and the brake lights.
import * as THREE from 'three/webgpu';

export type Spot = {
  kind: 'door' | 'front' | 'rear';
  door: number;
  /** Seen from the driver's seat instead of from outside. */
  inside: boolean;
  /** Position and outward direction are relative to this node, so a door's point swings with it. */
  node: THREE.Object3D; at: THREE.Vector3; out: THREE.Vector3;
};

export function findSpots(root: THREE.Object3D, doors: THREE.Object3D[]): Spot[] {
  const spots: Spot[] = [];
  root.updateWorldMatrix(true, true);
  const add = (kind: Spot['kind'], node: THREE.Object3D, at: THREE.Vector3, out: THREE.Vector3, door = -1, inside = false) => {
    const turn = node.getWorldQuaternion(new THREE.Quaternion()).invert();
    spots.push({ kind, door, inside, node, at: node.worldToLocal(at.clone()), out: out.normalize().applyQuaternion(turn) });
  };

  const p = new THREE.Vector3();
  for (const [kind, lamp, facing] of [['front', 'dipped', 1], ['rear', 'tail', -1]] as const) {
    const sides = [1, -1].map(side => {
      const box = new THREE.Box3();
      root.traverse(o => {
        if (!(o as THREE.Mesh).isMesh || (o.name !== lamp && o.userData.lamp !== lamp)) return;
        const position = (o as THREE.Mesh).geometry.attributes.position;
        for (let i = 0; i < position.count; i++) if (p.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld).x * side >= 0) box.expandByPoint(p);
      });
      return { side, box, center: box.getCenter(new THREE.Vector3()) };
    }).filter(s => !s.box.isEmpty());
    // A motorcycle's lamps sit so close together that one point serves both.
    if (sides[0]?.center.x < 0.15) add(kind, root, sides[0].center.setX(0), new THREE.Vector3(0, 0.1, facing));
    else for (const s of sides) add(kind, root, s.center, new THREE.Vector3(s.side * 0.35, 0.1, facing));
  }

  const ray = new THREE.Raycaster();
  doors.forEach((node, door) => {
    const side = Math.sign(new THREE.Box3().setFromObject(node).getCenter(p).x);
    // Outside by the rear edge, where a handle is; inside on the armrest, within the driver's view.
    for (const [inside, from, y, z] of [[false, 3, 0.64, -0.4], [true, 0, 0.72, 0.3]] as const) {
      const away = new THREE.Vector3(inside ? -side : side, 0, 0);
      ray.set(new THREE.Vector3(side * from, y, z), away.clone().negate());
      const hit = ray.intersectObject(node, true)[0];
      if (hit) add('door', node, hit.point, away, door, inside);
    }
  });
  return spots;
}

const at = new THREE.Vector3(), out = new THREE.Vector3(), view = new THREE.Vector3(), turn = new THREE.Quaternion();
/** Moves each button over its point, and hides it when that side of the vehicle faces away. */
export function placeSpots(spots: Spot[], buttons: ArrayLike<Element>, camera: THREE.PerspectiveCamera, inside: boolean, width: number, height: number) {
  spots.forEach((s, i) => {
    const button = buttons[i] as HTMLElement;
    s.node.localToWorld(at.copy(s.at));
    out.copy(s.out).applyQuaternion(s.node.getWorldQuaternion(turn));
    const facing = out.dot(view.copy(camera.position).sub(at).normalize());
    const ahead = view.copy(at).applyMatrix4(camera.matrixWorldInverse).z < 0;
    at.project(camera);
    button.hidden = s.inside !== inside || facing < 0.2 || !ahead || Math.abs(at.x) > 0.97 || Math.abs(at.y) > 0.95;
    button.style.transform = `translate(${((at.x + 1) / 2 * width).toFixed(1)}px,${((1 - at.y) / 2 * height).toFixed(1)}px)`;
  });
}
