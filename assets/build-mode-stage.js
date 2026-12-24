// 3D stage of the build mode (site/PRD.md, section 15). Loaded by build-mode.js when the mode is opened.
// The steps arrive resolved (body index, offsets in metres, axis tracks; see bauplan.py), so this file only
// plays them: everything on the stage is a function of (step, time). Dragging the timeline, playing and
// repeating use the same function `pose(time)`.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// seconds at speed 1
const LEAD = .5, TAIL = .5, FLY = 1.15, SCREW = 1.7, GROW = 1.6, FADE = .7, FLIP = 1.4, PULSE = .8, TIGHTEN = 1.1, MOVE = 1.1,
  TURN = 1.5, PREVIEW = 1.8, CAMERA = .9;
const TAP = 6;                             // px a finger or the mouse may move and still only tap
const PAUSE = 250;                         // ms without the wheel: the hand begins anew
const STAGGER = 1.1;                 // equal parts of one entry start within this time
const THREAD = .42;                  // the last part of the way is driven in with four turns
const TURNS = 4;
const FOV = 28, MARGIN = .84;        // share of the free stage the step fills
const DASHES = 40;
const Y = new THREE.Vector3(0, 1, 0);

const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const smooth = (u) => u * u * (3 - 2 * u);
const land = (u) => 1 - (1 - u) ** 3;
const vec = (v) => new THREE.Vector3().fromArray(v);

/** `inset()` gives the pixels at the top and bottom of the canvas that controls cover. */
export async function createStage({ canvas, glb, names, steps, reduced, inset, onFrame }) {
  const css = getComputedStyle(canvas);
  const colour = (token) => new THREE.Color(css.getPropertyValue(token).trim());
  const paper = colour('--c-studio-stage'), glow = colour('--c-ivory'), ink = colour('--c-umbra');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0, 0);
  renderer.toneMapping = THREE.NoToneMapping;  // the palette colours arrive as they are
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const lit = () => {                          // matte light without reflections: a tablet needs no more per pixel
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0xc4c9c0, 2));
    const key = new THREE.DirectionalLight(0xffffff, 1.2);
    key.position.set(-.6, 1.5, .8);
    scene.add(key, key.target);
    return { scene, key };
  };
  const dash = new THREE.CylinderGeometry(1, 1, 1, 8);
  const { scene, key } = lit();
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  renderer.shadowMap.autoUpdate = false;       // only when a body has moved (pose)
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.ShadowMaterial({ opacity: .16 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  const model = new THREE.Group();             // turned by `lage`; its children keep the CAD coordinates
  const lines = new THREE.Group();             // dashed lines from the start to the seat
  model.add(lines);
  scene.add(ground, model);

  const camera = new THREE.PerspectiveCamera(FOV, 1, .01, 20);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !reduced;

  // ------------------------------------------------------------ model
  const gltf = await new GLTFLoader().loadAsync(glb);
  const byName = new Map(), outlines = new Map();          // outlines as in a printed manual: light parts stay readable
  const edgeLook = Object.fromEntries(Object.entries({ calm: .3, live: .75, glass: .3, ghost: .1 })
    .map(([kind, opacity]) => [kind, new THREE.LineBasicMaterial({ color: ink, transparent: true, opacity, depthWrite: false })]));
  gltf.scene.traverse((o) => { if (o.isMesh) byName.set(o.userData.name || o.name, o); });
  const flat = new Map();
  const matte = (m) => {
    if (!flat.has(m)) flat.set(m, new THREE.MeshLambertMaterial({ color: m.color }));
    return flat.get(m);
  };
  const bodies = names.map((name) => {
    const mesh = byName.get(name);
    if (!mesh) throw new Error(window.siteI18n.t('Knoten {name} fehlt im Modell', { name }));
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(
      (i & 1 ? box.max : box.min).x, (i & 2 ? box.max : box.min).y, (i & 4 ? box.max : box.min).z).add(mesh.position));
    const centre = box.getCenter(new THREE.Vector3()).add(mesh.position);
    if (!outlines.has(mesh.geometry)) outlines.set(mesh.geometry, new THREE.EdgesGeometry(mesh.geometry, 38));
    const edges = new THREE.LineSegments(outlines.get(mesh.geometry), edgeLook.calm);
    mesh.add(edges);
    return { name, mesh, edges, seat: mesh.position.clone(), corners, centre, base: matte(mesh.material), count: mesh.geometry.index.count };
  });
  for (const b of bodies) {
    b.mesh.visible = false;
    b.mesh.castShadow = b.mesh.receiveShadow = true;
    model.add(b.mesh);
  }
  const derived = new Map();
  function shared(base, kind) {                // built parts step back, some are seen through, future parts are a hint
    const id = `${base.uuid}:${kind}`;
    if (!derived.has(id)) {
      const m = base.clone();
      m.color.lerp(paper, kind === 'calm' ? .36 : .5);
      if (kind !== 'calm') Object.assign(m, { transparent: true, opacity: kind === 'glass' ? .25 : .13, depthWrite: false });
      derived.set(id, m);
    }
    return derived.get(id);
  }

  // ------------------------------------------------------------ one step as a timeline
  let step = null, time = 0, playing = false, speed = 1, dirty = true, open = false;
  let own = [], stale = [];                    // materials and lines of the current step, and of the steps before until the next picture

  function lively(indices) {                   // full colour, can fade and light up, one set per entry
    const set = new Map(), line = edgeLook.live.clone();
    own.push(line);
    for (const i of indices) {
      const { base, mesh } = bodies[i];
      if (!set.has(base)) {
        const m = base.clone();
        m.transparent = true;
        m.emissive = glow;
        m.emissiveIntensity = 0;
        set.set(base, m);
        own.push(m);
      }
      mesh.material = set.get(base);
      bodies[i].edges.material = line;
    }
    const all = [...set.values()];
    return { opacity: (v) => { for (const m of all) m.opacity = v; line.opacity = v * edgeLook.live.opacity; }, light: (v) => { for (const m of all) m.emissiveIntensity = v; } };
  }

  /** Dashed line from the start to the seat; the dash length follows the size of the picture (goHome). */
  const pens = [];                             // kept for all steps, the graphics card translates them once
  function guide(from, offset) {
    const pen = pens[lines.children.length] ??= new THREE.MeshBasicMaterial({ color: ink, transparent: true, toneMapped: false });
    const line = new THREE.InstancedMesh(dash, pen, DASHES);
    line.frustumCulled = false;
    line.quaternion.setFromUnitVectors(Y, offset.clone().normalize());
    line.position.copy(from);
    line.userData.length = offset.length();
    lines.add(line);
    own.push(line);
    return line;
  }
  function layDashes(unit) {
    const scale = new THREE.Vector3(unit * .0016, unit * .012, unit * .0016), none = new THREE.Quaternion();
    for (const line of lines.children) {
      const count = Math.min(DASHES, Math.floor(line.userData.length / (unit * .02)));
      for (let i = 0; i < count; i += 1) {
        line.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(0, (i + .5) * unit * .02, 0), none, scale));
      }
      line.count = count;
      line.instanceMatrix.needsUpdate = true;
    }
  }

  function entry(e, start) {
    const kind = reduced ? 'fade' : { stecken: 'fly', schrauben: 'screw', wachsen: 'grow', erscheinen: 'fade' }[e.art];
    const nodes = e.n.map((i) => bodies[i]);
    const offsets = nodes.map((_, k) => vec(e.v[e.v.length > 1 ? k : 0]));
    const single = e.v.length === 1 && kind !== 'screw';      // one vector: the bodies move as one part
    const each = { fly: FLY, screw: SCREW, grow: GROW, fade: FADE }[kind];
    const stagger = single || kind === 'fade' || nodes.length < 2 ? 0 : Math.min(.28, STAGGER / (nodes.length - 1));
    const look = lively(e.n);
    let guides = [];
    if (kind === 'fly' || kind === 'screw') {
      const box = new THREE.Box3().setFromPoints(nodes.flatMap((b) => b.corners));
      guides = single ? [guide(box.getCenter(new THREE.Vector3()), offsets[0])] : nodes.map((b, k) => guide(b.centre, offsets[k]));
    }
    const item = { start, each, stagger, end: 0 };
    item.finish = () => { item.end = item.start + item.stagger * (nodes.length - 1) + item.each; };
    item.finish();
    item.apply = (t) => {
      let shown = 0;
      nodes.forEach((b, k) => {
        const u = clamp((t - item.start - k * item.stagger) / item.each);
        b.mesh.visible = u > 0;
        shown = Math.max(shown, u);
        if (kind === 'fly') b.mesh.position.copy(b.seat).addScaledVector(offsets[k], 1 - smooth(land(u)));
        if (kind === 'screw') {
          const near = clamp(u / .4), drive = clamp((u - .4) / .6);
          b.mesh.position.copy(b.seat).addScaledVector(offsets[k], u < .4 ? 1 - (1 - THREAD) * smooth(near) : THREAD * (1 - drive));
          b.mesh.quaternion.setFromAxisAngle(vec(e.achse[k]), drive * TURNS * 2 * Math.PI);
        }
        if (kind === 'grow') b.edges.visible = u === 1;
        if (kind === 'grow') b.mesh.geometry.setDrawRange(0, u < 1 ? Math.ceil(b.count / 3 * smooth(u)) * 3 : Infinity);
        if (guides[k]) {
          guides[k].visible = u > 0 && u < 1;
          guides[k].material.opacity = Math.sin(Math.PI * clamp(u)) ** .5;
        }
      });
      look.opacity(kind === 'grow' ? 1 : clamp(shown / (kind === 'fade' ? 1 : .18)));
      look.light(.3 * Math.sin(Math.PI * clamp((t - item.end) / PULSE)));
    };
    return item;
  }

  function tracks(motions, start) {
    return motions.flatMap((m) => {
      const each = m.umdrehungen ? TURN : MOVE;
      const item = { start, end: start + each * m.stufen, stages: m.stufen, smooth: m.umdrehungen, tracks: m.spuren };
      start = item.end + .15;
      return item;
    });
  }

  function compile(index) {
    const s = steps[index], before = steps[index - 1];
    stale.push(...own);                        // given back after the new step is drawn: the programs of the graphics card stay
    own = [];
    lines.clear();
    for (const b of bodies) {
      b.mesh.visible = false;
      b.mesh.position.copy(b.seat);
      b.mesh.quaternion.identity();
      b.mesh.geometry.setDrawRange(0, Infinity);
      b.edges.visible = true;
    }
    for (const [kind, list] of [['calm', s.vorher], ['glass', s.durchsichtig || []], ['ghost', s.geist || []]]) {
      for (const i of list) {
        bodies[i].mesh.visible = true;
        bodies[i].mesh.material = shared(bodies[i].base, kind);
        bodies[i].edges.material = edgeLook[kind];
      }
    }
    for (const b of bodies) b.mesh.castShadow = b.mesh.material.depthWrite;
    let t = LEAD;
    const parts = [];
    const c = { index, parts, motion: [], pulses: [], twist: null, flip: null, preview: null };

    const turned = new THREE.Quaternion().fromArray(s.lage);
    const flips = before && before.baugruppe === s.baugruppe && before.lage.some((v, i) => v !== s.lage[i]);
    if (flips && !reduced) {
      c.flip = { from: new THREE.Quaternion().fromArray(before.lage), to: turned, start: t, end: t + FLIP };
      t = c.flip.end + .1;
    }
    for (const e of s.teile) {
      const item = entry(e, t);
      parts.push(item);
      t = item.end + .12;
    }
    if (s.vorschau) {
      const look = lively(s.vorschau);
      for (const i of s.vorschau) bodies[i].mesh.visible = true;
      c.preview = { look, start: t - LEAD, end: t + PREVIEW };
      t = c.preview.end;
    }
    if (s.festziehen) {
      const look = lively(s.festziehen.n);
      c.twist = { look, start: t, end: t + TIGHTEN, nodes: s.festziehen.n.map((i, k) => [bodies[i], vec(s.festziehen.achse[k])]) };
      t = c.twist.end;
    }
    if (s.betont) c.pulses.push({ look: lively(s.betont), start: t, end: t + 2 * PULSE });
    if (s.bewegung && !reduced) {
      const along = s.bewegung[0].gleichzeitig && parts.length ? parts.at(-1) : null;
      c.motion = tracks(s.bewegung, along ? along.start : t);
      if (along) { along.each = c.motion.at(-1).end - along.start; along.finish(); }
      t = Math.max(t, c.motion.at(-1).end, along ? along.end : 0);
    }
    c.moving = new Set(c.motion.flatMap((m) => m.tracks.flatMap((track) => track.n)));
    for (const p of c.pulses) t = Math.max(t, p.end);
    c.duration = t + (parts.length ? Math.max(TAIL, PULSE) : TAIL);

    // turn the assembly around its own centre, so that it stays in the picture
    const all = [...s.vorher, ...s.teile.flatMap((e) => e.n), ...(s.vorschau || []), ...(s.geist || [])];
    const centre = new THREE.Box3().setFromPoints(all.flatMap((i) => bodies[i].corners)).getCenter(new THREE.Vector3());
    c.place = (q) => { model.quaternion.copy(q); model.position.copy(centre).sub(centre.clone().applyQuaternion(q)); model.updateMatrix(); };
    c.turned = turned;
    c.place(turned);
    c.view = viewOf(s, all, c.flip);
    return c;
  }

  const q4 = new THREE.Quaternion();
  function move(b, track, value) {
    const axis = vec(track.achse);
    if (track.art === 'schieben') b.mesh.position.addScaledVector(axis, value);
    else {
      const point = vec(track.punkt);
      q4.setFromAxisAngle(axis, value * Math.PI / 180);
      b.mesh.position.sub(point).applyQuaternion(q4).add(point);
      b.mesh.quaternion.premultiply(q4);
    }
  }

  function pose(t) {
    const c = step;
    for (const i of c.moving) {
      bodies[i].mesh.position.copy(bodies[i].seat);
      bodies[i].mesh.quaternion.identity();
    }
    if (c.flip) c.place(c.flip.from.clone().slerp(c.flip.to, smooth(clamp((t - c.flip.start) / FLIP))));
    for (const p of c.parts) p.apply(t);
    if (c.preview) {
      const u = clamp((t - c.preview.start) / (reduced ? FADE : PREVIEW / 2));
      c.preview.look.opacity(u);
      c.preview.look.light(reduced ? 0 : .2 * Math.sin(Math.PI * clamp((t - c.preview.start) / PREVIEW)));
    }
    if (c.twist) {
      const u = clamp((t - c.twist.start) / TIGHTEN);
      for (const [b, axis] of c.twist.nodes) b.mesh.quaternion.setFromAxisAngle(axis, reduced ? 0 : smooth(u) * Math.PI);
      c.twist.look.light(.45 * Math.sin(Math.PI * u));
    }
    for (const p of c.pulses) p.look.light(.3 * Math.sin(Math.PI * 2 * clamp((t - p.start) / (p.end - p.start))) ** 2);
    for (const art of ['drehen', 'schieben']) {           // turn about the own axis first, then shift
      for (const m of c.motion) {
        const u = clamp((t - m.start) / (m.end - m.start));
        const x = (m.smooth ? smooth(u) : u) * m.stages, at = Math.min(Math.floor(x), m.stages - 1);
        const f = m.smooth ? x - at : smooth(x - at);
        for (const track of m.tracks) {
          if (track.art !== art) continue;
          const value = track.werte[at] + (track.werte[at + 1] - track.werte[at]) * f;
          for (const i of track.n) move(bodies[i], track, value);
        }
      }
    }
    renderer.shadowMap.needsUpdate = dirty = true;
  }

  // ------------------------------------------------------------ camera
  let home = null, flight = null, moved = false, free = 1;       // free: share of the height without controls

  function viewOf(s, all, flip) {
    const focus = s.kamera.fokus || (s.vorschau && !s.geist ? s.vorschau : all);
    const points = [...new Set([...focus, ...s.teile.filter((e) => !e.gruppe).flatMap((e) => e.n)])].flatMap((i) => bodies[i].corners);
    const low = all.flatMap((i) => bodies[i].corners);
    if (!reduced) {
      for (const e of s.teile) {
        if (e.art === 'wachsen' || e.art === 'erscheinen') continue;
        e.n.forEach((i, k) => {
          const off = vec(e.v[e.v.length > 1 ? k : 0]).multiplyScalar(.75);
          for (const c of bodies[i].corners) points.push(c.clone().add(off));
        });
      }
    }
    const turned = points.map((p) => p.clone().applyMatrix4(model.matrix));
    if (flip) {                                           // both positions fit into the picture
      const size = new THREE.Box3().setFromPoints(turned).getBoundingSphere(new THREE.Sphere());
      for (const y of [-.55, .55]) turned.push(size.center.clone().addScaledVector(Y, y * size.radius));
    }
    const floor = Math.min(...low.map((p) => p.clone().applyMatrix4(model.matrix).y));
    const h = THREE.MathUtils.degToRad(s.kamera.hoehe), a = THREE.MathUtils.degToRad(s.kamera.seite);
    const dir = new THREE.Vector3(Math.cos(h) * Math.cos(a), Math.sin(h), -Math.cos(h) * Math.sin(a));   // CAD z up -> y up
    return { points: turned, dir, floor, factor: s.kamera.faktor };
  }

  function fit(view) {
    const right = new THREE.Vector3().crossVectors(Y, view.dir).normalize();
    const up = new THREE.Vector3().crossVectors(view.dir, right);
    const target = new THREE.Box3().setFromPoints(view.points).getCenter(new THREE.Vector3());
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * MARGIN, rows = tan * free;
    let distance = 0;
    for (let round = 0; round < 3; round += 1) {          // centre the projected outline, then take the distance
      const side = [Infinity, -Infinity], rise = [Infinity, -Infinity];
      distance = 0;
      for (const p of view.points) {
        const d = p.clone().sub(target), z = d.dot(view.dir), x = d.dot(right), y = d.dot(up);
        distance = Math.max(distance, z + Math.abs(x) / (tan * camera.aspect), z + Math.abs(y) / rows);
        side[0] = Math.min(side[0], x); side[1] = Math.max(side[1], x);
        rise[0] = Math.min(rise[0], y); rise[1] = Math.max(rise[1], y);
      }
      if (round < 2) target.addScaledVector(right, (side[0] + side[1]) / 2).addScaledVector(up, (rise[0] + rise[1]) / 2);
    }
    return { target, dir: view.dir.clone(), distance: distance * view.factor };
  }

  function put(view) {
    controls.target.copy(view.target);
    camera.position.copy(view.target).addScaledVector(view.dir, view.distance);
    camera.lookAt(view.target);
    dirty = true;
  }

  /** The swing of the last drag ends here, it must not turn the next view. */
  function still() {
    const at = camera.position.clone(), target = controls.target.clone();
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = !reduced;
    controls.target.copy(target);
    camera.position.copy(at);
    camera.lookAt(target);
  }

  function goHome(fly) {
    still();
    rest = performance.now() - rolled < PAUSE;
    home = fit(step.view);
    controls.minDistance = home.distance * .2;
    controls.maxDistance = home.distance * 4;
    moved = false;
    const radius = home.distance * .6;
    ground.position.set(home.target.x, step.view.floor - .0008, home.target.z);
    ground.scale.setScalar(radius * 3);
    key.target.position.copy(home.target);
    key.position.copy(home.target).add(new THREE.Vector3(-.5, 1.5, .55).applyAxisAngle(Y, Math.atan2(home.dir.x, home.dir.z)).multiplyScalar(radius));
    Object.assign(key.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: radius * .1, far: radius * 4 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias = radius * .004;
    layDashes(home.distance);
    renderer.shadowMap.needsUpdate = true;
    camera.near = home.distance * .02;
    camera.far = home.distance * 12;
    camera.updateProjectionMatrix();
    if (!fly || reduced) { flight = null; put(home); return; }
    const offset = camera.position.clone().sub(controls.target);
    const distance = offset.length() || home.distance;
    const from = new THREE.Spherical().setFromVector3(offset), to = new THREE.Spherical().setFromVector3(home.dir);
    const turn = THREE.MathUtils.euclideanModulo(to.theta - from.theta + Math.PI, 2 * Math.PI) - Math.PI;
    flight = { at: 0, target: controls.target.clone(), from, to, turn, distance };
  }

  function flyOn(dt) {
    flight.at = Math.min(1, flight.at + dt / CAMERA);
    const u = smooth(flight.at), at = new THREE.Spherical(1, flight.from.phi + (flight.to.phi - flight.from.phi) * u, flight.from.theta + flight.turn * u);
    put({ target: flight.target.clone().lerp(home.target, u), dir: new THREE.Vector3().setFromSpherical(at), distance: flight.distance + (home.distance - flight.distance) * u });
    if (flight.at >= 1) flight = null;
  }
  // The hand takes the camera over as soon as it moves; a tap alone does not stop the way to the step.
  const takeOver = () => { flight = null; moved = true; }, down = new Map();
  canvas.addEventListener('pointerdown', (event) => { down.set(event.pointerId, event); });
  canvas.addEventListener('pointermove', (event) => {
    const from = down.get(event.pointerId);
    if (from && Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) > TAP) takeOver();
  });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (event) => { down.delete(event.pointerId); });
  // A trackpad goes on rolling for a while: what began before the new step must not stop the way to its view.
  let rolled = -Infinity, rest = false;
  canvas.addEventListener('wheel', (event) => {
    rest = rest && event.timeStamp - rolled < PAUSE;
    rolled = event.timeStamp;
    if (rest) { event.preventDefault(); event.stopImmediatePropagation(); } else takeOver();      // else the browser zooms the page
  }, { passive: false, capture: true });
  controls.addEventListener('change', () => { dirty = true; });

  // ------------------------------------------------------------ loop
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));   // it changes with the zoom of the browser
    renderer.setSize(w, h, false);
    const { top, bottom } = inset();
    camera.aspect = w / h;
    free = clamp((h - top - bottom) / h, .2, 1);
    camera.setViewOffset(w, h, 0, (bottom - top) / 2, w, h);       // the step stands in the middle of the free part
    if (step && !moved) goHome(false);
    dirty = true;
  }
  new ResizeObserver(resize).observe(canvas);
  canvas.addEventListener('webglcontextrestored', () => { renderer.shadowMap.needsUpdate = dirty = true; });

  let last = 0;
  function frame(now) {
    const dt = clamp((now - last) / 1000, 0, .1);         // a slow frame delays the film, it does not skip it
    last = now;
    if (flight) flyOn(dt);
    else if (controls.enabled) controls.update();
    if (playing) {
      time = Math.min(step.duration, time + dt * speed);
      if (time >= step.duration) playing = false;
      pose(time);
      onFrame?.(status());
    }
    if (dirty && step) {
      renderer.render(scene, camera);
      dirty = false;
      for (const o of stale.splice(0)) o.dispose();
    }
  }
  const status = () => ({ time, duration: step?.duration || 0, playing });

  // ------------------------------------------------------------ small pictures for the parts list
  const small = lit();
  const smallCamera = new THREE.PerspectiveCamera(FOV, 1, .001, 20);
  function thumbnail([indices, target]) {
    const group = new THREE.Group();
    for (const i of indices) {
      const b = bodies[i], mesh = new THREE.Mesh(b.mesh.geometry, b.base);
      mesh.position.copy(b.seat);
      group.add(mesh);
    }
    const box = new THREE.Box3().setFromPoints(indices.flatMap((i) => bodies[i].corners));
    const ball = box.getBoundingSphere(new THREE.Sphere());
    const size = box.getSize(new THREE.Vector3());
    // long parts along z are seen from the side
    const dir = new THREE.Vector3(size.x > size.z * 1.6 ? .35 : .75, .55, size.x > size.z * 1.6 ? .9 : .6).normalize();
    smallCamera.position.copy(ball.center).addScaledVector(dir, ball.radius / Math.sin(THREE.MathUtils.degToRad(FOV / 2)) * .96);
    smallCamera.near = ball.radius * .05;
    smallCamera.far = ball.radius * 20;
    smallCamera.lookAt(ball.center);
    smallCamera.updateProjectionMatrix();
    small.scene.add(group);
    const ratio = renderer.getPixelRatio(), px = Math.min(target.width, canvas.width, canvas.height) / ratio;
    const draws = indices.map((i) => [bodies[i].mesh.geometry, { ...bodies[i].mesh.geometry.drawRange }]);
    for (const [g] of draws) g.setDrawRange(0, Infinity);
    renderer.setViewport(0, 0, px, px);
    renderer.setScissor(0, 0, px, px);
    renderer.setScissorTest(true);
    renderer.render(small.scene, smallCamera);
    const side = px * ratio;
    target.getContext('2d').drawImage(canvas, 0, canvas.height - side, side, side, 0, 0, target.width, target.height);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, canvas.clientWidth, canvas.clientHeight);
    for (const [g, r] of draws) g.setDrawRange(r.start, r.count);
    small.scene.remove(group);
  }

  return {
    get status() { return status(); },
    get speed() { return speed; },
    set speed(v) { speed = v; },
    /** Small pictures for a list of [body indices, 2D canvas]. The stage is drawn again in the same task, so it never shows them. */
    thumbnails(list) {
      list.forEach(thumbnail);
      if (list.length && step) renderer.render(scene, camera);
    },
    open() {
      open = true;
      last = performance.now();
      resize();
      renderer.setAnimationLoop(frame);
    },
    close() {
      open = false;
      playing = false;
      renderer.setAnimationLoop(null);
    },
    show(index, { play = true } = {}) {
      const first = step === null;
      step = compile(index);
      time = play ? 0 : step.duration;
      playing = play;
      goHome(!first && open);
      pose(time);
      if (first) renderer.render(scene, camera);
      onFrame?.(status());
    },
    seek(t) { playing = false; time = clamp(t, 0, step.duration); pose(time); onFrame?.(status()); },
    play() { if (time >= step.duration) time = 0; playing = true; pose(time); onFrame?.(status()); },
    pause() { playing = false; onFrame?.(status()); },
    resetView() { goHome(true); },
    turn(dTheta, dPhi) {
      const offset = camera.position.clone().sub(controls.target), at = new THREE.Spherical().setFromVector3(offset);
      at.theta += dTheta;
      at.phi = clamp(at.phi + dPhi, .05, Math.PI - .05);
      flight = null; moved = true;
      put({ target: controls.target.clone(), dir: offset.setFromSpherical(at).normalize(), distance: at.radius });
    },
    zoom(factor) {
      const offset = camera.position.clone().sub(controls.target), distance = offset.length();
      flight = null; moved = true;
      put({ target: controls.target.clone(), dir: offset.normalize(), distance: clamp(distance / factor, controls.minDistance, controls.maxDistance) });
    },
    /** Read access for tests: bodies on the stage, camera, offset of a body from its seat in mm and its turn in degrees. */
    visibleNodes: () => bodies.filter((b) => b.mesh.visible && b.mesh.material.opacity > .2).map((b) => b.name),
    camera: () => [...camera.position.toArray(), ...controls.target.toArray()],
    offsetOf: (name) => { const b = bodies.find((x) => x.name === name); return b.mesh.position.distanceTo(b.seat) * 1000; },
    turnOf: (name) => THREE.MathUtils.radToDeg(bodies.find((x) => x.name === name).mesh.quaternion.angleTo(new THREE.Quaternion())),
    /** Offset in mm and turn in degrees as vectors (turn: axis times angle up to 180°), opacity and colour (0–255) drawn. */
    stateOf: (name) => {
      const { seat, mesh } = bodies.find((x) => x.name === name), { x, y, z, w } = mesh.quaternion;
      const angle = THREE.MathUtils.radToDeg(2 * Math.atan2(Math.hypot(x, y, z), Math.abs(w))) * (w < 0 ? -1 : 1);
      return { shift: mesh.position.clone().sub(seat).multiplyScalar(1000).toArray(),
        turn: new THREE.Vector3(x, y, z).setLength(1).multiplyScalar(x || y || z ? angle : 0).toArray(), opacity: mesh.visible ? mesh.material.opacity : 0,
        colour: mesh.material.color.clone().convertLinearToSRGB().toArray().map((v) => 255 * v) };
    },
  };
}
