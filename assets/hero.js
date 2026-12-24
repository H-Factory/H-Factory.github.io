// Z1 at dusk. All dimensions in the scene are metres, Y up. The title image,
// WebGL canvas and projected station labels share one fixed 16:10 frame.
const view = document.querySelector('.hero .cell-view');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const wide = matchMedia('(min-width: 821px)');
const duration = 8;
const clamp = x => Math.max(0, Math.min(1, x));
function ease(x) {
  x = clamp(x);
  return x * x * (3 - 2 * x);
}

function mount() {
  delete view.dataset.static;
  const events = new AbortController();
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: events.signal });
  const canvas = view.querySelector('#hero-stage');
  const control = view.querySelector('.stage-motion');
  const hero = view.closest('.hero');
  const list = hero.querySelector('.cell-steps');
  const buttons = [...list.querySelectorAll('button')];
  const caption = hero.querySelector('.step-name');
  const overlay = view.querySelector('.live-pins');
  const still = [...view.querySelectorAll('.still-pins span')];
  const points = JSON.parse(view.dataset.points);
  const label = i => buttons[i].querySelector('span').textContent;
  let active = -1, station = 0, stage, cancelled = false, previousStep;

  function markStep() {
    buttons.forEach((button, i) => {
      const current = i === (active < 0 ? previousStep : active);
      button.classList.toggle('current', current);
      if (current) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    caption.textContent = label(active < 0 ? station : active);
  }

  function select(index) {
    active = index;
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === active)));
    still.forEach((pin, i) => pin.classList.toggle('active', i === active));
    markStep();
    stage?.select(active);
  }
  buttons.forEach((button, i) => {
    button.disabled = false;
    // Scrolling the strip under a stationary mouse must not finish the film.
    on(button, 'pointermove', e => {
      if (e.pointerType === 'mouse' && (e.movementX || e.movementY) && active !== i) select(i);
    });
    on(button, 'focus', () => select(i));
    on(button, 'click', () => select(i));
  });
  on(list, 'pointerleave', e => {
    if (e.pointerType !== 'mouse' || active < 0) return;
    const focused = buttons.indexOf(document.activeElement);
    select(focused >= 0 && buttons[focused].matches(':focus-visible') ? focused : -1);
  });
  on(list, 'focusout', e => { if (!list.contains(e.relatedTarget)) select(-1); });
  on(document, 'pointerdown', e => { if (active >= 0 && !list.contains(e.target)) select(-1); });
  on(document, 'keydown', e => { if (e.key === 'Escape') select(-1); });
  select(-1);

  function showStep(index, progress) {
    list.style.setProperty('--progress', progress);
    if (previousStep === index) return;
    previousStep = index;
    station = Math.max(0, index);
    buttons.forEach((button, i) => {
      button.classList.toggle('waiting', i > index);
    });
    markStep();
  }

  const source = view.querySelector('source');
  function fallback() {
    cancelled = true;
    stage?.dispose();
    stage = null;
    delete window.z1Stage;
    delete view.dataset.live;
    view.dataset.static = '';
    source?.remove();
    control.hidden = true;
    view.style.removeProperty('--yard-light');
    overlay.replaceChildren();
    showStep(buttons.length - 1, 1);
    previousStep = -1;
    station = 0;
    select(active);
  }

  on(window, 'pagehide', event => {
    fallback();
    events.abort();
    if (event.persisted && source) view.querySelector('picture').prepend(source);
  });
  on(motion, 'change', e => { if (e.matches) fallback(); });
  on(canvas, 'webglcontextlost', fallback);
  if (!view.dataset.model || motion.matches || navigator.connection?.saveData || !window.WebGL2RenderingContext) {
    fallback();
    return;
  }

  showStep(-1, 0);
  async function start() {
    if (cancelled) return;
    let renderer, model;
    try {
      const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
      if (!context) return fallback();
      const [THREE, { GLTFLoader }, { RoomEnvironment }] = await Promise.all([
        import('three'), import('three/addons/loaders/GLTFLoader.js'), import('three/addons/environments/RoomEnvironment.js')
      ]);
      if (cancelled) return;
      model = (await new GLTFLoader().loadAsync(view.dataset.model)).scene;
      // Let input and paint run between mesh decoding and GPU setup.
      await new Promise(resolve => setTimeout(resolve, 0));
      if (cancelled) return release(model);
      renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: true });
      const supported = renderer.extensions.has('EXT_color_buffer_float') && renderer.capabilities.maxSamples >= 4;
      const passes = wide.matches && supported ? await loadPasses().catch(() => null) : null;
      if (cancelled) {
        release(model);
        renderer.dispose();
        return;
      }
      const ui = { passes, view, canvas, control, overlay, points, showStep, fallback, clear: () => select(-1) };
      stage = makeStage(THREE, RoomEnvironment, renderer, model, ui);
      if (supported && !passes) on(wide, 'change', async () => {
        if (!wide.matches || ui.passes || cancelled) return;
        ui.passes = await loadPasses().catch(() => null);
        stage?.redraw();
      });
      stage.select(active);
      window.z1Stage = { capture: stage.capture, bounds: stage.bounds };
    } catch (error) {
      if (model && !stage) release(model);
      if (!stage) renderer?.dispose();
      fallback();
    }
  }
  const idle = () => window.requestIdleCallback ? requestIdleCallback(start, { timeout: 1800 }) : setTimeout(start, 80);
  if (document.readyState === 'complete') idle();
  else on(window, 'load', idle);
}

function release(scene) {
  const resources = new Set();
  scene.traverse(item => {
    if (item.geometry) resources.add(item.geometry);
    if (item.material) {
      resources.add(item.material);
      for (const value of Object.values(item.material)) if (value?.isTexture && !value.isRenderTargetTexture) resources.add(value);
    }
    if (item.shadow) resources.add(item.shadow);
  });
  resources.forEach(item => item.dispose());
}

// Load the optional passes only on wide screens. The two capture frames always
// use the same path, even if the live animation dropped it to meet its budget.
async function loadPasses() {
  const [{ GTAOPass }, { RenderPass }, { OutputPass }] = await Promise.all([
    import('three/addons/postprocessing/GTAOPass.js'),
    import('three/addons/postprocessing/RenderPass.js'),
    import('three/addons/postprocessing/OutputPass.js')
  ]);
  return { GTAOPass, RenderPass, OutputPass };
}

function occlusion(T, { GTAOPass, RenderPass, OutputPass }, renderer, scene, camera) {
  const color = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: 4 });
  const beauty = new RenderPass(scene, camera);
  const output = new OutputPass();
  output.renderToScreen = true;
  // Resolve MSAA in linear space. Convert straight RGB, then restore the
  // premultiplied coverage expected by the composited WebGL canvas.
  output.material.fragmentShader = output.material.fragmentShader
    .replace('// tone mapping', 'gl_FragColor.rgb /= max(gl_FragColor.a, 0.00001);')
    .replace(/}\s*$/, 'gl_FragColor.rgb *= gl_FragColor.a; }');

  const ao = new GTAOPass(scene, camera, 1, 1, undefined,
    { radius: .34, thickness: .28, distanceFallOff: .72, scale: 1.65, samples: 15 },
    { radius: 5, samples: 12 });
  ao.output = GTAOPass.OUTPUT.Off;
  // Supply the pass's own target explicitly. A single overrideMaterial would
  // put the cut roof back into the depth map and shade the transparent floor.
  const buffer = ao.normalRenderTarget;
  ao.setGBuffer(buffer.depthTexture, buffer.texture);
  const normals = new Map(), surfaces = [], excluded = [], paints = new Set();
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    const m = mesh.material;
    if (!m.isMeshStandardMaterial || m.transparent || m.userData.unshaded) {
      excluded.push(mesh);
      return;
    }
    const key = m.side + ':' + !!m.clippingPlanes;
    if (!normals.has(key)) normals.set(key, new T.MeshNormalMaterial({ side: m.side, clippingPlanes: m.clippingPlanes }));
    surfaces.push({ mesh, original: m, normal: normals.get(key) });
    paints.add(m);
  });
  // Apply AO only to solid surfaces, before the transparent and emissive
  // details are drawn. No screen-space multiply across the silhouette.
  for (const paint of paints) {
    paint.onBeforeCompile = shader => {
      shader.uniforms.contactMap = { value: ao.gtaoMap };
      shader.fragmentShader = 'uniform sampler2D contactMap;\n' + shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        'outgoingLight *= mix(0.13, 1.0, texelFetch(contactMap, ivec2(gl_FragCoord.xy), 0).r);\n#include <opaque_fragment>');
    };
    paint.needsUpdate = true;
  }
  let clear = false;
  // A slow computer keeps this path without the contact shade: same colours, same blending, half the work.
  function render(width, height, shade = true) {
    if (color.width !== width || color.height !== height) {
      color.setSize(width, height);
      ao.setSize(width, height);
      clear = false;
    }
    if (shade) contact();
    else if (!clear) {
      renderer.setRenderTarget(ao.pdRenderTarget);
      renderer.setClearColor(0xffffff, 1);
      renderer.clear();
      renderer.setClearColor(0, 0);
    }
    clear = !shade;
    beauty.render(renderer, null, color);
    output.render(renderer, null, color);
  }
  function contact() {
    const hidden = excluded.filter(mesh => mesh.visible);
    const shadows = renderer.shadowMap.autoUpdate;
    try {
      hidden.forEach(mesh => { mesh.visible = false; });
      for (const item of surfaces) item.mesh.material = item.normal;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(buffer);
      renderer.render(scene, camera);
    } finally {
      renderer.shadowMap.autoUpdate = shadows;
      for (const item of surfaces) item.mesh.material = item.original;
      hidden.forEach(mesh => { mesh.visible = true; });
    }
    ao.render(renderer);
  }
  function dispose() {
    renderer.setRenderTarget(null);
    for (const paint of paints) {
      // Drop the compiled variant and its reference to the old AO texture.
      paint.dispose();
      delete paint.onBeforeCompile;
      paint.needsUpdate = true;
    }
    normals.forEach(m => m.dispose());
    ao.gtaoMaterial.dispose();
    ao.blendMaterial.dispose();
    ao.dispose();
    color.dispose();
    output.dispose();
  }
  return { render, dispose };
}

// The closed leaves, their hinges and the clearances come from the same model.
function rig(T, model) {
  const box = object => new T.Box3().setFromObject(object);
  const corners = ({ min, max }) => [min.x, max.x].flatMap(x => [min.y, max.y].flatMap(y =>
    [min.z, max.z].map(z => new T.Vector3(x, y, z))));
  const shell = box(model);
  const { x: length, y: height, z: width } = shell.getSize(new T.Vector3());
  const floor = box(model.getObjectByName('shell__boden')).max.y;
  const reel = new T.Vector3(-width * .80, 0, -width * .19);
  const radius = width * .074;
  const body = corners(shell);
  const spool = corners(new T.Box3(
    reel.clone().add(new T.Vector3(-radius, 0, -radius)),
    reel.clone().add(new T.Vector3(radius, 2 * radius, radius))));
  const doors = [0, 1].map(index => {
    const group = 'door_' + index + '__';
    const leaf = box(model.getObjectByName(group + 'blech_salbei'));
    const pivot = new T.Group();
    pivot.position.set(leaf.min.x, 0, index ? leaf.min.z : leaf.max.z);
    const parts = model.children.filter(m => m.name.startsWith(group));
    model.add(pivot);
    for (const part of parts) pivot.attach(part);
    return { pivot, corners: corners(box(pivot)).map(p => p.sub(pivot.position)) };
  });

  const camera = new T.PerspectiveCamera(34, 1.6, .25, length * 3);
  const aim = new T.Vector3(), point = new T.Vector3();
  const projected = { door: 0, post: 0 };
  const radians = T.MathUtils.degToRad;
  function compose(opened, swept, { x, y, scroll, zoom, pan }) {
    const azimuth = radians(-54 + 5 * swept + x * 1.4);
    const elevation = radians(13 + swept + y + scroll * 2);
    aim.set(length * (.36 - swept * .03) + pan, height * .42, -width / 2);
    camera.position.setFromSphericalCoords(length * (1.09 - .27 * swept - zoom * .025),
      Math.PI / 2 - elevation, azimuth).add(aim);
    camera.lookAt(aim);
    camera.zoom = 1;
    camera.clearViewOffset();
    camera.updateMatrixWorld();

    let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
    function include(p) {
      p.project(camera);
      left = Math.min(left, p.x);
      right = Math.max(right, p.x);
      bottom = Math.min(bottom, p.y);
      top = Math.max(top, p.y);
    }
    for (const p of body) include(point.copy(p));
    // The near leaf ends edge-on to the camera. Beyond that it covers the winder.
    const swing = ease(swept * 2);
    doors.forEach(({ pivot, corners }, index) => {
      pivot.rotation.y = radians((index ? -100 : 100) * opened + (index ? -65 : 47) * swing);
      pivot.updateMatrixWorld();
      for (const p of corners) include(point.copy(p).applyMatrix4(pivot.matrixWorld));
    });
    // The doors stay in [.145, .935]. Below the headline the reel can move
    // a little farther left as the camera moves in.
    const door = left;
    for (const p of spool) include(point.copy(p));
    left = Math.min(door, left + .095 * swept * (right - left));
    const scale = Math.min(1.58 / (right - left), 1.76 / (top - bottom));
    camera.zoom = scale;
    camera.setViewOffset(1.6, 1, .8 * (scale * (right + left) / 2 - .08), -scale * (top + bottom) / 4, 1.6, 1);
    projected.post = .54 + (right - left) * scale / 4;
    projected.door = projected.post - (right - door) * scale / 2;
  }
  return { length, width, height, floor, reel, radius, camera, compose, projected };
}

// Shared linear light profile for the strips and their reflections.
function lightProfile(T) {
  const data = new Uint8Array(128 * 4);
  for (let i = 0; i < 128; i++) {
    const d = Math.abs(2 * i / 127 - 1);
    const light = 255 * (.6 * Math.exp(-18 * d) + .4 * (1 - d) ** 2);
    data.set([light, light, light, 255], i * 4);
  }
  const map = new T.DataTexture(data, 1, 128);
  map.minFilter = map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function glaze(T, geometry, profile, warm, material) {
  // Use the glass itself for the bounce from the chamber lights, including
  // the raised hatch. A rectangle would also light the cutout for the box.
  const { position } = geometry.attributes;
  const { min, max } = geometry.boundingBox;
  const uv = new T.BufferAttribute(new Float32Array(position.count * 2), 2);
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, .5, .5 * (position.getY(i) - min.y) / (max.y - min.y));
  }
  geometry.setAttribute('uv', uv);
  material.color.copy(warm);
  material.emissive.copy(warm);
  material.emissiveMap = profile;
  material.envMapIntensity = .38;
  material.opacity = .24;
}

// Project the actual chamfered light gate onto the wall once. Only the rim
// casts a halo, leaving the cell ID legible against the dark centre.
function portalGlow(T, lamp, color, white) {
  const box = new T.Box3().setFromObject(lamp);
  const pad = (box.max.z - box.min.z) * .24;
  box.expandByScalar(pad);
  const size = box.getSize(new T.Vector3());
  const mask = document.createElement('canvas');
  mask.width = 128;
  mask.height = Math.round(mask.width * size.y / size.z);
  const ctx = mask.getContext('2d');
  const { index, attributes } = lamp.geometry;
  const p = new T.Vector3();
  for (let i = 0; i < index.count; i++) {
    p.fromBufferAttribute(attributes.position, index.getX(i)).applyMatrix4(lamp.matrixWorld);
    const x = (p.z - box.min.z) * mask.width / size.z;
    const y = (box.max.y - p.y) * mask.height / size.y;
    if (i % 3) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.fillStyle = ctx.shadowColor = white;
  for (const blur of [6, 24]) {
    ctx.shadowBlur = blur;
    ctx.fill();
  }
  const halo = new T.Mesh(new T.PlaneGeometry(size.z, size.y), new T.MeshBasicMaterial({
    color, map: new T.CanvasTexture(mask), transparent: true, depthWrite: false, blending: T.AdditiveBlending
  }));
  halo.rotation.y = -Math.PI / 2;
  box.getCenter(halo.position);
  halo.position.x = box.min.x + pad - .002;
  return halo;
}

function makeStage(T, RoomEnvironment, renderer, model, ui) {
  const { view, canvas, control, overlay, points, showStep, fallback } = ui;
  const hero = view.closest('.hero');
  const scene = new T.Scene();
  const { length, width, height, floor, reel, radius, camera, compose, projected } = rig(T, model);
  const vec = (...args) => new T.Vector3(...args);
  const token = name => getComputedStyle(view).getPropertyValue('--c-' + name).trim();
  const copperTone = new T.Color(token('copper'));
  const warm = copperTone.clone().lerp(new T.Color(token('ivory')), .28);
  const profile = lightProfile(T);
  const stations = points.map(point => {
    const anchor = model.userData.anchors[point.station];
    if (!anchor) throw new Error('Station mismatch');
    const pin = document.createElement('span');
    pin.className = 'cell-pin';
    pin.textContent = point.n;
    overlay.append(pin);
    return { point: { ...point, pos_mm: anchor }, pin, center: vec(...anchor).multiplyScalar(.001), parts: [] };
  });
  const first = stations.find(s => s.point.station === 'wickelstation').center;
  const lastBay = Math.max(...stations.map(s => s.center.x));
  renderer.setClearColor(0, 0);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.localClippingEnabled = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const room = new RoomEnvironment();
  const generator = new T.PMREMGenerator(renderer);
  const studio = generator.fromScene(room);
  generator.dispose();
  room.dispose();
  scene.environment = studio.texture;
  scene.environmentIntensity = .16;
  const sky = new T.HemisphereLight(0xfff0da, 0x375142, .46);
  scene.add(model, sky);
  const key = new T.DirectionalLight(0xffe6bc, 1.25);
  key.position.set(-width, length, width);
  key.target.position.set(length / 2, 0, -width / 2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  const extent = length * .63;
  Object.assign(key.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: .5, far: length * 2.5 });
  key.shadow.normalBias = .008;
  key.shadow.bias = -.00025;
  const rim = new T.DirectionalLight(0xcbe3ff, 1.35);
  rim.position.set(length * .6, height * .4, -width * 3);
  const rake = new T.DirectionalLight(0xf5edda, 1.02);
  rake.position.set(-length, height, width);
  const gate = new T.PointLight(0xffd095, 8, width * 1.4);
  gate.position.set(first.x * .38, height * .71, -width / 2);
  const spot = new T.PointLight(0xffdaac, 0, width * .76);
  scene.add(key, key.target, rim, rake, gate, spot);

  const cut = new T.Plane(vec(1, 0, 0), 0);
  const sliced = [], windows = [], originals = new Set();
  const box = name => new T.Box3().setFromObject(model.getObjectByName(name));
  const base = box('base__licht');
  const ceiling = box('ceiling__licht');
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    originals.add(mesh.material);
    const [group, role] = mesh.name.split('__');
    const m = mesh.material = mesh.material.clone();
    const station = stations.find(s => s.point.station === group || s.point.station + '_2' === group);
    const panel = role === 'licht' || role === 'kammerlicht';
    mesh.castShadow = mesh.receiveShadow = !m.transparent && !panel;
    m.shadowSide = T.DoubleSide; // The export omits the backs of fixed parts.
    if (['front', 'roof', 'rail'].includes(group)) {
      sliced.push(mesh);
      m.clippingPlanes = [cut];
      m.clipShadows = true;
    }
    if (m.transparent) {
      m.depthWrite = false;
      m.roughness = .13;
      m.metalness = .38;
      m.envMap = studio.texture;
      m.envMapIntensity = .68;
      if (group.startsWith('door_')) windows.push(m);
      else if (station) glaze(T, mesh.geometry, profile, warm, m);
    } else if (panel) {
      m.userData.unshaded = true;
      if (['ceiling', 'portal', 'base'].includes(group) || station) {
        m.emissive.copy(copperTone);
        m.emissiveIntensity = 3.6;
      } else {
        m.emissive.setHex(0xffdfa5);
        m.emissiveIntensity = 2.7;
      }
    } else if (role === 'container_skin') {
      // The Z1 lettering follows the pressed folds of the actual steel skin.
      m.color.set(token('sage')).multiplyScalar(group === 'roof' ? .64 : .86);
    } else if (role === 'copper') {
      m.color.copy(copperTone).multiply(copperTone);
      m.roughness = .48;
      m.emissive.copy(m.color);
      m.emissiveIntensity = .15;
    } else if (group === 'end') {
      if (role === 'schrift_hell') {
        m.emissive.copy(warm);
        m.emissiveIntensity = 2;
      } else m.color.set(token('deep-2'));
    } else if (station) {
      m.emissive.copy(m.color).multiply(warm);
    }
    if (station) {
      const falloff = 1 - .46 * ease((mesh.position.x - first.x) / (length - first.x));
      station.parts.push({ material: m, color: m.color.clone(), panel, role, falloff });
    }
  });
  originals.forEach(m => m.dispose());
  if (stations.some(s => !s.parts.length)) throw new Error('Station mismatch');
  const covers = model.getObjectByName('covers__blech_hell').material;
  const enamel = covers.color.clone();
  const shade = new T.Color(token('sage')).multiplyScalar(.24);
  covers.emissive.copy(enamel);
  const deck = model.getObjectByName('shell__boden').material;
  const lining = model.getObjectByName('shell__blech_hell').material;
  const dusk = new T.Color(token('dusk'));

  const steel = new T.MeshStandardMaterial({ color: 0x889188, metalness: .65, roughness: .36 });
  const kick = new T.MeshStandardMaterial({ color: token('dusk') });
  const edgeMaterial = new T.MeshBasicMaterial({ color: 0xffebbf });
  const edge = new T.Group();
  scene.add(edge);
  for (const z of [0, -width]) {
    const line = new T.Mesh(new T.BoxGeometry(.022, height - floor, .022), edgeMaterial);
    line.position.set(0, (height + floor) / 2, z);
    edge.add(line);
  }
  const cap = new T.Mesh(new T.BoxGeometry(.022, .022, width), edgeMaterial);
  cap.position.set(0, height, -width / 2);
  edge.add(cap);

  // Feather the shadow catcher and warm spill to zero before the edge of the frame.
  const mask = document.createElement('canvas');
  mask.width = mask.height = 256;
  const pen = mask.getContext('2d');
  const fade = pen.createRadialGradient(128, 128, 0, 128, 128, 128);
  fade.addColorStop(0, token('white'));
  fade.addColorStop(.52, token('pearl'));
  fade.addColorStop(1, 'transparent');
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 256, 256);
  const soft = new T.CanvasTexture(mask);
  function ground(width, depth, x, z, material) {
    const plane = new T.Mesh(new T.PlaneGeometry(width, depth), material);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(x, -.008, z);
    scene.add(plane);
    return plane;
  }
  const shadow = new T.ShadowMaterial({ opacity: .53, color: 0x071e18, depthWrite: false });
  shadow.onBeforeCompile = shader => {
    shader.uniforms.fadeMap = { value: soft };
    shader.vertexShader = 'varying vec2 floorUV;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n floorUV = uv;');
    shader.fragmentShader = 'varying vec2 floorUV; uniform sampler2D fadeMap;\n' +
      shader.fragmentShader.replace('#include <tonemapping_fragment>', 'gl_FragColor.a *= texture2D(fadeMap, floorUV).a;\n#include <tonemapping_fragment>');
  };
  ground(length * 1.4, width * 2, length / 2, -width / 2, shadow).receiveShadow = true;
  // Contact shade beneath the rails, including the side facing away from the key.
  const contact = new T.MeshBasicMaterial({ map: soft, color: 0x051510, transparent: true, opacity: .8, depthWrite: false });
  for (const z of [-.78, -.22]) ground(length * 1.28, width * 1.2, length / 2, z * width, contact);
  ground(width, width * 1.45, width * .22, -width / 2, contact);
  // Light through the glass widens into a trapezoid. Penumbra and falloff
  // increase with distance. Keep the floor transparent beyond the beam.
  const spill = new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { aperture: { value: 0 }, warm: { value: new T.Color(0xffbd62) } },
    vertexShader: `
      varying vec2 floorUV;
      void main() {
        floorUV = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 floorUV;
      uniform float aperture;
      uniform vec3 warm;
      void main() {
        float d = 1. - floorUV.x;
        float halfWidth = mix(.16, .22, aperture) * (1. + d * .58);
        float edge = (.015 + .109 * d) * (.85 + aperture * .48);
        float across = abs(floorUV.y - .5);
        float beam = 1. - smoothstep(halfWidth - edge, halfWidth + edge, across);
        float reach = length(vec2(d, across * 1.58));
        float falloff = (1. - smoothstep(.02, .98, reach)) * smoothstep(0., .08, d);
        gl_FragColor = vec4(warm * 1.22, beam * falloff * (.32 + .26 * aperture));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  ground(width * .86, width * 2, -width * .39, -width / 2, spill).renderOrder = 1;

  const glow = new T.MeshBasicMaterial({ color: copperTone, transparent: true, alphaMap: profile,
    blending: T.AdditiveBlending, depthWrite: false, opacity: .74 });
  function strip(bounds, size, z) {
    const band = new T.Mesh(new T.PlaneGeometry(bounds.max.x - bounds.min.x, size), glow);
    bounds.getCenter(band.position);
    band.position.z = z;
    scene.add(band);
    return band;
  }
  for (const z of [ceiling.min.z, ceiling.max.z]) strip(ceiling, height * .105, z);
  const reflection = strip(base, width * .24, base.max.z + width * .055);
  reflection.position.y = floor + .002;
  reflection.rotation.x = -Math.PI / 2;
  scene.add(portalGlow(T, model.getObjectByName('portal__licht'), copperTone, token('white')));

  const copper = new T.MeshStandardMaterial({ color: token('copper'), metalness: .48,
    roughness: .29, emissive: 0xff9a4f, emissiveIntensity: .28 });
  copper.userData.unshaded = true;
  const spool = new T.Group();
  spool.position.copy(reel);
  spool.scale.setScalar(radius);
  scene.add(spool);
  function turn(r, h, y, material) {
    const part = new T.Mesh(new T.CylinderGeometry(r, r, h, 32), material);
    part.position.y = y;
    part.castShadow = part.receiveShadow = true;
    spool.add(part);
  }
  const winding = copper.clone();
  winding.emissiveIntensity = .08;
  turn(1, .12, .06, steel);
  turn(1, .12, 1.65, steel);
  turn(.32, .17, 1.72, kick);
  turn(.76, 1.47, .86, winding);
  const coil = new T.TorusGeometry(.77, .06, 6, 32);
  for (let i = 0; i < 12; i++) {
    const loop = new T.Mesh(coil, copper);
    loop.rotation.x = Math.PI / 2;
    loop.position.y = .19 + .12 * i;
    spool.add(loop);
  }
  ground(radius * 4.4, radius * 4, reel.x, reel.z, contact);
  const tip = new T.Mesh(new T.SphereGeometry(.044, 16, 12), new T.MeshBasicMaterial({ color: 0xfff3cf }));
  const pulse = new T.PointLight(0xffbf89, 0, .54);
  scene.add(tip, pulse);
  const lane = first.z * .54;
  const onFloor = (x, z = lane) => vec(x, floor + .018, z);
  const feed = new T.CatmullRomCurve3([
    reel.clone().add(vec(radius * .77, radius, 0)), vec(reel.x + radius * 1.6, .035, reel.z - radius),
    vec(reel.x * .58, .018, lane), vec(-floor * 1.5, .03, lane), onFloor(0), onFloor(first.x * .6),
    onFloor(first.x - .14), onFloor(first.x, lane - .14), onFloor(first.x, first.z)
  ]);
  function run(path, segments) {
    const geometry = new T.TubeGeometry(path, segments, .015, 8);
    scene.add(new T.Mesh(geometry, copper));
    return amount => {
      const rings = Math.floor(segments * amount);
      geometry.setDrawRange(0, rings * 48);
      if (amount > 0 && amount < 1) {
        tip.visible = true;
        path.getPointAt(rings / segments, tip.position);
        pulse.position.copy(tip.position);
        pulse.position.y += .06;
        pulse.intensity = .22;
      }
    };
  }
  const mainWire = run(feed, 144);
  const aisle = run(new T.LineCurve3(onFloor(first.x - .14), onFloor(lastBay - .14)), 192);
  const wire = stations.map(({ center }) => center === first ? null : run(new T.CatmullRomCurve3([
    onFloor(center.x - .14), onFloor(center.x, lane - .14), onFloor(center.x, center.z)
  ]), 24));

  const events = new AbortController();
  const on = (target, type, fn) => target.addEventListener(type, fn, { passive: true, signal: events.signal });
  let active = -1, paused = false, visible = false, frame = 0, last = 0, time = 0;
  let disposed = false, recording = false, effects, broken = false, slow = 0, warmup = 4;
  function bypass() {
    effects?.dispose();
    effects = null;
  }
  const movement = { x: 0, y: 0, scroll: 0, zoom: 0, pan: 0 };
  const target = { ...movement };
  const project = vec();
  const step = (7.5 - 3.2) / (stations.length - 1);

  function bounds() {
    const rect = canvas.getBoundingClientRect();
    return { door: rect.left + rect.width * projected.door, post: rect.left + rect.width * projected.post, time };
  }

  function updateControl() {
    const action = time >= duration ? 'repeat' : paused ? 'resume' : 'pause';
    control.dataset.action = action;
    control.title = control.querySelector(`[data-action=${action}]`).textContent.trim();
  }

  function draw(t) {
    const opened = ease((t - .6) / 1.3);
    const swept = ease((t - 1.8) / 2.2);
    compose(opened, swept, movement);
    cut.constant = .02 - swept * (length + .04);
    sliced.forEach(o => { o.visible = swept < 1; });
    edge.visible = swept > 0 && swept < 1;
    edge.position.x = -cut.constant;
    // Keep the exterior studio lighting until the cut reveals the workshop.
    scene.environmentIntensity = .16 - .09 * swept;
    sky.intensity = .46 - .16 * swept;
    key.intensity = 1.25 - .52 * swept;
    rim.intensity = 1.35 * (1 - swept);
    rake.intensity = 1.05 - .65 * swept;
    gate.intensity = 8.5 - 6.7 * swept;
    covers.color.copy(enamel).multiplyScalar(.42).lerp(shade, swept);
    covers.emissiveIntensity = .24 * (1 - swept);
    lining.color.copy(enamel).multiplyScalar(1 - .52 * swept);
    deck.color.copy(dusk).multiplyScalar(.72 - .27 * swept);
    deck.roughness = .33 + .43 * swept;
    windows.forEach(m => {
      m.emissive.setHex(0xffbd66);
      m.emissiveIntensity = 1.45 * (1 - opened);
      m.opacity = .34 - .16 * opened;
    });
    spill.uniforms.aperture.value = opened;
    if (opened !== previousOpening) {
      view.style.setProperty('--yard-light', String(1 - .53 * opened));
      previousOpening = opened;
    }

    const progress = (t - 3.2) / step;
    const current = Math.max(-1, Math.floor(progress));
    showStep(Math.min(current, stations.length - 1), clamp(progress / (stations.length - 1)));
    const focus = active >= 0 ? active : t < 7.95 ? current : -1;
    spot.intensity = 0;
    tip.visible = false;
    pulse.intensity = 0;
    mainWire(clamp((t - 2) / .6));
    aisle(clamp((t - 2.6) / .6));
    stations.forEach(({ parts, center, pin }, i) => {
      const lit = ease((progress - i) * 1.65);
      const muted = active >= 0 && active !== i;
      const emphasis = i !== focus ? 0 : active >= 0 ? 1 : Math.sin(Math.PI * clamp(progress - i));
      const intensity = muted ? .36 : .42 + .58 * lit;
      if (emphasis) {
        spot.position.copy(center);
        spot.position.y -= height * .14;
        spot.position.z += width * .26;
        spot.intensity = 1.25 * emphasis;
      }
      parts.forEach(({ material, color, panel, role, falloff }) => {
        material.color.copy(color).multiplyScalar(intensity);
        const light = muted ? .09 : lit * falloff + emphasis;
        if (panel) material.emissiveIntensity = .15 + light * 3.4;
        else if (material.transparent) material.emissiveIntensity = .12 + light * 5;
        else if (role === 'blech_hell') material.emissiveIntensity = .08 + light * 1.5;
        else material.emissiveIntensity = .17 * intensity + .12 * emphasis;
      });
      wire[i]?.(lit);
      pin.hidden = i > current;
      pin.classList.toggle('active', i === active);
      project.copy(center).project(camera);
      // Transform-only motion keeps the labels out of the layout shift score.
      const left = (project.x + 1) * 50, top = (1 - project.y) * 50;
      pin.style.translate = left + 'cqw ' + (top * 5 / 8) + 'cqw';
      if (recording) stations[i].anchor = { left: +left.toFixed(4), top: +top.toFixed(4) };
    });
    if (ui.passes && wide.matches && !broken) {
      try {
        effects ??= occlusion(T, ui.passes, renderer, scene, camera);
        effects.render(canvas.width, canvas.height, slow < 12 || recording);
        return;
      } catch (error) {
        if (recording) throw error;
        broken = true;
      }
    }
    bypass();
    renderer.render(scene, camera);
  }

  function tick(now) {
    frame = 0;
    if (disposed || document.hidden || !visible || recording) return;
    const dt = last ? Math.min((now - last) / 1000, .15) : 0;
    // Ignore initial shader compilation and the first frame after a pause. One hiccup is no slow computer.
    if (effects && slow < 12 && dt && --warmup <= 0) slow = Math.max(0, slow + (dt > .04 ? 1 : -1));
    last = now;
    if (!paused && time < duration) {
      time = Math.min(duration, time + dt);
      if (time === duration) updateControl();
    }
    let changing = false;
    // Keep the poster camera until the closed image has dissolved.
    if (!paused && time > .32) for (const axis of Object.keys(target)) {
      const diff = target[axis] - movement[axis];
      if (Math.abs(diff) < .0005) movement[axis] = target[axis];
      else {
        changing = true;
        movement[axis] += diff * (1 - Math.exp(-5 * dt));
      }
    }
    try {
      if (canvas.width !== desiredWidth) {
        renderer.setSize(desiredWidth, desiredWidth * 5 / 8, false);
        warmup = 4;
      }
      draw(time);
    } catch (error) {
      return fallback();
    }
    if (control.hidden) {
      updateControl();
      view.dataset.live = '';
      control.hidden = false;
    }
    if (changing || (!paused && time < duration)) redraw();
    else last = 0;
  }

  function redraw() {
    if (!frame && !disposed && visible && !document.hidden && !recording) frame = requestAnimationFrame(tick);
  }
  function scrollTarget() {
    target.scroll = clamp(-hero.getBoundingClientRect().top / hero.offsetHeight);
  }
  function visibility() {
    last = 0;
    if (!visible || document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else {
      scrollTarget();
      redraw();
    }
  }
  const viewport = new IntersectionObserver(entries => {
    const entry = entries.at(-1);
    visible = entry.isIntersecting;
    visibility();
  });
  viewport.observe(hero);
  on(document, 'visibilitychange', visibility);
  let desiredWidth = canvas.width, previousOpening;
  function measure() {
    if (recording) return;
    const ratio = Math.min(devicePixelRatio || 1, wide.matches ? 2 : 1.5);
    desiredWidth = Math.max(8, Math.floor(canvas.clientWidth * ratio / 8) * 8);
    scrollTarget();
    redraw();
  }
  const resize = new ResizeObserver(measure);
  resize.observe(canvas);
  on(wide, 'change', measure);
  measure();
  on(window, 'pointermove', e => {
    if (!visible || document.hidden || paused || e.pointerType !== 'mouse') return;
    target.x = 2 * clamp(e.clientX / innerWidth) - 1;
    target.y = 1 - 2 * clamp(e.clientY / innerHeight);
    redraw();
  });
  on(document.documentElement, 'pointerleave', () => { if (!paused) { target.x = target.y = 0; redraw(); } });
  on(window, 'scroll', () => {
    if (!visible || document.hidden) return;
    scrollTarget();
    if (!paused) redraw();
  });

  function select(index) {
    if (active === index) return;
    active = index;
    if (active >= 0) {
      // Direct navigation takes precedence over the introduction.
      time = duration;
      paused = false;
      showStep(stations.length - 1, 1);
      updateControl();
    }
    target.zoom = active < 0 ? 0 : 1;
    target.pan = active < 0 ? 0 : (stations[active].center.x - length / 2) * .03;
    redraw();
  }
  on(control, 'click', () => {
    if (time >= duration) {
      ui.clear();
      time = 0;
      paused = false;
      for (const axis of Object.keys(movement)) movement[axis] = 0;
      showStep(-1, 0);
    } else paused = !paused;
    updateControl();
    last = 0;
    redraw();
  });

  function capture(at) {
    if (!ui.passes || !wide.matches) throw new Error('Poster capture requires desktop GTAO and MSAA');
    recording = true;
    active = -1;
    for (const key of Object.keys(movement)) movement[key] = 0;
    renderer.setSize(1600, 1000, false);
    draw(at === 'end' ? duration : at);
    return {
      png: canvas.toDataURL('image/png'),
      frame: [canvas.width, canvas.height], gtao: Boolean(effects),
      camera: camera.matrixWorld.toArray(), view: camera.matrixWorldInverse.toArray(),
      projection: camera.projectionMatrix.toArray(),
      pins: stations.map(({ point, anchor }) => ({ ...point, ...anchor }))
    };
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    events.abort();
    resize.disconnect();
    viewport.disconnect();
    bypass();
    release(scene);
    studio.dispose();
    renderer.dispose();
  }
  return { select, dispose, capture, redraw, bounds };
}

if (view) {
  mount();
  window.addEventListener('pageshow', event => { if (event.persisted) mount(); });
}
