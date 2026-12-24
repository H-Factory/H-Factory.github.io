import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { stageInput } from './stage-controls.js';

// Texts in the language of the page (assets/i18n.js). The checks in site/tests load this file without that script.
const { t } = globalThis.siteI18n ?? {
  t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, name) => values[name]),
};

const layerIds = ['paths', 'gates', 'fire', 'energy', 'roof'];

export function applyVisibility(root, layers, selected = '', walking = false) {
  root.traverse(node => {
    const [role, id] = node.name.split('_');
    if (layerIds.includes(role)) node.visible = layers[role];
    if (role === 'detail') node.visible = walking || id === selected;
    if (!walking && selected && id === selected && !layers.roof &&
        (role === 'walls' || /__(personnel_|hatch$)/.test(node.name))) {
      node.visible = false;
    } else if (role === 'walls') {
      node.visible = true;
    }
  });
}

// Fit individual mesh bounds against all four frustum planes. A single
// enclosing box would leave dead space above the open door leaves.
export function frameCamera(camera, controls, object, selected) {
  new THREE.Box3().setFromObject(object).getCenter(controls.target);
  const direction = selected && camera.aspect > 1.25
    ? new THREE.Vector3(1, 2, 0.1) : new THREE.Vector3(0, 2, 1);
  direction.normalize();
  camera.fov = 32;
  camera.position.copy(controls.target).add(direction);
  camera.lookAt(controls.target);
  const inverse = camera.quaternion.clone().invert();
  const sy = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / 1.08;
  const sx = sy * camera.aspect;
  const p = new THREE.Vector3();
  let left = -Infinity, right = -Infinity, top = -Infinity, bottom = -Infinity;
  object.traverseVisible(node => {
    if (!node.isMesh) return;
    const box = node.geometry.boundingBox;
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          p.set(x, y, z).applyMatrix4(node.matrixWorld).sub(controls.target).applyQuaternion(inverse);
          left = Math.max(left, p.z - p.x / sx);
          right = Math.max(right, p.z + p.x / sx);
          bottom = Math.max(bottom, p.z - p.y / sy);
          top = Math.max(top, p.z + p.y / sy);
        }
      }
    }
  });
  const distance = Math.max(left + right, top + bottom) / 2;
  const offset = p.set((right - left) * sx / 2, (top - bottom) * sy / 2, 0);
  controls.target.add(offset.applyQuaternion(camera.quaternion));
  camera.position.copy(controls.target).addScaledVector(direction, distance);
  camera.updateProjectionMatrix();
  controls.update();
  camera.updateMatrixWorld();
}

export function pickContainer(root, camera, pointer) {
  const targets = [];
  root.traverseVisible(node => { if (node.isMesh) targets.push(node); });
  const ray = new THREE.Raycaster();
  ray.setFromCamera(pointer, camera);
  let node = ray.intersectObjects(targets, false)[0]?.object;
  while (node && !node.name.startsWith('container_')) node = node.parent;
  return node?.name.slice('container_'.length);
}

function release(root) {
  root.traverse(node => {
    if (!node.isMesh) return;
    node.geometry.dispose();
    node.material.dispose();
  });
}

const byId = id => document.getElementById(id);

function start() {
  const canvas = byId('site-canvas');
  const variants = JSON.parse(byId('site-data').textContent);
  const picker = byId('site-variant'), containers = byId('site-container');
  const walk = byId('site-walk'), reset = byId('site-reset');
  const status = byId('stage-status');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfffcf4, 0x879aab, 1.85));
  const sun = new THREE.DirectionalLight(0xfff3de, 2.1);
  sun.position.set(-2, 4, 3);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.02, 500);
  const controls = new OrbitControls(camera, canvas);
  controls.maxPolarAngle = Math.PI / 2;
  controls.minDistance = 0.25;
  controls.maxDistance = 250;
  controls.screenSpacePanning = false;
  const loader = new GLTFLoader();
  let model, selected = '', walking = false, manualView = false, request = 0, frame;
  stageInput(controls, canvas, {busy: () => walking});
  const labels = new Map();

  function render() {
    frame = null;
    if (!model) return;
    // Keep the millimetre-thick route markings distinct even at site scale.
    camera.near = walking ? 0.02 : Math.max(0.02, controls.getDistance() / 100);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    canvas.dataset.model = picker.value;
    if (selected || walking) return;
    const occupied = [];
    const labelWidth = canvas.clientWidth < 500 ? 24 : 34;
    for (const [node, label] of labels) {
      const p = node.getWorldPosition(new THREE.Vector3()).project(camera);
      const x = (1 + p.x) * canvas.clientWidth / 2;
      const y = (1 - p.y) * canvas.clientHeight / 2 + 19;
      label.hidden = Math.abs(p.z) > 1 || x < labelWidth / 2 || y < 13 || x > canvas.clientWidth - labelWidth / 2 ||
        y > canvas.clientHeight - 13 || occupied.some(([a, b]) => Math.abs(x - a) < labelWidth && Math.abs(y - b) < 26);
      if (label.hidden) continue;
      occupied.push([x, y]);
      label.style.left = x + 'px';
      label.style.top = y + 'px';
    }
  }

  function redraw() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  function fit() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height || !model) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    manualView = false;
    if (!walking) frameCamera(camera, controls, selected ? model.getObjectByName('container_' + selected) : model, selected);
    redraw();
  }

  function updateLayers() {
    if (!model) return;
    const layers = Object.fromEntries(layerIds.map(id => [id, byId('layer-' + id).checked]));
    applyVisibility(model, layers, selected, walking);
    if (manualView || walking) redraw();
    else fit();
  }

  function show(id, walkMode = false) {
    selected = containers.value = id;
    walking = walkMode;
    manualView = false;
    controls.enabled = !walking;
    byId('site-labels').hidden = !!id || walking;
    walk.setAttribute('aria-pressed', String(walking));
    byId('site-steps').hidden = !walking;
    const record = variants[picker.value].containers[id];
    const link = byId('site-link');
    link.hidden = !record;
    if (record) {
      link.href = record.url;
      link.textContent = t('{container} – Containerseite öffnen', {container: id + ' · ' + record.title});
      if (!walking) byId('layer-roof').checked = false;
    }
    byId('site-stations').textContent = record ? record.stations.join(' · ') : '';
    byId('site-hint').textContent = walking
      ? t('Ziehen zum Umsehen. Pfeiltasten oder WASD zum Gehen. Freie Kamera ohne Kollisionsprüfung. Esc beendet den Rundgang.')
      : t('Container anklicken oder auswählen. Ziehen oder Pfeiltasten zum Drehen. Zoomen mit + und −, zwei Fingern oder nach einem Klick mit dem Mausrad.');
    if (walking) {
      model.getObjectByName('container_' + id).getWorldPosition(camera.position);
      camera.position.add(new THREE.Vector3(0, 1.6, 1.9));
      camera.fov = 66;
      camera.rotation.set(-0.1, 0, 0, 'YXZ');
      canvas.focus();
    }
    updateLayers();
  }

  async function load() {
    const serial = ++request;
    const key = picker.value;
    containers.disabled = walk.disabled = reset.disabled = true;
    containers.replaceChildren();
    byId('site-labels').replaceChildren();
    byId('site-steps').hidden = byId('site-link').hidden = true;
    byId('site-hint').textContent = byId('site-stations').textContent = '';
    labels.clear();
    delete canvas.dataset.model;
    if (model) {
      scene.remove(model);
      release(model);
      model = null;
      renderer.clear();
    }
    status.textContent = t('Standort wird geladen …');
    try {
      const { scene: next } = await loader.loadAsync('models/site_' + key + '.glb');
      if (serial !== request) { release(next); return; }
      const roles = new Set();
      next.traverse(node => {
        roles.add(node.name.split('_')[0]);
        if (node.isMesh && !node.geometry.attributes.normal) node.material.flatShading = true;
      });
      for (const id of layerIds) byId('layer-' + id).disabled = !roles.has(id);
      const option = document.createElement('option');
      option.value = '';
      option.textContent = t('Alle Container');
      containers.append(option);
      for (const [id, record] of Object.entries(variants[key].containers)) {
        const node = next.getObjectByName('container_' + id);
        if (!node) throw new Error('Container fehlt: ' + id);
        const entry = document.createElement('option');
        entry.value = id;
        entry.textContent = id + ' · ' + record.title;
        containers.append(entry);
        const label = document.createElement('button');
        label.type = 'button';
        label.textContent = id;
        label.title = entry.textContent;
        label.setAttribute('aria-label', entry.textContent);
        label.addEventListener('click', () => show(id));
        labels.set(node, label);
        byId('site-labels').append(label);
      }
      model = next;
      scene.add(model);
      show('');
      containers.disabled = walk.disabled = reset.disabled = false;
      status.textContent = '';
    } catch (error) {
      if (serial === request) status.textContent = t('Standort konnte nicht geladen werden. Bitte eine andere Variante wählen.');
    }
  }

  controls.addEventListener('change', redraw);
  controls.addEventListener('start', () => { manualView = true; });
  new ResizeObserver(fit).observe(canvas);
  for (const id of layerIds) byId('layer-' + id).addEventListener('change', updateLayers);
  picker.addEventListener('change', load);
  containers.addEventListener('change', () => show(containers.value));
  reset.addEventListener('click', () => show(''));
  walk.addEventListener('click', () => show(selected || Object.keys(variants[picker.value].containers)[0], !walking));

  let press;
  canvas.addEventListener('pointerdown', event => {
    press = event.isPrimary && event.button === 0 ? new THREE.Vector2(event.clientX, event.clientY) : null;
    if (walking) canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointercancel', () => { press = null; });
  canvas.addEventListener('pointermove', event => {
    if (!press || !model || !walking) return;
    camera.rotation.y -= (event.clientX - press.x) * 0.005;
    camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x - (event.clientY - press.y) * 0.005, -1.5, 1.5);
    press.set(event.clientX, event.clientY);
    redraw();
  });
  canvas.addEventListener('pointerup', event => {
    const start = press;
    press = null;
    const point = new THREE.Vector2(event.clientX, event.clientY);
    if (!start || !model || walking || start.distanceTo(point) > 5) return;
    const rect = canvas.getBoundingClientRect();
    point.set((point.x - rect.left) * 2 / rect.width - 1, 1 - (point.y - rect.top) * 2 / rect.height);
    const id = pickContainer(model, camera, point);
    if (id) show(id);
  });

  function step(x, z) {
    if (!walking || !model) return;
    const move = new THREE.Vector3(x, 0, z).applyAxisAngle(camera.up, camera.rotation.y);
    camera.position.addScaledVector(move, 0.35);
    redraw();
  }
  const moves = { left: [-1, 0], right: [1, 0], forward: [0, -1], back: [0, 1] };
  const keys = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'forward', ArrowDown: 'back',
    KeyA: 'left', KeyD: 'right', KeyW: 'forward', KeyS: 'back' };
  for (const [name, move] of Object.entries(moves)) {
    byId('step-' + name).addEventListener('click', () => step(...move));
  }
  canvas.addEventListener('keydown', event => {
    if (!walking || !model) return;
    if (event.code === 'Escape') show(selected);
    if (keys[event.code]) {
      event.preventDefault();
      step(...moves[keys[event.code]]);
    }
  });
  load();
}

if (typeof document !== 'undefined') {
  try {
    start();
  } catch (error) {
    byId('stage-status').textContent = t('Die 3D-Ansicht benötigt WebGL. Die Downloads und Containerseiten stehen unten bereit.');
  }
}
