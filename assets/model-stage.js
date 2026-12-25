// Texts and numbers in the language of the page (assets/i18n.js). The checks in site/tests load this file without that script.
const { t, number } = globalThis.siteI18n ?? {
  t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, name) => values[name]),
  number: (value, options) => new Intl.NumberFormat([], options).format(value),
};
const byId = id => document.getElementById(id);
const hero = byId('hero-canvas');
const canvas = hero || byId('viewer-canvas');
const systemMotion = matchMedia('(prefers-reduced-motion: reduce)');

// Labels for the CAD exporters' material names (including the colour keys
// used by the quadruped). Component masses are not available for these groups.
export const robotLabels = {
  petg_dark: t('PETG dunkel'), steel: t('Stahl'), actuator_housing: t('Aktuatorgehäuse'),
  screws: t('Schrauben'), pcb: t('Platine'), cores: t('Leitungen'), aluminium: t('Aluminium'),
  petg_frame: t('Tragstruktur'), gripper: t('Greifer'), hub: t('Mittelplatte'),
  fc_mount: t('Platinenhalter'), battery_tray: t('Akkuschale'), fc: t('Flugsteuerung'),
  battery: t('Akku'), receiver: t('Empfänger'), battery_strap: t('Akkugurt'),
  foot: t('Landefüße'), arm: t('Arme'), motor: t('Motoren'), prop_adapter: t('Propelleraufnahme'),
  esc: t('Regler'), converter: t('Wandler'), shell: t('Gehäuse'), teal: t('Türkis'),
  shell_accent: t('Akzentschale'), structure: t('Tragwerk'), actuator: t('Antriebe'), light: t('Licht'), rubber: t('Gummi'), signal: t('Not-Halt'),
  Metall: t('Metall'), Elektronik: t('Elektronik'), Akkupack: t('Akkupack'), Baugruppe: t('Baugruppe'),
  fasteners: t('Befestigungen'),
  metal: t('Metall'), amber: t('Orange'), glass: t('Glas'),
  '#20374a': t('Gehäuse'), '#bccad3': t('Stahl'), '#415a70': t('Gelenke'),
  '#ef9442': t('Antriebe'), '#dde7ea': t('Deck'), '#3aa99e': t('Beine'),
  '#172430': t('Füße'), '#f5b04a': t('Akku'), '#317471': t('Platine'), '#d8ae68': t('Einsätze'),
};

function mass(value) {
  const digits = { maximumFractionDigits: 1 };
  return value >= 1000 ? number(value / 1000, digits) + ' kg' : number(value, digits) + ' g';
}

// The generator names most parts of data/models.json in German (PART_LABELS in site/build_site.py). For all others it only
// turns the English CAD name into words („Motor shell“). They get their names here, by the CAD name without its numbers and
// with the terms of the parts list of the actuator.
const PARTS = {
  motor_shell: () => t('Motorhülse'), motor_end_plate: () => t('Stirnplatte Motorseite'),
  motor_screw: n => t('Motorschraube {n}', { n }), motor_nut: n => t('Motormutter {n}', { n }),
  upper_pin_guide: () => t('Oberer Stiftträger'), ring_shim: n => t('Passscheibe {n}', { n }),
  tie_rod: n => t('Zugstange {n}', { n }), tie_nut_motor: n => t('Zugstangenmutter {n}, Motorseite', { n }),
  tie_nut_output: n => t('Zugstangenmutter {n}, Abtriebsseite', { n }),
  eccentric_cam: () => t('Exzenternocken'), cam_retainer: () => t('Senkschraube am Nocken'), cam_thrust_plate: () => t('Anlaufscheibe am Nocken'),
  disc_bushing: (disc, n) => t('Gleitbuchse {n} in Zykloidscheibe {disc}', { disc, n }),
  output_bearing: () => t('Abtriebslager'), output_hub: () => t('Abtriebsnabe'), output_circlip: () => t('Sicherungsring am Abtrieb'),
  output_nut: n => t('Abtriebsmutter {n}', { n }),
  // Revision v0.8 (components/aktuator-zykloid/PRD.md)
  carrier_plate: () => t('Trägerscheibe'), carrier_bearing: () => t('Trägerlager'), carrier_screw: n => t('Senkschraube {n} an der Trägerscheibe', { n }),
  cam_bearing: n => t('Nadellager {n}', { n }), cam_end_bearing: () => t('Wellenlager'), output_screw: n => t('Linsenkopfschraube {n} am Abtrieb', { n }),
  input_spacer_outer: () => t('Abstandsring außen'), input_spacer_inner: () => t('Abstandsring innen'),
};
// Groups of a robot carry the name of their material in the GLB if assets/robot-model.js has no label for it.
const GROUPS = {
  Akkupack: t('Akkupack'), Baugruppe: t('Baugruppe'), Elastomer: t('Elastomer'), Elektronik: t('Elektronik'), Metall: t('Metall'),
};

export function partLabel({ name, label }) {
  const [, family, numbers] = /^(.*?)((?:_\d+)*)$/.exec(name);
  if (Object.hasOwn(PARTS, family)) return PARTS[family](...numbers.split('_').slice(1));
  return Object.hasOwn(GROUPS, label) ? GROUPS[label] : t(label);
}

function swatch(color) {
  const item = document.createElement('span');
  item.className = 'legend-swatch';
  item.setAttribute('aria-hidden', 'true');
  item.style.backgroundColor = 'rgb(' + color.map(c => Math.round(c * 255)).join(' ') + ')';
  return item;
}

function status(message) {
  const output = byId('stage-status');
  if (output) {
    output.textContent = message;
    output.hidden = !message;
  }
}

function highlightPart(mesh, active) {
  mesh.material.emissive.setHex(active ? 0xffae56 : 0x000000);
  mesh.material.emissiveIntensity = active ? 0.42 : 0;
}

function showControls(model, meshes, redraw) {
  const grouped = model.station || model.robot;
  if (grouped) {
    const axes = model.robot ? 'X × Z × Y' : t('B × T × H');
    byId('model-info').textContent = t('{size} mm ({axes}) · {n} Teile', { size: model.size_mm.join(' × '), axes, n: model.nodes });
  } else {
    const [diameter, , depth] = model.bbox_mm.max.map((v, i) => Math.round(v - model.bbox_mm.min[i]));
    byId('model-info').textContent = t('Ø {diameter} × {depth} mm · {n} Teile · Masse ≈ {mass}',
      { diameter: String(diameter), depth: String(depth), n: model.parts.length, mass: mass(Math.round(model.total_mass_g)) });
  }
  byId('btn-section').textContent = model.station ? t('Ausstattung schneiden') : t('Schnitt');
  byId('legend-title').textContent = grouped ? t('Farbgruppen') : t('Materialien');
  byId('btn-explode').textContent = model.station ? t('Vorrichtung vorziehen') : t('Explosion');
  byId('material-legend').replaceChildren(...Object.values(model.materials).map(group => {
    const item = document.createElement('div');
    item.className = 'legend-item';
    const name = document.createElement('span');
    name.textContent = GROUPS[group.label] ?? t(group.label);
    item.append(swatch(group.color), name);
    return item;
  }));
  byId('parts-list').replaceChildren(...model.parts.map(part => {
    const title = partLabel(part);
    const targets = (part.members || [part.name]).map(name => meshes.get(name));
    const item = document.createElement('li');
    item.dataset.part = part.name;
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.className = 'part-checkbox';
    checkbox.type = 'checkbox';
    checkbox.checked = targets.every(mesh => mesh.visible);
    checkbox.setAttribute('aria-label', t('{part} anzeigen', { part: title }));
    checkbox.addEventListener('change', () => {
      for (const mesh of targets) mesh.visible = checkbox.checked;
      redraw();
    });
    const name = document.createElement('span');
    name.className = 'part-label';
    name.textContent = title;
    const weight = document.createElement('span');
    weight.className = 'part-mass';
    weight.textContent = grouped ? `× ${targets.length}` : mass(part.mass_g);
    label.append(checkbox, swatch(part.color), name, weight);
    item.append(label);
    const mark = active => { targets.forEach(mesh => highlightPart(mesh, active)); redraw(); };
    item.addEventListener('mouseenter', () => mark(true));
    item.addEventListener('mouseleave', () => mark(item.matches(':focus-within')));
    item.addEventListener('focusin', () => mark(true));
    item.addEventListener('focusout', () => mark(item.matches(':hover')));
    return item;
  }));
}

function releaseModel(model) {
  model.traverse(object => {
    if (object.isMesh) {
      object.geometry.dispose();
      object.material.dispose();
    }
  });
}

async function start() {
  // Keep the entire 3D dependency graph, WebGL context and catalogue off the first screen.
  if (hero) await new Promise(resolve => {
    const near = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        near.disconnect();
        resolve();
      }
    }, {rootMargin: '400px'});
    near.observe(canvas);
  });
  const [THREE, { OrbitControls }, { GLTFLoader }, { RoomEnvironment }, { stageInput },
    { robotControls }, { stationControls, applyStationView }, response] = await Promise.all([
    import('three'),
    import('three/addons/controls/OrbitControls.js'),
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/environments/RoomEnvironment.js'),
    import('./stage-controls.js'),
    import('./robot-model.js'),
    import('./station-model.js'),
    fetch('data/models.json'),
  ]);
  if (!response.ok) throw new Error(t('Modellkatalog fehlt.'));
  const models = await response.json();
  let palette;
  if (!hero) {
    const catalog = await (await fetch('models/stations/manifest.json')).json();
    palette = catalog.materials;
    const robots = await (await fetch('data/robots.json')).json();
    for (const robot of robots) {
      if (robot.model) models[robot.model] = { ...robot, robot: true };
    }
    for (const [id, record] of Object.entries(catalog.stations)) {
      models[id] = { ...record, station: true, glb: 'models/stations/' + record.glb };
    }
  }
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.localClippingEnabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.10;

  const scene = new THREE.Scene();
  const environment = new RoomEnvironment();
  const generator = new THREE.PMREMGenerator(renderer);
  const studio = generator.fromScene(environment, 0.04);
  scene.environment = studio.texture;
  scene.environmentIntensity = 0.75;
  generator.dispose();
  environment.dispose();
  scene.add(new THREE.HemisphereLight(0xfff4e3, 0x465964, 1.28));
  const key = new THREE.DirectionalLight(0xfff1de, 2.45);
  key.position.set(-2, 4, 3);
  const rim = new THREE.DirectionalLight(0xa6c8df, 1.65);
  rim.position.set(1, 2, -2);
  scene.add(key, rim);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001, 10);
  camera.position.set(0, 0, 1);
  const controls = new OrbitControls(camera, canvas);
  stageInput(controls, canvas);
  controls.enablePan = false;
  controls.enableZoom = !hero;
  controls.minZoom = 0.45;
  controls.maxZoom = 4;
  const loader = new GLTFLoader();
  const clock = new THREE.Clock();
  let assembly, model, modelId, meshes;
  let section = true, exploded = Boolean(hero);
  let autoRotate = Boolean(hero) && !systemMotion.matches;
  let visible = true, interacting = false, frame = 0, elapsed = 0, request = 0;

  const clip = new THREE.Plane();

  function render() {
    frame = 0;
    if (!assembly || !visible || document.hidden) return;
    const delta = Math.min(clock.getDelta(), 0.1);
    // Gently orbit back and forth so the longitudinal section remains in view.
    if (autoRotate && !interacting) {
      elapsed += delta;
      controls.autoRotate = true;
      controls.autoRotateSpeed = 0.64 * Math.cos(elapsed * 0.20);
      controls.update(delta);
      controls.autoRotate = false;
    }
    renderer.render(scene, camera);
    canvas.dataset.model = modelId;
    if (autoRotate && !interacting) redraw();
  }
  function redraw() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  function fit() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height || !assembly) return;
    renderer.setSize(width, height, false);
    assembly.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    // Project the actual vertices. Projecting an already rotated world AABB
    // overestimates this diagonal assembly and leaves large empty margins.
    const box = new THREE.Box3();
    const transform = new THREE.Matrix4();
    const vertex = new THREE.Vector3();
    for (const mesh of meshes.values()) {
      transform.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
      const points = mesh.geometry.attributes.position;
      for (let i = 0; i < points.count; ++i) {
        box.expandByPoint(vertex.fromBufferAttribute(points, i).applyMatrix4(transform));
      }
    }
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const aspect = width / height;
    const halfHeight = Math.max(size.y, size.x / aspect) * (hero ? 0.58 : 0.59);
    const halfWidth = halfHeight * aspect;
    camera.left = center.x - halfWidth;
    camera.right = center.x + halfWidth;
    camera.bottom = center.y - halfHeight;
    camera.top = center.y + halfHeight;
    camera.updateProjectionMatrix();
    redraw();
  }

  function applyView() {
    for (const mesh of meshes.values()) {
      if (model.robot) {
        mesh.position.copy(mesh.userData.home);
        if (exploded) mesh.position.add(mesh.userData.offset);
        mesh.material.clippingPlanes = section ? [clip] : [];
        continue;
      }
      if (model.station) {
        applyStationView(mesh, model.size_mm[1], exploded, section, clip);
        continue;
      }
      mesh.position.z = mesh.userData.assembledZ + (exploded ? mesh.userData.explosion : 0);
      if ('section_cap' in mesh.userData) {
        mesh.material.clippingPlanes = section ? [clip] : [];
        if (mesh.children.length) mesh.children[0].visible = section;
      }
    }
    byId('btn-section')?.setAttribute('aria-pressed', String(section));
    byId('btn-explode')?.setAttribute('aria-pressed', String(exploded));
    assembly.updateMatrixWorld(true);
    const center = new THREE.Box3().setFromObject(assembly, true).getCenter(new THREE.Vector3());
    camera.position.sub(controls.target).add(center);
    controls.target.copy(center);
    controls.update();
    fit();
  }

  function reset() {
    section = !model.station && !model.robot;
    exploded = Boolean(hero);
    elapsed = 0;
    camera.zoom = 1;
    if (model.robot) camera.position.set(...model.view).normalize().multiplyScalar(3);
    else if (model.station) camera.position.set(1.5, 1.2, 3);
    else camera.position.set(0, 0, 1);
    controls.target.set(0, 0, 0);
    controls.update();
    meshes.forEach(mesh => { mesh.visible = true; highlightPart(mesh, false); });
    applyView();
    if (!hero) showControls(model, meshes, redraw);
  }

  async function loadModel(id) {
    const serial = ++request;
    const data = models[id];
    if (!data) throw new Error(t('Baugruppe fehlt.'));
    delete canvas.dataset.model;
    status(t('Modell wird geladen …'));
    const { scene: next } = await loader.loadAsync(data.glb);
    if (serial !== request) { releaseModel(next); return; }
    const objects = new Map(), caps = [];
    next.traverse(object => {
      if (!object.isMesh || !object.material.isMeshStandardMaterial) return;
      const name = object.userData.name || object.name;
      objects.set(name, object);
      // GLTFLoader shares materials across identical parts. Every checkbox and
      // hover target must act on the named CAD solid alone.
      object.material = object.material.clone();
      if (!object.geometry.attributes.normal) object.material.flatShading = true;
      object.userData.assembledZ = object.position.z;
      const triangles = object.userData.section_cap;
      if (triangles?.length) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(triangles, 3));
        geometry.computeVertexNormals();
        const material = object.material.clone();
        material.side = THREE.DoubleSide;
        material.color.lerp(new THREE.Color(0xf1dec9), 0.24);
        material.roughness = 0.65;
        caps.push([object, new THREE.Mesh(geometry, material)]);
      }
    });
    const incomplete = data.station ? objects.size !== data.nodes :
      !data.robot && data.parts.some(part => !objects.has(part.name));
    if (!objects.size || incomplete) {
      throw new Error(t('Bauteil im GLB fehlt.'));
    }
    caps.forEach(([object, cap]) => object.add(cap));
    // Two versions of one robot are compared from the same side: the view of the visitor stays.
    const kept = model?.robot && data.robot && modelId.split('-')[0] === id.split('-')[0]
      ? { offset: camera.position.clone().sub(controls.target), zoom: camera.zoom, exploded } : null;
    if (assembly) { scene.remove(assembly); releaseModel(assembly); }
    modelId = id; model = data; meshes = objects; assembly = next;
    if (data.robot) {
      model = robotControls(data, assembly, meshes, clip, robotLabels);
    } else if (data.station) {
      model = stationControls(data, palette, meshes);
      clip.setComponents(0, 0, -1, 0);
    } else {
      const shaft = new THREE.Vector3(...data.view_axis).normalize();
      const cutNormal = new THREE.Vector3(0, 0, 1).projectOnPlane(shaft).normalize().negate();
      clip.set(cutNormal, 0);
      const orientation = new THREE.Matrix4().makeBasis(cutNormal.clone().cross(shaft), cutNormal, shaft);
      assembly.setRotationFromMatrix(orientation);
      const diameter = (data.bbox_mm.max[0] - data.bbox_mm.min[0]) / 1000;
      for (const part of data.parts) objects.get(part.name).userData.explosion = diameter * part.explosion;
    }
    scene.add(assembly);
    reset();
    if (kept) {
      exploded = kept.exploded;
      camera.zoom = kept.zoom;
      camera.position.copy(controls.target).add(kept.offset);
      applyView();
    }
    status('');
  }

  function motionState() {
    const control = byId('hero-motion');
    if (!control) return;
    control.setAttribute('aria-pressed', String(autoRotate));
    // The label names the function; aria-pressed carries the state (no contradictory announcement).
    control.title = autoRotate ? t('Drehung pausieren') : t('Drehung starten');
    redraw();
  }

  const fail = () => status(t('3D-Ansicht konnte nicht geladen werden. Bitte lade die Seite erneut.'));
  if (hero) {
    byId('hero-motion')?.addEventListener('click', () => { autoRotate = !autoRotate; motionState(); });
    systemMotion.addEventListener('change', event => { autoRotate = !event.matches; motionState(); });
    motionState();
  } else {
    byId('model-select').addEventListener('change', event => loadModel(event.target.value).catch(fail));
    byId('btn-section').addEventListener('click', () => { if (assembly) { section = !section; applyView(); } });
    byId('btn-explode').addEventListener('click', () => { if (assembly) { exploded = !exploded; applyView(); } });
    byId('btn-reset').addEventListener('click', () => { if (assembly) reset(); });
  }
  controls.addEventListener('start', () => { interacting = true; });
  controls.addEventListener('end', () => { interacting = false; redraw(); });
  controls.addEventListener('change', redraw);
  new ResizeObserver(fit).observe(canvas);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) redraw(); }).observe(canvas);
  document.addEventListener('visibilitychange', redraw);
  const query = new URLSearchParams(location.search).get('model');
  const first = hero ? '' : byId('model-select').value;       // the entry the page starts with
  const id = hero ? 'aktuator_s' : [query, first, 'aktuator_s'].find(key => Object.hasOwn(models, key));
  if (!hero) byId('model-select').value = id;
  await loadModel(id);
  if (hero) byId('hero-motion').disabled = false;
}

if (canvas) start().catch(() => {
  status(t('Diese 3D-Ansicht benötigt einen Browser mit WebGL 2 und die zugehörigen Modelldateien.'));
  if (byId('hero-motion')) byId('hero-motion').disabled = true;
});
