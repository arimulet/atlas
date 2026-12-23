import * as THREE from "three";

// Removing an object from the scene does not free its GPU resources.
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (object instanceof THREE.Light) {
      object.dispose();
      return;
    }
    if (!(object instanceof THREE.Mesh)) return;

    object.geometry.dispose();
    const materials: THREE.Material[] = Array.isArray(object.material)
      ? object.material
      : [object.material];
    for (const material of materials) {
      if (material instanceof THREE.MeshStandardMaterial) {
        material.map?.dispose();
      }
      material.dispose();
    }
  });
}
