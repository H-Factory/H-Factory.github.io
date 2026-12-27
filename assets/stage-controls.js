import { Spherical, Vector3 } from 'three';

const TURN = Math.PI / 18, ZOOM = 1.15;
const KEYS = {
  ArrowLeft: [-TURN, 0], ArrowRight: [TURN, 0], ArrowUp: [0, -TURN], ArrowDown: [0, TURN],
  '+': ZOOM, '=': ZOOM, '-': 1 / ZOOM,
};
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function nudge(controls, change) {
  const camera = controls.object;
  if (typeof change === 'number') {
    if (!controls.enableZoom) return;
    if (camera.isOrthographicCamera) {
      camera.zoom = clamp(camera.zoom * change, controls.minZoom, controls.maxZoom);
      camera.updateProjectionMatrix();
    } else {
      const offset = new Vector3().subVectors(camera.position, controls.target);
      offset.setLength(clamp(offset.length() / change, controls.minDistance, controls.maxDistance));
      camera.position.addVectors(controls.target, offset);
    }
  } else {
    const offset = new Vector3().subVectors(camera.position, controls.target);
    const at = new Spherical().setFromVector3(offset);
    at.theta += change[0];
    at.phi = clamp(at.phi + change[1], Math.max(.01, controls.minPolarAngle), Math.min(Math.PI - .01, controls.maxPolarAngle));
    camera.position.addVectors(controls.target, offset.setFromSpherical(at));
    camera.lookAt(controls.target);
  }
  controls.update();
  controls.dispatchEvent({type: 'change'});
}

export function stageInput(controls, canvas, {busy = () => false} = {}) {
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  const arrows = 'ArrowLeft ArrowRight ArrowUp ArrowDown';
  canvas.setAttribute('aria-keyshortcuts', controls.enableZoom ? arrows + ' Plus Minus' : arrows);
  canvas.style.touchAction = 'pan-y';
  let chosen = false;
  canvas.addEventListener('pointerdown', () => { chosen = true; });
  canvas.addEventListener('pointerleave', () => { chosen = false; });
  canvas.addEventListener('wheel', event => {
    if (!chosen && !event.ctrlKey) event.stopImmediatePropagation();
  }, {capture: true});
  canvas.addEventListener('keydown', event => {
    const change = KEYS[event.key];
    if (!change || (typeof change === 'number' && !controls.enableZoom)) return;
    if (busy() || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    controls.dispatchEvent({type: 'start'});
    nudge(controls, change);
    controls.dispatchEvent({type: 'end'});
  });
}
