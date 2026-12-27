import { operatingPoint, pairField, position, phaseCurrents, wrap } from './motor-model.js';

const byId = id => document.getElementById('ml-' + id);
const data = JSON.parse(byId('data').textContent);
const { t, locale } = window.siteI18n;
const format = [0, 1, 2, 3].map(digits => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }));
const num = (n, digits = 1) => format[digits].format(n);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const dial = document.querySelector('.ml-dial');
const teeth = [...dial.querySelectorAll('.ml-tooth')];
const meters = [...document.querySelectorAll('.ml-currents div')].map(node => ({
  phase: node.querySelector('strong').textContent, value: node.querySelector('b'), bar: node.querySelector('i'),
}));
const poles = [...dial.querySelectorAll('.ml-pole text')];
const buttons = [...document.querySelectorAll('.ml-pairs button')];
const steps = buttons.map(button => pairField(data.axes, button.value));
const lessons = [...document.querySelectorAll('.ml-lessons button')];
const turns = byId('turns');
const current = byId('current');
const run = byId('run');
const pitch = 360 / data.detents;
let angle = 0;
let field = steps[0];
let step = 0;
let lastCurrent = data.current;
let point;
let frame;
let running = false;
let settleTarget = null;
let drag = null;

function updatePoint() {
  const amps = current.valueAsNumber;
  if (amps) lastCurrent = amps;
  point = operatingPoint(data, turns.valueAsNumber, amps);
  byId('count').textContent = turns.value;
  byId('amps').textContent = num(amps) + ' A';
  current.setAttribute('aria-valuetext', byId('amps').textContent);
  byId('speed').textContent = point.speed === null ? t('aus') : num(point.speed, 0) + ' min⁻¹';
  byId('torque').textContent = num(point.torque, 3) + ' N·m';
  byId('heat').textContent = num(point.heat, 2) + ' W';
  byId('off').setAttribute('aria-pressed', String(!amps));
  buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(!!amps && step === i)));
  paintField();
}

function paintField() {
  const active = point.torque > 0;
  const arrows = byId('field');
  arrows.setAttribute('transform', 'rotate(' + field / data.pairs + ')');
  arrows.style.opacity = active ? Math.min(1, 0.5 + point.torque * 2.5) : 0;
  const phases = phaseCurrents(data, field);
  for (const { phase, value, bar } of meters) {
    const amps = current.valueAsNumber * phases[phase];
    const rounded = Math.round(amps * 10) / 10 || 0;
    const label = (rounded > 0 ? '+' : '') + num(rounded) + ' A';
    if (value.textContent !== label) value.textContent = label;
    bar.style.transform = 'scaleX(' + amps / current.max + ')';
  }
  teeth.forEach((tooth, i) => {
    const letter = data.pattern[i];
    const value = phases[letter.toUpperCase()] * (letter === letter.toUpperCase() ? 1 : -1);
    const sign = !active || Math.abs(value) < 0.001 ? 'idle' : value > 0 ? 'north' : 'south';
    if (tooth.dataset.pole !== sign) tooth.dataset.pole = sign;
  });
}

function forceArc(force) {
  if (Math.abs(force) < 0.005) return '';
  const span = Math.sign(force) * (0.12 + Math.min(0.55, Math.abs(force) * 0.04));
  const x = 349 * Math.sin(span);
  const y = -349 * Math.cos(span);
  const sign = Math.sign(force);
  const head = side => [x - sign * 17 * Math.cos(span) + side * 12 * Math.sin(span),
    y - sign * 17 * Math.sin(span) - side * 12 * Math.cos(span)].join(' ');
  return 'M' + (-x) + ' ' + y + 'A349 349 0 0 ' + Number(force > 0) + ' ' + x + ' ' + y
    + 'M' + head(1) + 'L' + x + ' ' + y + 'L' + head(-1);
}

function paintRotor(announce = false) {
  const { force, unstable } = position(data, angle, field, point.torque);
  const hint = byId('unstable');
  hint.hidden = !unstable;
  const rotation = 'rotate(' + angle + ')';
  byId('rotor').setAttribute('transform', rotation);
  byId('shaft').setAttribute('transform', rotation);
  for (const pole of poles) pole.setAttribute('transform', 'rotate(' + (-angle) + ')');
  byId('force').setAttribute('d', forceArc(force));
  const direction = Math.abs(force) < 0.005 ? '' : force > 0 ? '↻ ' : '↺ ';
  const degrees = (Math.round(wrap(angle) * 10) % 3600) / 10;
  byId('angle').textContent = num(degrees) + '°';
  byId('pull').textContent = direction + num(Math.abs(force), 2) + ' N';
  dial.setAttribute('aria-valuenow', degrees);
  const values = { angle: num(degrees), force: num(Math.abs(force), 2) };
  const value = !direction ? t('{angle} Grad, keine Drehkraft', values)
    : force > 0 ? t('{angle} Grad, {force} Newton im Uhrzeigersinn', values)
    : t('{angle} Grad, {force} Newton gegen den Uhrzeigersinn', values);
  const description = value + '.' + (unstable ? ' ' + hint.textContent : '');
  dial.setAttribute('aria-valuetext', description);
  if (announce) {
    byId('status').textContent = description + ' ' + t('Drehzahlgrenze {speed}, Moment {torque}, Kupferwärme {heat}.', {
      speed: byId('speed').textContent, torque: byId('torque').textContent, heat: byId('heat').textContent,
    });
  }
}

function stop() {
  cancelAnimationFrame(frame);
  settleTarget = null;
  running = false;
  run.textContent = reduced.matches ? t('Einzelschritt') : t('Drehfeld starten');
}

function suspend() {
  if (running || settleTarget !== null) {
    angle = settleTarget ?? angle;
    paintRotor(true);
  }
  stop();
}

function settle() {
  stop();
  if (drag) return paintRotor(true);
  const from = angle;
  const { travel } = position(data, angle, field, point.torque);
  settleTarget = from + travel;
  const start = performance.now();
  function move(now) {
    const progress = Math.max(0, Math.min(1, (now - start) / 420));
    angle = from + travel * (1 - (1 - progress) ** 3);
    if (progress === 1) settleTarget = null;
    paintRotor(progress === 1);
    if (progress < 1) frame = requestAnimationFrame(move);
  }
  if (reduced.matches || Math.abs(travel) < 0.01) move(start + 420);
  else move(start);
}

function selectPair(index) {
  step = index;
  field = steps[step];
  if (!current.valueAsNumber) current.value = lastCurrent;
  updatePoint();
  settle();
}

function stepForward() {
  const next = Math.floor(wrap(field - steps[0]) / 60 + 1e-8) + 1;
  selectPair(next % steps.length);
}

function switchOff() {
  current.value = 0;
  updatePoint();
  settle();
}

function play() {
  if (drag) return;
  if (running) return suspend();
  if (reduced.matches) {
    stop();
    angle = wrap(angle + 60 / data.pairs);
    step = -1;
    field = angle * data.pairs + 90;
    if (!current.valueAsNumber) current.value = lastCurrent;
    updatePoint();
    paintRotor(true);
    return;
  }
  stop();
  running = true;
  step = -1;
  if (!current.valueAsNumber) current.value = lastCurrent;
  run.textContent = t('Anhalten');
  field = angle * data.pairs + 90;
  updatePoint();
  paintRotor();
  let last = performance.now();
  function advance(now) {
    angle = wrap(angle + data.motion * Math.min(50, Math.max(0, now - last)) / 1000);
    last = now;
    field = angle * data.pairs + 90;
    paintField();
    paintRotor();
    frame = requestAnimationFrame(advance);
  }
  frame = requestAnimationFrame(advance);
}

function turnTo(degrees) {
  if (drag) return;
  stop();
  angle = degrees;
  paintRotor(true);
}

function nudge(sign, fine = false) {
  const next = Math.floor(sign * angle / pitch + 1e-8) + 1;
  turnTo(wrap(point.torque || fine ? angle + sign : sign * next * pitch));
}

function lesson(index) {
  stop();
  lessons.forEach((button, i) => {
    button.setAttribute('aria-pressed', String(i === index));
    byId('step-' + (i + 1)).hidden = i !== index;
  });
  if (index === 2) return switchOff();
  if (index === 0 && !drag) angle = 0;
  if (index >= 3) {
    turns.value = index === 3 ? data.turns : data.jointTurns;
    current.value = index === 3 ? data.current : data.current / 2;
  }
  if (!current.valueAsNumber) current.value = lastCurrent;
  step = 0;
  field = steps[0];
  updatePoint();
  paintRotor(true);
}

function pointerAngle(event) {
  return Math.atan2(drag.x - event.clientX, event.clientY - drag.y) * 180 / Math.PI;
}

dial.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || drag) return;
  const box = dial.getBoundingClientRect();
  const x = box.left + box.width / 2, y = box.top + box.height / 2;
  if (event.target !== dial.querySelector('.ml-grip')) return;
  stop();
  drag = { x, y, id: event.pointerId };
  drag.offset = angle - pointerAngle(event);
  dial.setPointerCapture(event.pointerId);
});
dial.addEventListener('pointermove', event => {
  if (event.pointerId !== drag?.id) return;
  angle = wrap(pointerAngle(event) + drag.offset);
  paintRotor();
});
dial.addEventListener('lostpointercapture', event => {
  if (event.pointerId !== drag?.id) return;
  drag = null;
  settle();
});
dial.setAttribute('role', 'slider');
dial.setAttribute('aria-label', t('Rotor drehen. Pfeiltasten zum Drehen, Eingabe zum Loslassen.'));
dial.setAttribute('aria-valuemin', 0);
dial.setAttribute('aria-valuemax', 360);
dial.tabIndex = 0;
dial.addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') settle();
  else if (event.key === 'ArrowLeft') nudge(-1);
  else if (event.key === 'ArrowRight') nudge(1);
  else if (event.key === 'ArrowDown') nudge(-1, true);
  else if (event.key === 'ArrowUp') nudge(1, true);
  else if (event.key === 'Home') turnTo(0);
  else if (event.key === 'End') turnTo(359);
  else return;
  event.preventDefault();
});

lessons.forEach((button, i) => button.addEventListener('click', () => lesson(i)));
buttons.forEach((button, i) => button.addEventListener('click', () => selectPair(i)));
byId('next').addEventListener('click', stepForward);
byId('off').addEventListener('click', switchOff);
byId('left').addEventListener('click', () => nudge(-1));
byId('right').addEventListener('click', () => nudge(1));
run.addEventListener('click', play);
for (const slider of [turns, current]) {
  slider.addEventListener('input', () => {
    const wasPowered = point.torque > 0;
    updatePoint();
    if (wasPowered !== (point.torque > 0)) settle();
    else paintRotor();
  });
  slider.addEventListener('change', () => paintRotor(true));
}
function reset() {
  turns.value = data.turns;
  current.value = data.current;
  lesson(0);
}
byId('reset').addEventListener('click', reset);
document.addEventListener('visibilitychange', () => { if (document.hidden) suspend(); });
new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) suspend(); }).observe(dial);
reduced.addEventListener('change', suspend);
reset();
document.querySelector('.ml-example').hidden = true;
document.querySelector('.ml-keys').hidden = false;
document.querySelector('.ml-guide').hidden = false;
document.querySelector('.ml-readout').hidden = false;
document.querySelector('.ml-panel').hidden = false;
