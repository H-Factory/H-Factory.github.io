import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { stageInput } from './stage-controls.js';

// Texts and numbers in the language of the page (assets/i18n.js). The checks in site/tests load this file without that script.
const { t, number } = globalThis.siteI18n ?? {
  t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, name) => values[name]),
  number: (value, options) => new Intl.NumberFormat([], options).format(value),
};
const byId = id => document.getElementById(id);
const percent = value => number(value, {style: 'percent', maximumFractionDigits: 1});
const hours = minutes => Math.floor(minutes / 60) + ':' + String(Math.floor(minutes % 60)).padStart(2, '0') + ' h';
const clock = minutes => new Date(Math.floor(minutes * 60) * 1000).toISOString().slice(11, 19);
const lot = part => t('Los {n}', {n: part.replace('lot-', '')});
const position = ([x, y, z]) => new THREE.Vector3(x, z, -y).multiplyScalar(.001);

// Reconstruct a snapshot from the same clock for playback and arbitrary seeks.
export function snapshot(trace, time) {
  const stations = Object.fromEntries(Object.keys(trace.slots).map(id =>
    [id, {active: new Map(), jobs: new Map(), waiting: [], minutes: 0}]));
  let finished = 0, delivered = 0;
  for (const e of trace.events) {
    if (e.time_min > time) break;
    if (e.event === 'lieferung') {
      delivered++;
      continue;
    }
    if (e.station === 'verpacken') {
      if (e.event === 'ende' && !e.cut) finished++;
      continue;
    }
    const s = stations[e.station];
    if (e.event === 'warten') {
      if (time < e.until_min || e.until_min === trace.duration_min) s.waiting.push(e);
      if (e.total_min) s.jobs.set(e.slot, {part: e.part, total: e.total_min, done: e.done_min});
    } else if (e.event === 'start') {
      s.active.set(e.slot, e.part);
      s.minutes += time - e.time_min;
      // Traces with job progress: minutes done so far, over the edges of the window and repairs.
      if (e.total_min) s.jobs.set(e.slot, {part: e.part, total: e.total_min, done: e.done_min + time - e.time_min});
    } else {
      // The final frame still shows work interrupted by the recording boundary.
      if (!e.cut) s.active.delete(e.slot);
      s.minutes -= time - e.time_min;
      if (s.jobs.has(e.slot)) s.jobs.get(e.slot).done -= time - e.time_min;
    }
  }
  let minutes = 0, capacity = 0, bottleneck = null, peak = 0;
  for (const [id, s] of Object.entries(stations)) {
    const available = trace.slots[id] * time;
    s.utilization = available ? s.minutes / available : 0;
    minutes += s.minutes;
    capacity += available;
    if (s.utilization > peak) {
      bottleneck = id;
      peak = s.utilization;
    }
  }
  return {stations, finished, delivered, utilization: capacity ? minutes / capacity : 0, bottleneck};
}

// Reuse the hollow CAD Eurobox as a scaled symbol on the floor markings.
// DES transfers are instantaneous. Stagger symbols on shared paths during
// the receiving operation, without shifting any machine event or completion.
function transfers(model, layout, trace) {
  const {box_scale: scale, approach_min: duration} = layout.playback;
  const geometry = model.getObjectByName(layout.box).geometry.clone().center();
  geometry.computeBoundingBox();
  const half = geometry.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(scale / 2);
  const material = new THREE.MeshStandardMaterial({color: 0xff8030, emissive: 0x9a3200, side: THREE.DoubleSide});
  const edges = new THREE.EdgesGeometry(geometry);
  const rim = new THREE.LineBasicMaterial({color: 0x732602});
  const [ox, oy] = layout.offset_mm;
  const [low, high] = layout.aisle_mm;
  const floor = new THREE.Box3().setFromObject(model.getObjectByName('flow__flow_ein_0_0')).max.y;
  const routes = {};
  const steps = 24;
  for (const [key, points] of Object.entries(layout.routes)) {
    const path = new THREE.CurvePath();
    const vertices = points.map(([x, y]) => new THREE.Vector3(
      (ox + x) / 1000, floor + half.y,
      -THREE.MathUtils.clamp((oy + y) / 1000, (oy + low) / 1000 + half.z, (oy + high) / 1000 - half.z)
    ));
    for (let i = 1; i < vertices.length; i++) {
      if (!vertices[i].equals(vertices[i - 1])) path.add(new THREE.LineCurve3(vertices[i - 1], vertices[i]));
    }
    const box = new THREE.Mesh(geometry, material);
    box.name = 'transfer__' + key;
    box.scale.setScalar(scale);
    box.add(new THREE.LineSegments(edges, rim));
    model.add(box);
    // Bound a step by its midpoint plus the maximum distance travelled
    // either way. This includes bends between sample points.
    const padding = half.clone().addScalar(path.getLength() / (2 * steps));
    const bounds = Array.from({length: steps}, (_, i) =>
      new THREE.Box3().setFromPoints([path.getPoint((i + .5) / steps)]).expandByVector(padding));
    routes[key] = {path, box, bounds, moves: []};
  }
  // Reserve each stretch of the aisle for a single symbol at a time.
  function intersects(route, start, end, other) {
    if (other.start >= end || start >= other.end) return false;
    const step = (end - start) / steps;
    const relative = t => steps * (t - other.start) / (other.end - other.start);
    return route.bounds.some((bounds, i) => {
      const first = Math.max(0, Math.floor(relative(start + i * step)));
      const last = Math.min(steps, Math.ceil(relative(start + (i + 1) * step)));
      return other.bounds.slice(first, last).some(b => b.intersectsBox(bounds));
    });
  }
  // Retry only the overlapping set of requests. A very short final
  // operation may need several inputs before the recording cuts off.
  function reserve(group, factor) {
    const scheduled = [];
    for (const {route, part, first, last} of group) {
      const span = Math.min(duration, last - first) * factor;
      let placed = false;
      for (let i = 0; i < steps; i++) {
        const start = first + i * (last - first) / steps;
        const end = Math.min(start + span, last);
        if (scheduled.some(other => intersects(route, start, end, other))) continue;
        scheduled.push({route, part, start, end, bounds: route.bounds});
        placed = true;
        break;
      }
      if (!placed) return false;
    }
    for (const {route, part, start, end} of scheduled) route.moves.push({part, start, end});
    return true;
  }
  function schedule(group) {
    for (let factor = 1; factor >= 1 / steps; factor /= 2) {
      if (reserve(group, factor)) return;
    }
    throw new Error('Transfer window too short');
  }
  let group = [], until = 0;
  for (const [i, e] of trace.events.entries()) {
    if (!e.inputs) continue;
    if (e.time_min >= until) {
      schedule(group);
      group = [];
    }
    const stop = trace.events.slice(i + 1).find(next => next.event === 'ende' &&
      next.station === e.station && next.slot === e.slot);
    until = Math.max(until, stop.time_min);
    for (const [buffer, part] of Object.entries(e.inputs)) {
      group.push({route: routes[buffer], part, first: e.time_min, last: stop.time_min});
    }
  }
  schedule(group);
  return time => {
    for (const {box, moves, path} of Object.values(routes)) {
      const move = moves.find(m => m.start <= time && time < m.end);
      box.visible = Boolean(move);
      if (move) {
        box.userData.part = move.part;
        path.getPoint((time - move.start) / (move.end - move.start), box.position);
      }
    }
  };
}

// Places of the print rack as seen from the aisle: upper deck first, then from left to right.
// The printed part grows from its plate with the progress of the job.
function rackPlaces(model, station) {
  const places = [];
  model.traverse(mesh => {
    const name = mesh.isMesh && /^(.+)__slot(\d+)_cad_print_job$/.exec(mesh.name);
    if (!name || name[1] !== station) return;
    const {min} = new THREE.Box3().setFromObject(mesh);
    places.push({slot: Number(name[2]), job: mesh, floor: min.y, x: min.x});
  });
  return places.sort((a, b) => Math.abs(a.floor - b.floor) > .1 ? b.floor - a.floor : a.x - b.x);
}

// What a printer does at this moment. Between two jobs the only remaining step is the unloading.
export function placeState(station, slot) {
  if (station.active.has(slot)) return t('druckt');
  const wait = station.waiting.find(e => e.slot === slot);
  return wait?.reason === 'repair' ? t('Reparatur') : wait ? t('Puffer voll') : t('Entnahme');
}

// Title, state, share and text of each print place, in the order of the cards. `busy` says without words whether it prints.
export function rackCards(station, places) {
  return places.map(({slot}) => {
    const job = station.jobs.get(slot), state = placeState(station, slot), busy = station.active.has(slot);
    const share = job ? Math.min(1, job.done / job.total) : 0;
    return {title: t('Platz {n}', {n: slot + 1}), state, busy, share, percent: job ? percent(share) : '–',
      text: [state, ...(job ? [lot(job.part)] : []), ...(job && busy ? [t('noch {time}', {time: hours(job.total - job.done)})] : [])].join(' · ')};
  });
}

export function prepare(model, layout, trace) {
  const stations = new Map(layout.labels.map(label =>
    [label.name, {...label, anchor: position(label.pos_mm), materials: new Map()}]));
  const marking = new THREE.MeshStandardMaterial({color: 0xa2ada7});
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const [id, part] = mesh.name.split('__');
    if (id === 'flow') mesh.material = marking;
    if (id === 'container') {
      mesh.visible = !/^(roof|top_rail|light_|casting_hi|door_|exhaust_|wall_left|rib_left)/.test(part);
    }
    if (mesh.material.transparent) mesh.material.depthWrite = false;
    const station = stations.get(id);
    if (!station) return;
    const slot = /^slot(\d+)_/.exec(part);
    const key = mesh.material.uuid + (slot ? slot[1] : '');
    if (!station.materials.has(key)) {
      station.materials.set(key, {material: mesh.material.clone(), slot: slot ? Number(slot[1]) : null});
    }
    mesh.material = station.materials.get(key).material;
    mesh.userData.station = id;
  });
  const move = transfers(model, layout, trace);
  const places = layout.rack ? rackPlaces(model, layout.rack) : [];
  function update(time, selected) {
    const state = snapshot(trace, time);
    for (const [id, station] of stations) {
      const active = state.stations[id].active;
      for (const {material, slot} of station.materials.values()) {
        const busy = slot === null ? active.size : active.has(slot);
        material.emissive.setHex(id === selected ? 0x965300 : busy ? 0x007864 : 0);
      }
    }
    for (const {slot, job: mesh, floor} of places) {
      const job = state.stations[layout.rack].jobs.get(slot);
      const share = job ? Math.min(1, job.done / job.total) : 0;
      mesh.visible = share > 0;
      mesh.scale.y = Math.max(share, .001);
      mesh.position.y = floor * (1 - mesh.scale.y);
    }
    move(time);
    return state;
  }
  return {stations, update, places};
}

export function frameCamera(camera, target, model, width, height) {
  // Look along the aisle on narrow displays. Fit the projected corners of
  // the cutaway, including the end wall, without changing its proportions.
  const bounds = new THREE.Box3();
  model.traverseVisible(mesh => {
    if (mesh.isMesh && !mesh.name.startsWith('transfer__')) bounds.expandByObject(mesh);
  });
  bounds.getCenter(target);
  const direction = width < height ? [-1, 5, .08] : [-.13, 4.6, 1];
  camera.position.copy(target).add(new THREE.Vector3(...direction).setLength(10));
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const view = bounds.applyMatrix4(camera.matrixWorldInverse).getSize(new THREE.Vector3());
  const half = Math.max(view.x * height / width, view.y) * .54;
  camera.left = -half * width / height;
  camera.right = -camera.left;
  camera.top = half;
  camera.bottom = -half;
  camera.zoom = 1;
  camera.updateProjectionMatrix();
}

async function loadJSON(file) {
  const response = await fetch(file);
  if (!response.ok) throw new Error(file + ': ' + response.status);
  return response.json();
}

async function start() {
  const canvas = byId('twin'), stage = canvas.parentElement;
  const cell = canvas.dataset.cell || 'z1';
  const [layout, trace] = await Promise.all(['twin', 'trace'].map(name => loadJSON('data/' + cell + '_' + name + '.json')));
  const {scene: model} = await new GLTFLoader().loadAsync(layout.glb);
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true, alpha: true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 50);
  const scene = new THREE.Scene();
  const room = new RoomEnvironment();
  const generator = new THREE.PMREMGenerator(renderer);
  scene.environment = generator.fromScene(room, .04).texture;
  scene.environmentIntensity = .55;
  generator.dispose();
  room.dispose();
  const sun = new THREE.DirectionalLight(0xfff1de, 1.7);
  sun.position.set(-4, 8, 3);
  scene.add(model, sun, new THREE.HemisphereLight(0xf4fbff, 0x9ca8a3, 1.35));
  const controls = new OrbitControls(camera, canvas);
  stageInput(controls, canvas);
  controls.maxPolarAngle = Math.PI / 2;
  controls.minZoom = .6;
  controls.maxZoom = 6;
  const {stations, update, places} = prepare(model, layout, trace);
  const play = byId('play'), timeline = byId('timeline'), speed = byId('speed');
  const tip = byId('twin-tip');
  const end = trace.duration_min;
  let time = 0, selected = null, playing = false, previous;
  const source = {einkauf: t('Motoren aus Zukauf'), z1: t('Motoren aus Z1')}[trace.motor_source];
  byId('run').textContent = [t('Eine Schicht'), t('Seed {seed}', {seed: String(trace.scenario.seed)}), t('Prozess {version}', {version: trace.process_version}),
    ...(source ? [source] : [])].join(' · ');
  for (const rate of layout.playback.speeds) speed.add(new Option(rate + '×', String(rate)));
  speed.value = String(layout.playback.initial_speed);
  timeline.max = end;

  function select(id) {
    if (selected === id) return;
    selected = id;
    draw();
  }

  for (const [id, station] of stations) {
    const index = stage.querySelectorAll('.twin-pin').length + 1;
    const pin = station.pin = document.createElement('button');
    const row = station.row = document.createElement('button');
    pin.className = 'twin-pin';
    pin.textContent = index;
    pin.setAttribute('aria-label', station.title);
    row.className = 'twin-row';
    row.innerHTML = '<b></b><span></span><strong></strong><progress max="1"></progress>';
    row.children[0].textContent = index;
    row.children[1].textContent = station.title;
    row.children[3].setAttribute('aria-label', station.title);
    stage.insertBefore(pin, tip);
    document.querySelector('.twin-board').append(row);
    for (const button of [pin, row]) {
      button.onpointerenter = button.onfocus = button.onclick = () => select(id);
      button.onpointerleave = button.onblur = () => select(null);
    }
  }

  const cards = places.map(({slot}) => {
    const card = document.createElement('div');
    card.className = 'stat';
    card.setAttribute('role', 'listitem');
    card.innerHTML = '<div class="twin-row"><b></b><span></span><strong></strong><progress max="1"></progress></div><p></p>';
    card.firstChild.children[3].setAttribute('aria-label', t('Fortschritt Platz {n}', {n: slot + 1}));
    byId('rack').append(card);
    return card;
  });
  if (places.length) {
    const longest = Math.max(...trace.events.filter(e => e.station === layout.rack && e.total_min).map(e => e.total_min));
    byId('rack-time').textContent = hours(longest);
    byId('shift-time').textContent = hours(end);
  }

  function drawRack(station, delivered) {
    for (const [i, {title, busy, share, percent, text}] of rackCards(station, places).entries()) {
      const [row, note] = cards[i].children;
      row.classList.toggle('busy', busy);
      row.children[0].textContent = title;
      row.children[2].textContent = percent;
      row.children[3].value = share;
      note.textContent = text;
    }
    byId('rack-busy').textContent = t('{busy} von {all} Plätzen drucken', {busy: station.active.size, all: cards.length});
    byId('delivered').textContent = delivered;
  }

  const ray = new THREE.Raycaster();
  canvas.onpointermove = event => {
    if (event.buttons || event.pointerType !== 'mouse') return;
    ray.setFromCamera(new THREE.Vector2(2 * event.offsetX / canvas.clientWidth - 1,
      1 - 2 * event.offsetY / canvas.clientHeight), camera);
    const hit = ray.intersectObject(model).find(hit => hit.object.visible && hit.object.userData.station);
    select(hit?.object.userData.station || null);
  };
  canvas.onpointerleave = canvas.onpointerdown = () => select(null);

  function draw() {
    const state = update(time, selected);
    renderer.render(scene, camera);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    tip.hidden = true;
    for (const [id, station] of stations) {
      const {pin, row} = station;
      const s = state.stations[id];
      const p = station.anchor.clone().project(camera);
      const x = (1 + p.x) * w / 2, y = (1 - p.y) * h / 2;
      pin.style.left = x + 'px';
      pin.style.top = y + 'px';
      pin.hidden = x < 0 || y < 0 || x > w || y > h;
      for (const button of [pin, row]) button.classList.toggle('busy', s.active.size > 0);
      row.classList.toggle('selected', id === selected);
      row.children[2].textContent = percent(s.utilization);
      row.children[3].value = s.utilization;
      if (id === selected) {
        const parts = [...s.active].map(([slot, part]) =>
          t('Platz {n}', {n: slot + 1}) + ' · ' + (typeof part === 'number' ? t('Teil {n}', {n: String(part)}) : lot(part)));
        const waits = s.waiting.map(e => e.reason === 'repair' ? t('Reparatur') :
          e.reason === 'output' ? t('Ausgangspuffer voll') : t('Teil {n} wartet', {n: String(e.part)}));
        tip.textContent = [station.title, t('{busy}/{all} belegt', {busy: s.active.size, all: trace.slots[id]}) + ' · ' +
          percent(s.utilization), ...parts, ...waits].join('\n');
        tip.hidden = false;
        tip.style.left = Math.max(6, Math.min(x - tip.offsetWidth / 2, w - tip.offsetWidth - 6)) + 'px';
        tip.style.top = Math.max(6, Math.min(y > tip.offsetHeight + 22 ? y - tip.offsetHeight - 18 : y + 18,
          h - tip.offsetHeight - 6)) + 'px';
      }
    }
    if (cards.length) drawRack(state.stations[layout.rack], state.delivered);
    byId('finished').textContent = state.finished;
    byId('utilization').textContent = time ? percent(state.utilization) : '–';
    byId('bottleneck').textContent = stations.get(state.bottleneck)?.title || '–';
    byId('clock').textContent = clock(time) + ' / ' + clock(end);
    timeline.value = time;
    timeline.setAttribute('aria-valuetext', clock(time));
  }

  function reset() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    frameCamera(camera, controls.target, model, w, h);
    controls.update();
    draw();
  }
  byId('twin-reset').onclick = reset;
  controls.addEventListener('change', draw);
  new ResizeObserver(reset).observe(stage);
  let frame;
  function tick(now) {
    time = Math.min(end, time + Math.max(0, now - previous) * Number(speed.value) / 60000);
    previous = now;
    draw();
    if (time < end) frame = requestAnimationFrame(tick);
    else pause();
  }
  function pause() {
    cancelAnimationFrame(frame);
    playing = false;
    play.textContent = time === end ? t('Nochmal') : t('Abspielen');
  }
  play.onclick = () => {
    if (playing) return pause();
    if (time === end) time = 0;
    previous = performance.now();
    playing = true;
    play.textContent = t('Pause');
    frame = requestAnimationFrame(tick);
  };
  timeline.oninput = () => {
    time = Number(timeline.value);
    pause();
    draw();
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  reset();
  byId('twin-status').hidden = true;
  play.disabled = timeline.disabled = false;
  if (!document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) play.onclick();
  canvas.dataset.model = cell;
}

if (typeof document !== 'undefined') start().catch(error => {
  byId('twin-status').textContent = t('Die Wiedergabe konnte nicht starten. Bitte WebGL und die lokalen Dateien prüfen.');
  console.error(error);
});
