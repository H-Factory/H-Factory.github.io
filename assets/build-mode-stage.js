import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const LEAD = .5, TAIL = .5, FLY = 1.15, SCREW = 1.7, GROW = 1.6, FADE = .7, FLIP = 1.4, PULSE = .8, TIGHTEN = 1.1, MOVE = 1.1,
  TURN = 1.5, PREVIEW = 1.8, CAMERA = .9;
const TAP = 6;
const PAUSE = 250;
const STAGGER = 1.1;
const THREAD = .42;
const TURNS = 4;
const FOV = 28, MARGIN = .84;
const DASHES = 40;
const Y = new THREE.Vector3(0, 1, 0);

const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const smooth = (u) => u * u * (3 - 2 * u);
const land = (u) => 1 - (1 - u) ** 3;
const vec = (v) => new THREE.Vector3().fromArray(v);

export async function createStage({ canvas, glb, names, steps, reduced, inset, onFrame }) {
  const css = getComputedStyle(canvas);
  const colour = (token) => new THREE.Color(css.getPropertyValue(token).trim());
  const paper = colour('--c-studio-stage'), glow = colour('--c-ivory'), ink = colour('--c-umbra');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0, 0);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const lit = () => {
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
  renderer.shadowMap.autoUpdate = false;
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.ShadowMaterial({ opacity: .16 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  const model = new THREE.Group();
  const lines = new THREE.Group();
  model.add(lines);
  scene.add(ground, model);

  const camera = new THREE.PerspectiveCamera(FOV, 1, .01, 20);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !reduced;

  const gltf = await new GLTFLoader().loadAsync(glb);
  const byName = new Map(), outlines = new Map();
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
    const ends = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(
      (i & 1 ? box.max : box.min).x, (i & 2 ? box.max : box.min).y, (i & 4 ? box.max : box.min).z));
    if (!outlines.has(mesh.geometry)) outlines.set(mesh.geometry, new THREE.EdgesGeometry(mesh.geometry, 38));
    const edges = new THREE.LineSegments(outlines.get(mesh.geometry), edgeLook.calm);
    mesh.add(edges);
    const body = { name, mesh, edges, ends, home: mesh.position.clone(), seat: new THREE.Vector3(), turn: new THREE.Quaternion(), base: matte(mesh.material), count: mesh.geometry.index.count };
    settle(body);
    return body;
  });
  function settle(b, place) {
    b.seat.copy(place ? vec(place.p) : b.home);
    if (place) b.turn.fromArray(place.q); else b.turn.identity();
    b.corners = b.ends.map((c) => c.clone().applyQuaternion(b.turn).add(b.seat));
    b.centre = new THREE.Box3().setFromPoints(b.corners).getCenter(new THREE.Vector3());
  }
  for (const b of bodies) {
    b.mesh.visible = false;
    b.mesh.castShadow = b.mesh.receiveShadow = true;
    model.add(b.mesh);
  }
  const derived = new Map();
  function shared(base, kind) {
    const id = `${base.uuid}:${kind}`;
    if (!derived.has(id)) {
      const m = base.clone();
      m.color.lerp(paper, kind === 'calm' ? .36 : .5);
      if (kind !== 'calm') Object.assign(m, { transparent: true, opacity: kind === 'glass' ? .25 : .13, depthWrite: false });
      derived.set(id, m);
    }
    return derived.get(id);
  }

  let step = null, time = 0, playing = false, speed = 1, dirty = true, open = false;
  let own = [], stale = [];

  function lively(indices, glass = [], thin = false) {
    const set = new Map(), line = edgeLook.live.clone();
    own.push(line);
    for (const i of indices) {
      const { base, mesh } = bodies[i];
      if (glass.includes(i)) {
        mesh.material = shared(base, 'glass');
        mesh.castShadow = false;
        bodies[i].edges.material = thin ? edgeLook.glass : line;
        continue;
      }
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

  const pens = [];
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

  function entry(e, start, glass, built) {
    const off = e.art === 'abnehmen';
    const kind = off ? 'off' : reduced ? 'fade' : { stecken: 'fly', schrauben: 'screw', wachsen: 'grow', erscheinen: 'fade' }[e.art];
    const nodes = e.n.map((i) => bodies[i]);
    const offsets = nodes.map((_, k) => vec(e.v[e.v.length > 1 ? k : 0]));
    const single = e.v.length === 1 && kind !== 'screw';
    const each = { fly: FLY, off: FLY, screw: SCREW, grow: GROW, fade: FADE }[kind];
    const stagger = single || kind === 'fade' || nodes.length < 2 ? 0 : Math.min(.28, STAGGER / (nodes.length - 1));
    const look = lively(e.n, glass), gone = (e.weg || []).map((i) => [bodies[i], built.has(i)]);
    let guides = [];
    if (kind === 'fly' || kind === 'screw' || off && !reduced) {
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
        b.mesh.visible = off || u > 0;
        shown = Math.max(shown, u);
        if (kind === 'fly') b.mesh.position.copy(b.seat).addScaledVector(offsets[k], 1 - smooth(land(u)));
        if (off) b.mesh.position.copy(b.seat).addScaledVector(offsets[k], reduced ? Number(u === 1) : smooth(u));
        if (kind === 'screw') {
          const near = clamp(u / .4), drive = clamp((u - .4) / .6);
          b.mesh.position.copy(b.seat).addScaledVector(offsets[k], u < .4 ? 1 - (1 - THREAD) * smooth(near) : THREAD * (1 - drive));
          b.mesh.quaternion.setFromAxisAngle(vec(e.achse[k]), drive * TURNS * 2 * Math.PI).multiply(b.turn);
        }
        if (kind === 'grow') b.edges.visible = u === 1;
        if (kind === 'grow') b.mesh.geometry.setDrawRange(0, u < 1 ? Math.ceil(b.count / 3 * smooth(u)) * 3 : Infinity);
        if (guides[k]) {
          guides[k].visible = u > 0 && u < 1;
          guides[k].material.opacity = Math.sin(Math.PI * clamp(u)) ** .5;
        }
      });
      for (const [b, before] of gone) b.mesh.visible = t < (off ? item.start : item.end) && (before || b.mesh.visible);
      look.opacity(off || kind === 'grow' ? 1 : clamp(shown / (kind === 'fade' ? 1 : .18)));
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

  function work(f, start, glass) {
    const coils = f.wachsen.map(({ n, von, stuecke }) => [bodies[n], von, stuecke]), last = f.zeit.length - 1;
    const pieces = f.faden.map((n) => bodies[n]), rest = f.stueck === null ? null : bodies[f.stueck];
    lively([...f.n, ...f.faden, ...(rest ? [f.stueck] : []), ...f.wachsen.map(({ n }) => n)], glass, true);
    for (const i of f.n) bodies[i].mesh.visible = true;
    const base = vec(f.basis).divideScalar(1e6), corner = (state, k) => new THREE.Vector3().fromArray(f.strecke[state], 3 * k).divideScalar(1e6);
    const stretch = ({ mesh, edges }, from, to) => {
      const way = to.clone().sub(from), length = way.length();
      edges.visible = false;
      mesh.visible = length > 1e-6;
      if (!mesh.visible) return;
      mesh.position.copy(from);
      mesh.scale.set(1, 1000 * length, 1);
      mesh.quaternion.setFromUnitVectors(Y, way.normalize());
    };
    const apply = (u) => {
      const x = f.zurueck ? 1 - u : u;
      let at = 0, high = last - 1;
      while (at < high) { const mid = (at + high + 1) >> 1; if (f.zeit[mid] <= x) at = mid; else high = mid - 1; }
      const part = clamp((x - f.zeit[at]) / (f.zeit[at + 1] - f.zeit[at])), wire = pieces.map((_, k) => k).concat(pieces.length)
        .map((k) => corner(at, k).lerp(corner(at + 1, k), part));
      const shift = wire.at(-1).clone().sub(base), state = at + (part === 1 ? 1 : 0);
      for (const i of f.n) bodies[i].mesh.position.copy(bodies[i].seat).add(shift);
      pieces.forEach((piece, k) => stretch(piece, wire[k], wire[k + 1]));
      if (rest) {
        const end = corner(state, 0);
        if (f.drehung) {
          const { punkt, achse, winkel } = f.drehung, turn = THREE.MathUtils.degToRad(winkel[at] + (winkel[at + 1] - winkel[at]) * part - winkel[state]);
          end.sub(vec(punkt)).applyAxisAngle(vec(achse), turn).add(vec(punkt));
        }
        stretch(rest, end, wire[0]);
      }
      for (const [coil, from, count] of coils) {
        const done = clamp(state - from, 0, count);
        coil.mesh.visible = done > 0;
        coil.edges.visible = done === count;
        coil.mesh.geometry.setDrawRange(0, done < count ? Math.round(coil.count / 3 * (done + .5) / (count + 1)) * 3 : Infinity);
      }
    };
    return { start, end: start + (reduced ? FADE : f.dauer), apply: (t) => apply(reduced ? 1 : clamp((t - start) / f.dauer)) };
  }

  function compile(index) {
    const s = steps[index], before = steps[index - 1];
    stale.push(...own);
    own = [];
    lines.clear();
    const places = new Map((s.stellung || []).map((place) => [place.n, place]));
    bodies.forEach((b, i) => {
      settle(b, places.get(i));
      b.mesh.visible = false;
      b.mesh.position.copy(b.seat);
      b.mesh.scale.set(1, 1, 1);
      b.mesh.quaternion.copy(b.turn);
      b.mesh.geometry.setDrawRange(0, Infinity);
      b.edges.visible = true;
    });
    for (const { index, shift, stretch } of s.offsets || []) {
      const { mesh } = bodies[index];
      mesh.position.add(vec(shift));
      mesh.scale.x = stretch;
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
    const built = new Set(s.vorher);
    for (const e of s.teile) {
      const item = entry(e, t, s.glass, built);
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
    if (s.fuehrung) {
      c.hand = work(s.fuehrung, s.fuehrung.mit && c.motion.length ? c.motion[0].start : t, s.durchsichtig);
      t = Math.max(t, c.hand.end);
    }
    for (const p of c.pulses) t = Math.max(t, p.end);
    c.duration = t + (parts.length ? Math.max(TAIL, PULSE) : TAIL);

    const all = [...s.vorher, ...s.teile.flatMap((e) => e.n), ...(s.vorschau || []), ...(s.geist || [])];
    showMarks(s.marken || [], new Map(s.teile.filter((e) => e.art === 'abnehmen').flatMap((e) => e.n.map((i) => [i, vec(e.v[0])]))));
    const centre = new THREE.Box3().setFromPoints(all.flatMap((i) => bodies[i].corners)).getCenter(new THREE.Vector3());
    c.place = (q) => { model.quaternion.copy(q); model.position.copy(centre).sub(centre.clone().applyQuaternion(q)); model.updateMatrix(); };
    c.turned = turned;
    c.place(turned);
    c.view = viewOf(s, all, c.flip);
    return c;
  }

  const board = canvas.parentElement.appendChild(Object.assign(document.createElement('div'), { className: 'bm-marks' }));
  let marks = [];
  function showMarks(list, offs) {
    marks = list.map(({ p, text, mit }) => [vec(p), Object.assign(document.createElement('span'), { textContent: text }), bodies[mit], offs.get(mit)]);
    board.replaceChildren(...marks.map(([, label]) => label));
  }
  function placeMarks() {
    if (!marks.length) return;
    const { clientWidth: w, clientHeight: h } = canvas, at = new THREE.Vector3(), taken = [];
    const upper = inset().top + 4, stage = canvas.getBoundingClientRect();
    const buttons = [...document.querySelectorAll('.bm-top button')].map((b) => b.getBoundingClientRect())
      .map((r) => [r.left - stage.left, r.right - stage.left, r.bottom - stage.top]).filter(([, , b]) => b > upper);
    for (const [point, label, body, off] of marks) {
      at.copy(point);
      if (body) at.sub(body.seat).sub(off).add(body.mesh.position);
      at.applyMatrix4(model.matrixWorld).project(camera);
      const x = (at.x + 1) / 2 * w, y = (1 - at.y) / 2 * h, half = label.offsetWidth / 2, high = label.offsetHeight + 12;
      label.hidden = at.z > 1 || x < 0 || x > w || y < 0 || y > h;
      const left = clamp(x, half + 4, Math.max(half + 4, w - half - 4));
      let top = Math.max(upper + high, y);
      for (const [l, r, b] of buttons) if (left + half > l && left - half < r) top = Math.max(top, b + high);
      const meets = (at) => taken.find(([l, r, b]) => left + half > l && left - half < r && Math.abs(at - b) < high - 8);
      const spot = top;
      for (let hit = meets(top); hit; hit = meets(top)) top = hit[2] - high + 6;
      if (top < upper + high || buttons.some(([l, r, b]) => left + half > l && left - half < r && top < b + high)) {
        top = spot;
        for (let hit = meets(top); hit; hit = meets(top)) top = hit[2] + high - 6;
      }
      label.style.setProperty('--stem', `${(9 + Math.max(0, y - top)).toFixed(1)}px`);
      label.style.zIndex = top < spot ? 0 : 1;
      if (!label.hidden) taken.push([left - half, left + half, top]);
      label.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px) translate(-50%, -100%)`;
    }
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
      bodies[i].mesh.quaternion.copy(bodies[i].turn);
    }
    if (c.hand) c.hand.apply(t);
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
    for (const art of ['drehen', 'schieben']) {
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

  let home = null, flight = null, moved = false, free = 1;

  function viewOf(s, all, flip) {
    const focus = s.kamera.fokus || (s.vorschau && !s.geist ? s.vorschau : all);
    const close = s.farbig && s.kamera.fokus;
    const points = (close ? focus : [...new Set([...focus, ...s.teile.filter((e) => !e.gruppe).flatMap((e) => e.n)])]).flatMap((i) => bodies[i].corners);
    const low = all.flatMap((i) => bodies[i].corners);
    for (const e of s.teile) {
      if (e.art === 'abnehmen') for (const i of e.n) for (const c of bodies[i].corners) points.push(c.clone().add(vec(e.v[0])));
    }
    if (!reduced && !close) {
      for (const e of s.teile) {
        if (e.art === 'wachsen' || e.art === 'erscheinen') continue;
        e.n.forEach((i, k) => {
          const off = vec(e.v[e.v.length > 1 ? k : 0]).multiplyScalar(.75);
          for (const c of bodies[i].corners) points.push(c.clone().add(off));
        });
      }
    }
    const turned = points.map((p) => p.clone().applyMatrix4(model.matrix));
    if (flip) {
      const size = new THREE.Box3().setFromPoints(turned).getBoundingSphere(new THREE.Sphere());
      for (const y of [-.55, .55]) turned.push(size.center.clone().addScaledVector(Y, y * size.radius));
    }
    const floor = Math.min(...low.map((p) => p.clone().applyMatrix4(model.matrix).y));
    const h = THREE.MathUtils.degToRad(s.kamera.hoehe), a = THREE.MathUtils.degToRad(s.kamera.seite);
    const dir = new THREE.Vector3(Math.cos(h) * Math.cos(a), Math.sin(h), -Math.cos(h) * Math.sin(a));
    return { points: turned, dir, floor, factor: s.kamera.faktor, left: s.kamera.links };
  }

  function fit(view) {
    const right = new THREE.Vector3().crossVectors(Y, view.dir).normalize();
    const up = new THREE.Vector3().crossVectors(view.dir, right);
    const target = new THREE.Box3().setFromPoints(view.points).getCenter(new THREE.Vector3());
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * MARGIN, rows = tan * free;
    let distance = 0, width = 0;
    for (let round = 0; round < 3; round += 1) {
      const side = [Infinity, -Infinity], rise = [Infinity, -Infinity];
      distance = 0;
      for (const p of view.points) {
        const d = p.clone().sub(target), z = d.dot(view.dir), x = d.dot(right), y = d.dot(up);
        distance = Math.max(distance, z + Math.abs(x) / (tan * camera.aspect), z + Math.abs(y) / rows);
        side[0] = Math.min(side[0], x); side[1] = Math.max(side[1], x);
        rise[0] = Math.min(rise[0], y); rise[1] = Math.max(rise[1], y);
      }
      width = (side[1] - side[0]) / 2;
      if (round < 2) target.addScaledVector(right, (side[0] + side[1]) / 2).addScaledVector(up, (rise[0] + rise[1]) / 2);
    }
    distance *= view.factor;
    if (view.left) target.addScaledVector(right, Math.max(0, distance * tan * camera.aspect - width));
    return { target, dir: view.dir.clone(), distance };
  }

  function put(view) {
    controls.target.copy(view.target);
    camera.position.copy(view.target).addScaledVector(view.dir, view.distance);
    camera.lookAt(view.target);
    dirty = true;
  }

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
  const takeOver = () => { flight = null; moved = true; }, down = new Map();
  canvas.addEventListener('pointerdown', (event) => { down.set(event.pointerId, event); });
  canvas.addEventListener('pointermove', (event) => {
    const from = down.get(event.pointerId);
    if (from && Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) > TAP) takeOver();
  });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (event) => { down.delete(event.pointerId); });
  let rolled = -Infinity, rest = false;
  canvas.addEventListener('wheel', (event) => {
    rest = rest && event.timeStamp - rolled < PAUSE;
    rolled = event.timeStamp;
    if (rest) { event.preventDefault(); event.stopImmediatePropagation(); } else takeOver();
  }, { passive: false, capture: true });
  controls.addEventListener('change', () => { dirty = true; });

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    const { top, bottom } = inset();
    camera.aspect = w / h;
    free = clamp((h - top - bottom) / h, .2, 1);
    camera.setViewOffset(w, h, 0, (bottom - top) / 2, w, h);
    if (step && !moved) goHome(false);
    dirty = true;
  }
  new ResizeObserver(resize).observe(canvas);
  canvas.addEventListener('webglcontextrestored', () => { renderer.shadowMap.needsUpdate = dirty = true; });

  let last = 0;
  function frame(now) {
    const dt = clamp((now - last) / 1000, 0, .1);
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
      placeMarks();
      dirty = false;
      for (const o of stale.splice(0)) o.dispose();
    }
  }
  const status = () => ({ time, duration: step?.duration || 0, playing });

  const small = lit();
  const smallCamera = new THREE.PerspectiveCamera(FOV, 1, .001, 20);
  function thumbnail([indices, target]) {
    const group = new THREE.Group();
    for (const i of indices) {
      const b = bodies[i], mesh = new THREE.Mesh(b.mesh.geometry, b.base);
      mesh.position.copy(b.home);
      group.add(mesh);
    }
    const box = new THREE.Box3().setFromPoints(indices.flatMap((i) => bodies[i].ends.map((c) => c.clone().add(bodies[i].home))));
    const ball = box.getBoundingSphere(new THREE.Sphere());
    const size = box.getSize(new THREE.Vector3());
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
    visibleNodes: () => bodies.filter((b) => b.mesh.visible && b.mesh.material.opacity > .2).map((b) => b.name),
    camera: () => [...camera.position.toArray(), ...controls.target.toArray()],
    reach: () => Math.max(...bodies.filter((b) => b.mesh.visible).flatMap((b) => b.ends.flatMap((c) => {
      const p = b.mesh.localToWorld(c.clone()).project(camera);
      return [Math.abs(p.x), Math.abs(p.y)];
    }))),
    endsOf: (name) => {
      const { mesh } = bodies.find((x) => x.name === name);
      return mesh.visible ? [new THREE.Vector3(), new THREE.Vector3(0, mesh.scale.y / 1000, 0).applyQuaternion(mesh.quaternion)]
        .map((v) => v.add(mesh.position).multiplyScalar(1000).toArray()) : null;
    },
    offsetOf: (name) => { const b = bodies.find((x) => x.name === name); return b.mesh.position.distanceTo(b.seat) * 1000; },
    turnOf: (name) => { const b = bodies.find((x) => x.name === name); return THREE.MathUtils.radToDeg(b.mesh.quaternion.angleTo(b.turn)); },
    stateOf: (name) => {
      const { seat, mesh } = bodies.find((x) => x.name === name), { x, y, z, w } = mesh.quaternion;
      const angle = THREE.MathUtils.radToDeg(2 * Math.atan2(Math.hypot(x, y, z), Math.abs(w))) * (w < 0 ? -1 : 1);
      return { shift: mesh.position.clone().sub(seat).multiplyScalar(1000).toArray(),
        turn: new THREE.Vector3(x, y, z).setLength(1).multiplyScalar(x || y || z ? angle : 0).toArray(), opacity: mesh.visible ? mesh.material.opacity : 0,
        colour: mesh.material.color.clone().convertLinearToSRGB().toArray().map((v) => 255 * v) };
    },
  };
}
