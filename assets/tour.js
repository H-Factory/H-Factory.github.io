// Rundgang: yard overview, container interiors on demand, product flow and robots.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { stageInput } from './stage-controls.js';
import { polyline, pointAt, partsInTransit, capacityOf, shiftClock } from './tour/flow.js';

// Texts and numbers in the language of the page (assets/i18n.js). The checks in site/tests load this file without that script.
const { t, number } = globalThis.siteI18n ?? {
  t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, name) => values[name]),
  number: (value, options) => new Intl.NumberFormat([], options).format(value),
};
const decimal = (value, digits) => number(value, {maximumFractionDigits: digits});
const byId = id => document.getElementById(id);
const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

// Fewer draw calls for the robot models: merge mesh siblings with the same
// parent and surface finish. Preserve base colours per vertex. Animated nodes, skinned meshes and meshes with children stay.
export function mergeStatic(root, animations) {
  const animated = new Set(animations.flatMap(clip => clip.tracks.map(track =>
    THREE.PropertyBinding.parseTrackName(track.name).nodeName)));
  const groups = new Map();
  root.traverse(node => {
    if (!node.isMesh || node.isSkinnedMesh || node.children.length || animated.has(node.name) ||
        Object.keys(node.geometry.morphAttributes).length || Array.isArray(node.material)) return;
    const m = node.material;
    if (!m.isMeshStandardMaterial || m.map || m.vertexColors || m.transparent ||
        m.emissive.getHex() || m.normalMap || m.metalnessMap || m.roughnessMap) return;
    const key = [node.parent.uuid, m.metalness, m.roughness, m.flatShading, m.side].join('/');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(node);
  });
  let merged = 0;
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    for (const mesh of meshes) mesh.updateMatrix();
    const geometry = mergeGeometries(meshes.map(m => {
      const part = m.geometry.clone().applyMatrix4(m.matrix);
      const colors = new Float32Array(part.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) m.material.color.toArray(colors, i);
      part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      return part;
    }), false);
    if (!geometry) continue;  // differing attribute sets: keep the meshes as they are
    const parent = meshes[0].parent;
    const material = meshes[0].material.clone();
    material.color.set(0xffffff);
    material.vertexColors = true;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = meshes[0].name + '_merged';
    for (const m of meshes) {
      parent.remove(m);
      m.geometry.dispose();
    }
    parent.add(mesh);
    merged += meshes.length - 1;
  }
  return merged;
}

// Information panel. Works without WebGL, so keyboard and screen reader users
// always get the container data even if the 3D stage fails.
function describe(data, id) {
  const cell = data.containers[id];
  const capacity = cell.capacity.length
    ? element('dl', {className: 'tour-capacity'}, ...cell.capacity.flatMap(row => [
      element('dt', {}, `${row.label} `, element('small', {}, row.scope)),
      element('dd', {}, element('strong', {}, decimal(row.value, 2)), ` ${row.unit}`,
        element('small', {}, t('Quelle: eigene Berechnung'))),
    ]))
    : element('p', {className: 'micro'}, t('Für diesen Container gibt es noch keine simulierte Stückzahl.'));
  const stations = cell.stations.length
    ? element('ol', {className: 'tour-stations'}, ...cell.stations.map(s =>
      element('li', {}, s.viewer ? element('a', {href: 'viewer.html?model=' + encodeURIComponent(s.id)}, s.title) : s.title)))
    : element('p', {className: 'micro'}, t('Dieser Container ist im 3D-Modell des Standorts noch leer.'));
  return [
    element('p', {className: 'eyebrow'}, t('Container {id}', {id})),
    element('h2', {id: 'tour-info-title', tabIndex: -1}, cell.title),
    element('p', {className: 'tour-purpose'}, cell.purpose),
    ...(cell.io ? [element('dl', {className: 'tour-io'},
      ...(cell.io.in.length ? [element('div', {}, element('dt', {}, t('Rohstoffe und eigene Teile')), element('dd', {}, cell.io.in.join(', ')))] : []),
      element('div', {}, element('dt', {}, t('Heraus')), element('dd', {}, cell.io.out)))] : []),
    element('h3', {}, t('Kapazität je Schicht')), capacity,
    element('h3', {}, t('Stationen ({n})', {n: cell.stations.length})), stations,
    ...(id === 'Z1' ? [element('p', {}, element('a', {href: 'twin.html', className: 'tour-live'}, t('Eine Schicht bei der Arbeit ansehen')))] : []),
    element('a', {href: cell.url, className: 'tour-doc'}, t('Beschreibung lesen')),
  ];
}

function describeYard(data) {
  const list = data.robots.length
    ? element('ul', {className: 'tour-robots'}, ...data.robots.map(r =>
      element('li', {}, element('a', {href: r.page || 'docs.html#' + r.doc_id}, `${r.id} · ${r.title}`),
        ...(r.version ? [` · v${r.version.version} · `, element('a', {href: r.viewer}, '3D')] : []))))
    : element('p', {className: 'micro'}, t('Noch kein Robotermodell exportiert. Die Modelle erscheinen nach dem Gesamt-Build automatisch.'));
  const last = data.flow.legs[data.flow.legs.length - 1];
  return [
    element('p', {className: 'eyebrow'}, t('Hof')),
    element('h2', {id: 'tour-info-title', tabIndex: -1}, t('Roboter im Hof')),
    element('p', {className: 'tour-purpose'},
      t('Hier enden die Wege der fertigen Produkte. Aus {cell} kommen {count} {part}e je Schicht.',
        {cell: last.from, count: decimal(last.per_shift, 2), part: last.part})),
    list,
  ];
}

function flowTable(flow) {
  const rows = flow.legs.map(leg => element('tr', {},
    element('th', {scope: 'row'}, element('span', {className: 'swatch', style: `background:${leg.color}`}), leg.part),
    element('td', {}, `${leg.from === 'IN' ? t('Tor West') : leg.from} → ${leg.to === 'HOF' ? t('Hof') : leg.to}`),
    element('td', {}, decimal(leg.per_shift, 2)),
    element('td', {}, t('{time} min', {time: decimal(leg.takt_min, 0)}))));
  return rows;
}

function start() {
  const data = JSON.parse(byId('tour-data').textContent);
  const order = Object.keys(data.containers);
  const panel = byId('tour-info'), list = byId('tour-list');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const canvas = byId('tour-canvas'), stage = byId('tour-stage');
  const status = byId('tour-status'), progress = byId('tour-progress'), loading = byId('tour-loading');
  const play = byId('tour-play'), clock = byId('tour-clock');
  byId('tour-flow-rows').replaceChildren(...flowTable(data.flow));
  let state = '', running = !reduced.matches;

  // ----------------------------------------------------------------- panel and keyboard
  const buttons = new Map([...list.querySelectorAll('button[data-cell]')].map(b => [b.dataset.cell, b]));
  function showInfo(id) {
    panel.replaceChildren(...(id === 'HOF' ? describeYard(data) : describe(data, id)));
    const nav = element('div', {className: 'tour-nav'});
    // The yard follows the last container in the row.
    const index = id === 'HOF' ? order.length : order.indexOf(id);
    const back = element('button', {type: 'button', id: 'tour-back'}, t('Übersicht (Esc)'));
    back.addEventListener('click', () => leave());
    nav.append(back);
    for (const [label, target] of [['←', order[index - 1]], ['→', order[index + 1]]]) {
      if (!target) continue;
      const jump = element('button', {type: 'button', className: 'tour-jump'},
        label === '←' ? `← ${target}` : `${target} →`);
      jump.setAttribute('aria-label', t('Weiter zu Container {id}', {id: target}));
      jump.addEventListener('click', () => enter(target));
      nav.append(jump);
    }
    panel.append(nav);
    panel.hidden = false;
    list.closest('nav').hidden = true;
  }
  function hideInfo() {
    panel.hidden = true;
    list.closest('nav').hidden = false;
  }
  for (const [id, button] of buttons) {
    button.addEventListener('click', () => enter(id));
    button.addEventListener('focus', () => highlight(id));
    button.addEventListener('blur', () => highlight(''));
    button.addEventListener('mouseenter', () => highlight(id));
    button.addEventListener('mouseleave', () => highlight(''));
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && state) {
      event.preventDefault();
      leave();
    }
  });

  // ----------------------------------------------------------------- 3D stage
  let renderer, yard;
  try {
    renderer = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
  } catch (error) {
    loading.hidden = false;
    progress.hidden = true;
    status.textContent = t('Die 3D-Ansicht benötigt WebGL. Die Containerdaten stehen in der Liste bereit.');
    stage.classList.add('no-webgl');
    return {enter, leave};
  }
  const mobile = matchMedia('(max-width: 700px)').matches;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.5 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const air = getComputedStyle(document.documentElement).getPropertyValue('--c-studio-stage').trim();
  scene.background = new THREE.Color(air);
  scene.fog = new THREE.Fog(air, 140, 260);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight(0xf8f4ea, 0x6c7c86, 1.2));
  const sun = new THREE.DirectionalLight(0xfff1dc, 1.8);
  sun.position.set(-30, 60, 40);
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({color: 0xc5ccc8, roughness: 1}));
  const [low, high] = data.bounds;
  ground.rotation.x = -Math.PI / 2;
  ground.scale.set((high[0] - low[0]) + 60, (low[2] - high[2]) + 60, 1);
  ground.position.set((high[0] + low[0]) / 2, -0.01, (high[2] + low[2]) / 2);
  scene.add(ground);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 600);
  const controls = new OrbitControls(camera, canvas);
  stageInput(controls, canvas, {busy: () => Boolean(flight)});
  controls.enableDamping = false;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 2;
  controls.maxDistance = 220;
  controls.screenSpacePanning = false;
  const loader = new GLTFLoader();
  const labels = byId('tour-labels');
  let flight = null, frame = null, last = 0, simTime = 0, userMoved = false;
  const containers = new Map(), interiors = new Map(), tags = new Map(), mixers = [];
  const fps = {frames: 0, total: 0, since: performance.now(), value: 0};

  const home = new THREE.Box3().setFromPoints([new THREE.Vector3(...low), new THREE.Vector3(...high)]);
  home.min.y = 0;
  home.max.y = 3;

  // Distance at which all eight box corners fit both field-of-view angles.
  function view(box, direction) {
    const dir = direction.clone().normalize();
    const center = box.getCenter(new THREE.Vector3());
    const right = new THREE.Vector3().crossVectors(camera.up, dir).normalize();
    const up = new THREE.Vector3().crossVectors(dir, right).normalize();
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * .94, tanH = tanV * camera.aspect;
    let distance = 0;
    const q = new THREE.Vector3();
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      q.set(x, y, z).sub(center);
      const depth = q.dot(dir);
      distance = Math.max(distance, Math.abs(q.dot(right)) / tanH + depth, Math.abs(q.dot(up)) / tanV + depth);
    }
    return {target: center, position: center.clone().addScaledVector(dir, distance)};
  }
  // Landscape: from the south over the doors. Portrait: along the yard from the east.
  const overview = () => view(home, camera.aspect >= 1 ? new THREE.Vector3(0.05, 0.8, 1) : new THREE.Vector3(1, 1.05, 0.42));

  function fly(goal) {
    if (reduced.matches) {
      camera.position.copy(goal.position);
      controls.target.copy(goal.target);
      controls.enabled = true;
      controls.update();
      flight = null;
      redraw();
      return;
    }
    flight = {from: camera.position.clone(), to: goal.position, fromTarget: controls.target.clone(),
      toTarget: goal.target, start: performance.now(), duration: 1100};
    controls.enabled = false;
    redraw();
  }

  function highlight(id) {
    if (!yard) return;
    for (const [key, tag] of tags) tag.classList.toggle('active', key === id);
    for (const [key, group] of containers) {
      group.traverse(node => {
        if (node.isMesh && node.userData.layer === 'roof') node.material = key === id ? node.userData.glow : node.userData.base;
      });
    }
    redraw();
  }

  function setOpen(id, open) {
    const group = containers.get(id);
    if (!group) return;
    group.traverse(node => {
      if (node.isMesh && ['walls', 'roof'].includes(node.userData.layer)) node.visible = !open;
    });
  }

  async function interior(id) {
    const cell = data.containers[id];
    if (!cell.glb) return null;
    if (!interiors.has(id)) {
      interiors.set(id, loader.loadAsync(cell.glb).then(({scene: model}) => {
        model.name = 'interior_' + id;
        scene.add(model);
        return model;
      }));
    }
    return interiors.get(id);
  }

  // Look north across the row. The Z4 exit route also frames an empty yard.
  function yardView() {
    const route = data.flow.legs.at(-1).points;
    const center = new THREE.Vector3(...data.hof);
    const dir = new THREE.Vector3(camera.aspect < 1 ? -.13 : -.015,
      THREE.MathUtils.clamp(.66 / camera.aspect, .38, .78), 1).normalize();
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const row = new THREE.Box3().setFromPoints(route.map(p => new THREE.Vector3(...p)));
    for (const robot of data.robots) {
      const [x, y, z] = robot.position;
      const [w, h, d] = robot.size_m;
      const halfWidth = (robot.yaw_deg ? d : w) / 2;
      const halfDepth = (robot.yaw_deg ? w : d) / 2;
      row.expandByPoint(new THREE.Vector3(x - halfWidth, y, z - halfDepth));
      row.expandByPoint(new THREE.Vector3(x + halfWidth, y + h, z + halfDepth));
    }
    const halfWidth = Math.max(row.max.x - center.x, center.x - row.min.x);
    const depth = row.max.z - row.min.z;
    // Keep room above for tags and below for the clock, even on a wide stage.
    const distance = Math.max(halfWidth / (.94 * tan * camera.aspect) + row.max.y * dir.y,
      depth * Math.max(.5, dir.y * 1.3), row.max.y / tan);
    center.z = row.max.z;
    center.y = distance * tan * .54 / dir.z;
    return {target: center, position: center.clone().addScaledVector(dir, distance)};
  }

  // On a phone the list and the details stand below the model: opening a container brings the model back.
  function showStage() {
    const {top} = stage.getBoundingClientRect();
    if (top < 0 || top > innerHeight / 2) stage.scrollIntoView({block: 'start'});
  }

  async function enter(id) {
    showStage();
    if (!yard) {
      state = id;
      showInfo(id);
      byId('tour-info-title')?.focus({preventScroll: true});
      return;
    }
    if (state && state !== id && state !== 'HOF') close(state);
    loading.hidden = true;
    state = id;
    userMoved = false;
    history.replaceState(null, '', '#' + id);
    showInfo(id);
    canvas.dataset.state = id;
    for (const tag of tags.values()) tag.hidden = true;
    if (id === 'HOF') {
      fly(yardView());
      if (robots.length < data.robots.length) {
        status.textContent = t('Roboter werden geladen …');
        loading.hidden = false;
        progress.removeAttribute('value');
        await requestRobots();
        if (state === 'HOF') loading.hidden = true;
      }
    } else {
      setOpen(id, true);
      const group = containers.get(id);
      const box = new THREE.Box3().setFromObject(group);
      // Steep view from the south-east: the open container is not hidden by its neighbours.
      fly(view(box, new THREE.Vector3(0.35, 1.9, 0.6)));
      byId('tour-info-title')?.focus({preventScroll: true});
      if (data.containers[id].glb) {
        status.textContent = t('Innenausbau {id} wird geladen …', {id});
        loading.hidden = false;
        progress.removeAttribute('value');
        try {
          const model = await interior(id);
          if (state === id && model) {
            model.visible = true;
            placeStationTags(id);
            loading.hidden = true;
          }
        } catch (error) {
          if (state === id) status.textContent = t('Innenausbau {id} konnte nicht geladen werden.', {id});
        }
      }
    }
    if (state === id) byId('tour-info-title')?.focus({preventScroll: true});
    redraw();
  }

  function close(id) {
    setOpen(id, false);
    const model = interiors.get(id);
    model?.then(m => { if (m && state !== id) m.visible = false; redraw(); });
    for (const tag of labels.querySelectorAll('.station-tag')) tag.remove();
    stationTags.length = 0;
  }

  function leave() {
    const previous = state;
    if (!previous) return;
    if (!yard) {
      state = '';
      hideInfo();
      buttons.get(previous)?.focus({preventScroll: true});
      return;
    }
    if (previous !== 'HOF') close(previous);
    userMoved = false;
    state = '';
    canvas.dataset.state = 'overview';
    history.replaceState(null, '', location.pathname + location.search);
    hideInfo();
    loading.hidden = true;
    for (const tag of tags.values()) tag.hidden = false;
    fly(overview());
    buttons.get(previous)?.focus({preventScroll: true});
  }

  const stationTags = [];
  function placeStationTags(id) {
    stationTags.length = 0;
    for (const station of data.containers[id].stations) {
      const tag = element('span', {className: 'station-tag'}, station.title);
      tag.title = station.title;
      tag.dataset.station = station.id;
      if (mobile) tag.textContent = String(stationTags.length + 1);
      labels.append(tag);
      stationTags.push([new THREE.Vector3(...station.anchor).add(new THREE.Vector3(0, .35, 0)), tag]);
    }
    redraw();
  }

  // ----------------------------------------------------------------- product flow
  const legs = data.flow.legs.map(leg => {
    const line = polyline(leg.points);
    const geometry = new THREE.BoxGeometry(...data.flow.part_m.map((v, i) => i === 1 ? data.flow.part_m[2] : i === 2 ? data.flow.part_m[1] : v));
    const material = new THREE.MeshStandardMaterial({color: leg.color, roughness: .45, emissive: leg.color, emissiveIntensity: .25});
    const mesh = new THREE.InstancedMesh(geometry, material, capacityOf(leg, data.flow));
    mesh.name = 'flow_' + leg.part;
    mesh.frustumCulled = false;
    const path = new THREE.Line(new THREE.BufferGeometry().setFromPoints(leg.points.map(p => new THREE.Vector3(p[0], 0.03, p[2]))),
      new THREE.LineBasicMaterial({color: leg.color}));
    scene.add(mesh, path);
    return {leg, line, mesh};
  });
  // The CAD arrows follow the eastbound lane. Mark the final turn off it into the yard.
  const delivery = legs.at(-1).leg;
  const [turn, end] = delivery.points.slice(-2).map(p => new THREE.Vector3(...p));
  const arrow = new THREE.Shape();
  arrow.moveTo(-.5, 0);
  arrow.lineTo(0, -.5);
  arrow.lineTo(.5, 0);
  arrow.lineTo(.18, 0);
  arrow.lineTo(.18, .5);
  arrow.lineTo(-.18, .5);
  arrow.lineTo(-.18, 0);
  arrow.closePath();
  const arrival = new THREE.Mesh(new THREE.ShapeGeometry(arrow).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({color: delivery.color, toneMapped: false}));
  arrival.name = 'yard_arrival';
  arrival.position.lerpVectors(turn, end, .4);
  arrival.position.y = .035;
  arrival.scale.setScalar(data.flow.part_m[0] * 1.5);
  arrival.rotation.y = Math.atan2(end.x - turn.x, end.z - turn.z);
  scene.add(arrival);
  const dummy = new THREE.Object3D();
  function updateFlow() {
    // Real Eurobox size up close; enlarged as a symbol in the overview so the parts stay visible.
    const symbol = THREE.MathUtils.clamp(camera.position.distanceTo(controls.target) / 30, 1, 3);
    for (const {leg, line, mesh} of legs) {
      const parts = partsInTransit(leg, simTime, data.flow);
      parts.forEach(({s}, i) => {
        const {position, heading} = pointAt(line, s);
        const edge = Math.min(s, leg.length_m - s);
        dummy.position.fromArray(position);
        dummy.rotation.set(0, heading, 0);
        dummy.scale.setScalar(Math.min(1, 0.25 + edge / 1.2) * symbol);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.count = parts.length;
      mesh.instanceMatrix.needsUpdate = true;
    }
    const {shift, label} = shiftClock(simTime, data.flow.shift_min);
    clock.textContent = t('Schicht {n} · {time}', {n: shift, time: label});
  }
  function setRunning(value) {
    running = value;
    play.setAttribute('aria-pressed', String(running));
    play.textContent = running ? t('Pause') : t('Abspielen');
    last = 0;
    redraw();
  }
  play.addEventListener('click', () => setRunning(!running));
  reduced.addEventListener('change', () => {
    if (flight && reduced.matches) fly({position: flight.to, target: flight.toTarget});
    setRunning(!reduced.matches);
  });

  // ----------------------------------------------------------------- robots
  // Phones fetch the robot models only when the visitor goes to the yard.
  const robots = [], fences = [];
  let robotRequest = null;
  const requestRobots = () => robotRequest ??= loadRobots();
  async function loadRobots() {
    for (const record of data.robots) {
      try {
        const gltf = await loader.loadAsync(record.lod);
        const model = gltf.scene;
        mergeStatic(model, gltf.animations);
        model.rotation.y = THREE.MathUtils.degToRad(record.yaw_deg);
        const box = new THREE.Box3().setFromObject(model);
        const center = box.getCenter(new THREE.Vector3());
        model.position.set(record.position[0] - center.x, record.position[1] - box.min.y, record.position[2] - center.z);
        model.name = 'robot_' + record.id;
        scene.add(model);
        robots.push(model);
        if (gltf.animations.length) {
          const mixer = new THREE.AnimationMixer(model);
          mixer.clipAction(gltf.animations[0]).play();
          mixers.push(mixer);
        }
        const tag = element('span', {className: 'robot-tag'}, record.id);
        tag.title = record.title + (record.version ? ` v${record.version.version}` : '');
        labels.append(tag);
        robotTags.push([new THREE.Vector3(record.position[0], box.max.y - box.min.y + .20, record.position[2]), tag]);
        redraw();
      } catch (error) {
        console.warn(t('Robotermodell nicht geladen'), record.lod, error);
      }
    }
  }
  const robotTags = [];
  const hofAnchor = new THREE.Vector3(...data.hof).add(new THREE.Vector3(0, 1.8, 0));
  const hofCenter = new THREE.Vector3(...data.hof), robotRange = 45;
  const yardTag = element('button', {type: 'button', className: 'container-tag yard-tag', tabIndex: -1}, t('Hof'));
  yardTag.setAttribute('aria-hidden', 'true');
  yardTag.title = t('Roboter im Hof');
  yardTag.addEventListener('click', () => enter('HOF'));
  labels.append(yardTag);

  // ----------------------------------------------------------------- render loop
  const projected = new THREE.Vector3();
  function screen(point) {
    projected.copy(point).project(camera);
    return [(projected.x + 1) / 2 * canvas.clientWidth, (1 - projected.y) / 2 * canvas.clientHeight, projected.z];
  }
  // Tags that would cover an earlier tag stay hidden (rows seen end-on on phones).
  function place(anchor, tag, occupied = null) {
    const [x, y, z] = screen(anchor);
    let visible = z < 1 && x > 0 && y > 0 && x < canvas.clientWidth && y < canvas.clientHeight;
    if (visible && occupied) {
      visible = !occupied.some(([a, b]) => Math.abs(a - x) < 36 && Math.abs(b - y) < 26);
      if (visible) occupied.push([x, y]);
    }
    tag.style.visibility = visible ? '' : 'hidden';
    tag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  }

  function render(now) {
    frame = null;
    const delta = last ? Math.min((now - last) / 1000, .25) : 0;
    last = now;
    if (flight) {
      const k = Math.min((now - flight.start) / flight.duration, 1);
      const e = ease(k);
      camera.position.lerpVectors(flight.from, flight.to, e);
      controls.target.lerpVectors(flight.fromTarget, flight.toTarget, e);
      if (k === 1) {
        flight = null;
        controls.enabled = true;
      }
      controls.update();
    }
    // Cut away the perimeter fence when looking in from outside the site.
    for (const fence of fences) fence.visible = state !== 'HOF';
    arrival.visible = state === 'HOF';
    const near = camera.position.distanceTo(hofCenter) < robotRange;
    for (const robot of robots) robot.visible = near;
    if (running) {
      simTime += delta * data.flow.minutes_per_second;
      if (near) for (const mixer of mixers) mixer.update(delta);
    }
    updateFlow();
    renderer.render(scene, camera);
    const occupied = [];
    for (const [id, tag] of tags) {
      const {anchor, roof} = containers.get(id).userData;
      place(anchor, tag, occupied);
      // Screen position of the roof centre: a reliable click target for tests and tools.
      const [x, y] = screen(roof);
      tag.dataset.x = x.toFixed(1);
      tag.dataset.y = y.toFixed(1);
    }
    for (const [anchor, tag] of stationTags) place(anchor, tag);
    for (const [anchor, tag] of robotTags) {
      tag.hidden = state !== 'HOF';
      if (!tag.hidden) place(anchor, tag);
    }
    yardTag.hidden = state !== '';
    if (!yardTag.hidden) place(hofAnchor, yardTag);
    canvas.dataset.calls = renderer.info.render.calls;
    canvas.dataset.triangles = renderer.info.render.triangles;
    canvas.dataset.frames = ++fps.total;
    fps.frames++;
    if (now - fps.since >= 1000) {
      fps.value = fps.frames * 1000 / (now - fps.since);
      fps.frames = 0;
      fps.since = now;
      canvas.dataset.fps = fps.value.toFixed(1);
      if (stats) stats.textContent = t('{fps} fps · {calls} Draw Calls · {triangles} Dreiecke',
        {fps: Math.round(fps.value), calls: String(renderer.info.render.calls), triangles: String(renderer.info.render.triangles)});
    }
    if (flight || running) redraw();
  }
  function redraw() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  const stats = new URLSearchParams(location.search).has('stats') ? element('p', {className: 'tour-stats'}) : null;
  if (stats) stage.append(stats);

  function resize() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if ((!state || state === 'HOF') && !flight && !userMoved) {
      const goal = state === 'HOF' ? yardView() : overview();
      camera.position.copy(goal.position);
      controls.target.copy(goal.target);
      controls.update();
    }
    redraw();
  }
  controls.addEventListener('change', redraw);
  controls.addEventListener("start", () => { userMoved = true; flight = null; controls.enabled = true; });
  new ResizeObserver(resize).observe(canvas);

  // Click (not drag) on a container enters it.
  let press = null;
  canvas.addEventListener('pointerdown', event => { press = [event.clientX, event.clientY]; });
  canvas.addEventListener('pointerup', event => {
    if (!press || Math.hypot(event.clientX - press[0], event.clientY - press[1]) > 6 || !yard) return;
    press = null;
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, camera);
    const targets = [...containers.values()];
    let node = ray.intersectObjects(targets, true).find(hit => hit.object.visible)?.object;
    while (node && !node.name.startsWith('container_')) node = node.parent;
    const id = node?.name.slice('container_'.length);
    if (id && id !== state) enter(id);
  });

  // ----------------------------------------------------------------- loading
  async function load() {
    status.textContent = t('Standort wird geladen …');
    try {
      const gltf = await loader.loadAsync(data.yard.glb, event => {
        if (event.total) progress.value = event.loaded / event.total;
      });
      yard = gltf.scene;
      yard.traverse(node => {
        if (node.name.startsWith('yard__fence__')) fences.push(node);
        if (!node.name.startsWith('container_')) return;
        const id = node.name.slice('container_'.length);
        containers.set(id, node);
        node.traverse(mesh => {
          if (!mesh.isMesh) return;
          mesh.userData.layer = mesh.name.split('__')[1];
          if (mesh.userData.layer === 'roof') {
            mesh.userData.base = mesh.material;
            mesh.userData.glow = mesh.material.clone();
            mesh.userData.glow.emissive = new THREE.Color(0xf2b134);
            mesh.userData.glow.emissiveIntensity = .55;
          }
        });
        const box = new THREE.Box3().setFromObject(node);
        node.userData.anchor = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y + .4, box.max.z - 1);
        node.userData.roof = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2);
      });
      scene.add(yard);
      for (const id of order) {
        if (!containers.has(id)) throw new Error(t('Container fehlt im Modell: {id}', {id}));
        const tag = element('button', {type: 'button', className: 'container-tag', tabIndex: -1}, id);
        tag.setAttribute('aria-hidden', 'true');
        tag.title = `${id} · ${data.containers[id].title}`;
        tag.addEventListener('click', () => enter(id));
        labels.append(tag);
        tags.set(id, tag);
      }
      loading.hidden = true;
      canvas.dataset.state = 'overview';
      canvas.dataset.ready = 'true';
      resize();
      setRunning(running);
      const wanted = state || decodeURIComponent(location.hash.slice(1));
      state = '';
      if (order.includes(wanted) || wanted === 'HOF') enter(wanted);
      if (!mobile) requestRobots();
    } catch (error) {
      progress.hidden = true;
      status.textContent = t('Der Standort konnte nicht geladen werden. Die Containerdaten stehen in der Liste bereit.');
      console.error(error);
    }
  }
  load();
  return {enter, leave};
}

let tour = null;
if (typeof document !== 'undefined') {
  try {
    tour = start();
  } catch (error) {
    byId('tour-status').textContent = t('Der Rundgang konnte nicht gestartet werden.');
    console.error(error);
  }
}
export { tour };
