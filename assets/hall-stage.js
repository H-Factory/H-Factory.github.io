// Interactive fitting hall of the Meta-Fabrik page (site/PRD.md, section 18).
// The animation, the chapters and the process clock all come from metafabrik/cad via data on the page.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { stageInput } from './stage-controls.js';

const byId = id => document.getElementById(id);

// Texts in the language of the page (assets/i18n.js). The checks in site/tests load this file without that script.
const { t } = globalThis.siteI18n ?? {
  t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, name) => values[name]),
};

// Process seconds of a film second: linear between the key frames of the model.
export function processSeconds(keys, time) {
  const last = keys[keys.length - 1];
  if (time >= last[0]) return last[1];
  const next = Math.max(1, keys.findIndex(([t]) => t > time));
  const [a, b] = [keys[next - 1], keys[next]];
  return a[1] + (b[1] - a[1]) * Math.max(0, time - a[0]) / (b[0] - a[0]);
}

export function stepAt(steps, time) {
  return Math.max(0, steps.findLastIndex(step => step.start <= time + 1e-6));
}

export function clock(seconds) {
  const minutes = Math.round(seconds / 60);
  return Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0');
}

// 'shelf' before the module is picked up, 'now' while it is set, 'done' once it is in the container.
export function moduleState(steps, module, time) {
  const step = steps.find(s => s.module === module);
  return time < step.start ? 'shelf' : time < step.end ? 'now' : 'done';
}

async function start() {
  byId('hall-step').textContent = t('Die Halle wird geladen …');
  const data = JSON.parse(byId('hall-data').textContent);
  const stage = document.querySelector('.hall-stage');
  const canvas = byId('hall');
  const play = byId('hall-play');
  const timeline = byId('hall-time');
  const rows = [...document.querySelectorAll('[data-module]')];
  const total = data.keys[data.keys.length - 1][1];

  const renderer = new THREE.WebGLRenderer({canvas, antialias: true, alpha: true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const generator = new THREE.PMREMGenerator(renderer);
  scene.environment = generator.fromScene(new RoomEnvironment(), .04).texture;
  scene.environmentIntensity = .55;
  generator.dispose();
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(14, 26, 18);
  scene.add(sun);

  const gltf = await new GLTFLoader().loadAsync(data.glb);
  scene.add(gltf.scene);
  const mixer = new THREE.AnimationMixer(gltf.scene);
  for (const clip of gltf.animations) mixer.clipAction(clip).play();
  const module = data.modules.map(m => gltf.scene.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(m.node)));

  const camera = new THREE.PerspectiveCamera(42, 1, .1, 200);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.minPolarAngle = .25;
  controls.maxPolarAngle = 1.35;
  controls.minDistance = 7;
  controls.maxDistance = 60;
  stageInput(controls, canvas);

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // The film tells the story from the empty container on; without motion the picture of the poster stays.
  let time = calm ? data.poster_s : 0, playing = false, frame = 0, previous = 0, current = -1;

  function draw() {
    renderer.render(scene, camera);
  }

  function show() {
    mixer.setTime(time);
    const index = stepAt(data.steps, time);
    const done = clock(processSeconds(data.keys, time));
    if (index !== current) {
      current = index;
      byId('hall-step').textContent = data.steps[index].title;
    }
    for (const row of rows) {
      const state = moduleState(data.steps, Number(row.dataset.module), time);
      if (row.dataset.state !== state) {
        row.dataset.state = state;
        row.querySelector('.hall-state').textContent = {shelf: t('wartet (im Modell)'), now: t('wird eingesetzt'), done: t('eingebaut')}[state];
      }
    }
    byId('hall-clock').textContent = t('Stunde {hour} von {total}', {hour: done, total: clock(total)});
    timeline.value = time;
    timeline.setAttribute('aria-valuetext', t('{step}, Stunde {hour}', {step: data.steps[index].title, hour: done}));
    draw();
  }

  function tick(now) {
    time = Math.min(data.duration, time + Math.min(.1, (now - previous) / 1000));
    previous = now;
    show();
    if (time < data.duration) frame = requestAnimationFrame(tick);
    else pause();
  }

  function pause() {
    cancelAnimationFrame(frame);
    playing = false;
    play.textContent = time >= data.duration ? t('Nochmal') : t('Abspielen');
  }

  function run() {
    if (playing) return;
    if (time >= data.duration) time = 0;
    previous = performance.now();
    playing = true;
    play.textContent = t('Pause');
    frame = requestAnimationFrame(tick);
  }

  function jump(to) {
    time = to;
    show();
  }

  function reset() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // The bay in work stays in the middle; narrow screens step back until the container fits.
    const [x, z] = data.focus_m;
    controls.target.set(x, 1, 1.5 - z); // a little towards the lane: the caption covers the lower edge
    const distance = 23 * Math.max(1, 1.35 / camera.aspect);
    // Steep enough to look over the front crane rail into the open container.
    camera.position.copy(controls.target).add(new THREE.Vector3(-.3, 1, .56).setLength(distance));
    controls.update();
    draw();
  }

  play.onclick = () => playing ? pause() : run();
  timeline.oninput = () => { pause(); jump(Number(timeline.value)); };
  for (const row of rows) {
    row.onclick = () => {
      jump(data.steps.find(s => s.module === Number(row.dataset.module)).start);
      run();
    };
  }
  byId('hall-reset').onclick = reset;
  controls.addEventListener('change', draw);
  new ResizeObserver(reset).observe(stage);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  reset();
  show();
  byId('hall-poster').remove();
  play.disabled = timeline.disabled = byId('hall-reset').disabled = false;
  for (const row of rows) row.disabled = false;
  canvas.dataset.model = 'hall';
  canvas.dataset.modules = module.filter(Boolean).length;

  // Starts by itself once, only while it is in view and only if the visitor allows motion.
  if (!calm) {
    let begun = false;
    new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !begun) { begun = true; run(); }
      else if (!entry.isIntersecting && playing) pause();
    }, {threshold: .35}).observe(stage);
  }
}

if (typeof document !== 'undefined') start().catch(error => {
  byId('hall-step').textContent = t('Die 3D-Ansicht konnte nicht starten. Das Bild zeigt den Einbau der Module.');
  console.error(error);
});
