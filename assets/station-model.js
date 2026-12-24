// Texts in the language of the page (assets/i18n.js). The checks in site/tests load this file without that script.
const { t } = globalThis.siteI18n ?? {
  t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, name) => values[name]),
};

export function stationControls(record, palette, meshes) {
  const materials = {}, groups = new Map();
  for (const [name, mesh] of meshes) {
    const key = mesh.material.name.replace(/_t$/, '');
    const { label } = palette[key];
    const rgb = mesh.material.color.clone().convertLinearToSRGB().toArray();
    materials[key] = { label, color: rgb };
    const fixture = /__(slot\d+_)?cad_/.test(name);
    const id = (fixture ? t('Vorrichtung') : t('Ausstattung')) + ' · ' + label;
    if (!groups.has(id)) groups.set(id, { name: id, label: id, color: rgb, members: [] });
    groups.get(id).members.push(name);
    mesh.userData.fixture = fixture;
  }
  return { ...record, materials, parts: [...groups.values()] };
}

// Keep the fixture intact even if it is entirely in front of the mid-plane.
export function applyStationView(mesh, depthMm, exploded, section, clip) {
  const { fixture, assembledZ } = mesh.userData;
  mesh.position.z = assembledZ + (fixture && exploded ? depthMm / 1000 : 0);
  mesh.material.clippingPlanes = section && !fixture ? [clip] : [];
}
