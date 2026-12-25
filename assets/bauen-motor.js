const root = document.querySelector('[data-guide]');
const storageKey = root.dataset.storage;
const steps = Array.from(root.querySelectorAll('article[data-step]'));
const boxes = Array.from(root.querySelectorAll('input[data-key]'));
const select = root.querySelector('[data-guide-select]');
const doneLabel = document.querySelector('[data-guide-done]');

let memory = null;

function load() {
  if (memory) return memory;
  try {
    const stored = localStorage.getItem(storageKey);
    return JSON.parse(stored) || {};
  } catch { return {}; }
}

function save(state) {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); memory = null; } catch { memory = state; }
}

function hashTarget() {
  try { return document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch { return null; }
}

function refresh() {
  const state = load();
  let done = 0;
  for (const box of boxes) box.checked = Boolean(state[box.dataset.key]);
  for (const step of steps) {
    const own = boxes.filter((box) => box.dataset.step === step.dataset.step);
    const ticked = own.filter((box) => box.checked).length;
    done += ticked;
    const text = `${ticked}/${own.length}` + (own.length && ticked === own.length ? ' ✓' : '');
    for (const badge of root.querySelectorAll(`[data-count="${step.dataset.step}"]`)) badge.textContent = text;
  }
  doneLabel.textContent = String(done);
}

function firstOpenStep() {
  return steps.find((step) => boxes.some((box) => box.dataset.step === step.dataset.step && !box.checked)) || steps[0];
}

function show(scroll) {
  const target = location.hash ? hashTarget() : null;
  const active = target?.closest('article[data-step]') || firstOpenStep();
  for (const step of steps) step.hidden = step !== active;
  for (const link of root.querySelectorAll('a[data-nav]')) {
    if (link.dataset.nav === active.dataset.step) link.setAttribute('aria-current', 'step');
    else link.removeAttribute('aria-current');
  }
  select.value = active.id;
  if (scroll) (target && target !== active ? target : active).scrollIntoView({ block: 'start' });
}

for (const box of boxes) {
  box.addEventListener('change', () => {
    const state = { ...load() };
    if (box.checked) state[box.dataset.key] = new Date().toISOString().slice(0, 10);
    else delete state[box.dataset.key];
    save(state);
    refresh();
  });
}
document.querySelector('[data-guide-reset]').addEventListener('click', () => {
  if (window.confirm('Alle Haken und den Fortschritt im Baumodus in diesem Browser löschen?')) document.dispatchEvent(new CustomEvent('guide-reset'));
});
document.addEventListener('guide-reset', () => {
  memory = null;
  try { localStorage.removeItem(storageKey); } catch { }
  refresh();
  show(false);
});
select.addEventListener('change', () => { location.hash = select.value; });
window.addEventListener('hashchange', () => show(true));
window.addEventListener('storage', (event) => {
  if (event.key !== storageKey && event.key !== null) return;
  if (event.newValue === null) memory = null;
  refresh();
});
refresh();
show(Boolean(location.hash));
