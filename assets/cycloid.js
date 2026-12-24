import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { stageInput } from './stage-controls.js';

// Texts and numbers in the language of the page (assets/i18n.js). The checks in site/tests load this file without that script.
const { t, number } = globalThis.siteI18n ?? {
  t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, name) => values[name]),
  number: (value, options) => new Intl.NumberFormat([], options).format(value),
};
const byId = id => document.getElementById(id);
const degrees = value => number(value, { maximumFractionDigits: 1 }) + '°';

// Keep the mixer's animated parent transforms independent of inspection offsets.
function layer(mesh) {
  const name = mesh.name;
  if (name === 'cover' || name === 'output_bearing' || name.startsWith('tie_nut_output')) return 4;
  if (mesh.parent.name === 'output') return 3;
  if (name === 'upper_pin_guide') return 2;
  if (mesh.parent.name === 'disc_2') return 1;
  if (mesh.parent.name === 'disc_1') return 0;
  if (name === 'housing' || name.startsWith('bearing_6001')) return -1;
  if (name === 'motor_end_plate' || name.startsWith('tie_nut_motor')) return -3;
  if (name.startsWith('pin_') || name.startsWith('ring_shim') ||
      name.startsWith('tie_rod') || mesh.parent.name === 'eccentric') return 0;
  return -2;
}

export function mechanism({ scene, animations }) {
  const clip = THREE.AnimationClip.findByName(animations, 'run');
  const mixer = new THREE.AnimationMixer(scene);
  const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
  const spacing = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3()).x * 0.26;
  const parts = [];
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    mesh.material = mesh.material.clone();
    const casing = mesh.parent.name === 'casing';
    const cut = casing || mesh.parent.name === 'rotor' ||
      ['output_flange', 'output_hub', 'cam_thrust_plate'].includes(mesh.name) ||
      mesh.name.startsWith('output_nut');
    parts.push({ mesh, casing, cut, y: mesh.position.y, opacity: mesh.material.opacity });
  });
  return {
    duration: clip.duration,
    seek(fraction) {
      // Reset also releases clampWhenFinished when scrubbing backwards from the last key.
      action.reset();
      mixer.setTime(fraction * clip.duration);
    },
    view({ section, exploded, transparent }) {
      for (const { mesh, casing, cut, y, opacity } of parts) {
        mesh.position.y = y + (exploded ? layer(mesh) * spacing : 0);
        const mat = mesh.material;
        mat.clippingPlanes = section && cut ? [plane] : [];
        mat.side = section && cut ? THREE.DoubleSide : THREE.FrontSide;
        if (casing) {
          mat.transparent = transparent;
          mat.opacity = transparent ? opacity : 1;
          mat.depthWrite = !transparent;
        }
        mat.needsUpdate = true;
      }
    },
  };
}

function legend(model) {
  const items = [
    ['eccentric_cam', t('Exzenter')], ['cycloid_disc_1', t('Untere Scheibe')],
    ['cycloid_disc_2', t('Obere Scheibe')], ['output_bolt_1', t('Abtrieb')],
  ];
  for (const [part, label] of items) {
    const item = document.createElement('span');
    item.className = 'legend-item';
    const dot = document.createElement('span');
    dot.className = 'legend-swatch';
    dot.style.backgroundColor = model.getObjectByName(part).material.color.getStyle();
    item.append(dot, label);
    byId('gear-legend').append(item);
  }
}

async function start() {
  const canvas = byId('viewer-canvas');
  const slider = byId('angle');
  const play = byId('play');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.localClippingEnabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const room = new RoomEnvironment();
  const generator = new THREE.PMREMGenerator(renderer);
  scene.environment = generator.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 0.72;
  generator.dispose();
  room.dispose();
  const key = new THREE.DirectionalLight(0xfff3dd, 2.4);
  key.position.set(-2, 4, 3);
  const rim = new THREE.DirectionalLight(0xb9dbff, 1.6);
  rim.position.set(1, 2, -2);
  scene.add(key, rim, new THREE.HemisphereLight(0xfff4e3, 0x465964, 1.25));

  const gltf = await new GLTFLoader().loadAsync(byId('download').href);
  const model = gltf.scene;
  const drive = mechanism(gltf);
  scene.add(model);
  legend(model);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001, 10);
  const controls = new OrbitControls(camera, canvas);
  stageInput(controls, canvas);
  controls.enablePan = false;
  controls.minZoom = 0.5;
  controls.maxZoom = 5;
  const settings = { section: true, exploded: false, transparent: true };
  const buttons = { section: 'btn-section', exploded: 'btn-explode', transparent: 'btn-case' };
  let fraction = 0, previous = 0, pending = 0, visible = true;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let playing = !reduced.matches;

  function redraw() {
    if (!pending && visible && !document.hidden) pending = requestAnimationFrame(render);
  }

  function render(now) {
    pending = 0;
    if (!visible || document.hidden) return;
    if (playing && previous) fraction = (fraction + (now - previous) / (1000 * drive.duration)) % 1;
    previous = now;
    drive.seek(fraction);
    slider.value = Math.round(fraction * slider.max);
    byId('drive-angle').textContent = degrees(fraction * slider.max);
    byId('output-angle').textContent = degrees(-360 * fraction || 0);
    renderer.render(scene, camera);
    canvas.dataset.model = 'zykloid';
    if (playing) redraw();
  }

  function fit() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const box = new THREE.Box3().setFromObject(model, true);
    const center = box.getCenter(new THREE.Vector3());
    camera.position.sub(controls.target).add(center);
    controls.target.copy(center);
    controls.update();
    const size = box.getSize(new THREE.Vector3());
    const half = Math.hypot(size.x, size.y) * 0.55;
    camera.top = half * Math.max(1, h / w);
    camera.right = half * Math.max(1, w / h);
    camera.bottom = -camera.top;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    redraw();
  }

  function applyView() {
    drive.view(settings);
    for (const [key, id] of Object.entries(buttons)) {
      byId(id).setAttribute('aria-pressed', String(settings[key]));
    }
    fit();
  }

  function setPlaying(value) {
    playing = value;
    previous = 0;
    play.textContent = playing ? t('Pause') : t('Start');
    redraw();
  }

  function reset() {
    Object.assign(settings, { section: true, exploded: false, transparent: true });
    fraction = 0;
    camera.zoom = 1;
    controls.target.set(0, 0, 0);
    camera.position.set(0.52, 0.78, 1);
    applyView();
    setPlaying(!reduced.matches);
  }

  for (const [key, id] of Object.entries(buttons)) {
    byId(id).addEventListener('click', () => { settings[key] = !settings[key]; applyView(); });
  }
  play.addEventListener('click', () => setPlaying(!playing));
  slider.addEventListener('input', () => {
    fraction = slider.valueAsNumber / Number(slider.max);
    setPlaying(false);
  });
  byId('btn-reset').addEventListener('click', reset);
  reduced.addEventListener('change', () => { if (reduced.matches) setPlaying(false); });
  controls.addEventListener('change', redraw);
  new ResizeObserver(fit).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    previous = 0;
    redraw();
  }).observe(canvas);
  document.addEventListener('visibilitychange', () => { previous = 0; redraw(); });
  slider.disabled = play.disabled = false;
  byId('stage-status').textContent = '';
  reset();
}

if (typeof document !== 'undefined') start().catch(error => {
  console.error(error);
  byId('stage-status').textContent = t('Das Modell benötigt WebGL 2 und die lokalen Modelldateien.');
});
