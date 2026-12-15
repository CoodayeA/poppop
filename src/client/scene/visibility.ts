import * as THREE from 'three';

const position = new THREE.Vector3();
const projected = new THREE.Vector3();

/** A conservative observation guard: the object itself, not its nearby landmark, must be visible. */
export function objectInView(object: THREE.Object3D, camera: THREE.Camera, maxDistance = 24): THREE.Vector3 | null {
  object.getWorldPosition(position);
  if (position.distanceTo(camera.position) > maxDistance) return null;
  projected.copy(position).project(camera);
  return Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1 && projected.z >= -1 && projected.z < 1 ? projected : null;
}

export function lineOfSightClear(target: THREE.Object3D, camera: THREE.Camera, occluders: THREE.Object3D[], raycaster: THREE.Raycaster): boolean {
  const origin = camera.getWorldPosition(new THREE.Vector3());
  const destination = target.getWorldPosition(new THREE.Vector3());
  const distance = origin.distanceTo(destination);
  raycaster.set(origin, destination.sub(origin).normalize());
  raycaster.near = 0;
  raycaster.far = Math.max(0, distance - 0.02);
  for (const hit of raycaster.intersectObjects(occluders, true)) {
    let object: THREE.Object3D | null = hit.object;
    let ignored = false;
    while (object) {
      if (object === target || !object.visible) { ignored = true; break; }
      object = object.parent;
    }
    if (ignored || !(hit.object instanceof THREE.Mesh)) continue;
    const material = Array.isArray(hit.object.material)
      ? hit.object.material[hit.face?.materialIndex ?? 0] : hit.object.material;
    if (material?.visible && (!material.transparent || material.opacity >= 0.9)) return false;
  }
  return true;
}
