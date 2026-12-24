// Shared input rules of every 3D stage (PRD section 5): the page keeps scrolling over a stage,
// and arrow keys, plus and minus do what dragging and the wheel do.
import { Spherical, Vector3 } from 'three';

const TURN = Math.PI / 18, ZOOM = 1.15;
const KEYS = {
  ArrowLeft: [-TURN, 0], ArrowRight: [TURN, 0], ArrowUp: [0, -TURN], ArrowDown: [0, TURN],
  '+': ZOOM, '=': ZOOM, '-': 1 / ZOOM,
};
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** Turn the camera around the target (radians) or zoom by a factor, inside the limits of `controls`. */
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

/** `busy` may veto the keys, for example while walking through the yard. */
export function stageInput(controls, canvas, {busy = () => false} = {}) {
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application'); // screen readers hand the arrow keys on
  canvas.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight ArrowUp ArrowDown Plus Minus');
  canvas.style.touchAction = 'pan-y'; // OrbitControls sets "none", which traps the finger on phones
  let chosen = false; // the wheel zooms after a click on the stage; before that it scrolls the page
  canvas.addEventListener('pointerdown', () => { chosen = true; });
  canvas.addEventListener('pointerleave', () => { chosen = false; });
  canvas.addEventListener('wheel', event => {
    if (!chosen && !event.ctrlKey) event.stopImmediatePropagation();
  }, {capture: true});
  canvas.addEventListener('keydown', event => {
    const change = KEYS[event.key];
    if (!change || busy() || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    controls.dispatchEvent({type: 'start'});
    nudge(controls, change);
    controls.dispatchEvent({type: 'end'});
  });
}
