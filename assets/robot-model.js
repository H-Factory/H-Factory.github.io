import * as THREE from 'three';

export function robotControls(record, assembly, meshes, clip, labels) {
  const box = new THREE.Box3().setFromObject(assembly, true);
  const center = box.getCenter(new THREE.Vector3());
  clip.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 0, -Math.sign(record.view[2])), center);
  const groups = new Map();
  for (const [name, mesh] of meshes) {
    const key = mesh.material.name;
    const label = labels[key] || (key.includes('_') ? labels.fasteners : key);
    const color = mesh.material.color.clone().convertLinearToSRGB().toArray();
    if (!groups.has(label)) groups.set(label, { name: label, label, color, members: [] });
    groups.get(label).members.push(name);
    // Offset each solid radially in world space, then convert the displacement
    // to the joint's local frame. Never disassemble the joint hierarchy itself.
    const point = new THREE.Box3().setFromObject(mesh, true).getCenter(new THREE.Vector3());
    mesh.userData.home = mesh.position.clone();
    mesh.userData.offset = mesh.parent.worldToLocal(point)
      .sub(mesh.parent.worldToLocal(center.clone())).multiplyScalar(.45);
  }
  const size = box.getSize(new THREE.Vector3());
  return { ...record, robot: true, parts: [...groups.values()], materials: Object.fromEntries(groups),
    size_mm: [size.x, size.z, size.y].map(v => Math.round(v * 1000)), nodes: meshes.size };
}
