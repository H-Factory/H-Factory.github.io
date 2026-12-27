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
  for (const box of boxes) box.checked = !box.disabled && Boolean(state[box.dataset.key]);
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

function show(scroll, focused) {
  const target = location.hash ? hashTarget() : null;
  const reference = target?.dataset?.reference !== undefined;
  if (reference) target.open = true;
  const active = focused || target?.closest('article[data-step]') ||
    (reference && steps.find(step => step.id === select.value)) || firstOpenStep();
  for (const step of steps) step.hidden = step !== active;
  for (const link of root.querySelectorAll('a[data-nav]')) {
    if (link.dataset.nav === active.dataset.step) link.setAttribute('aria-current', 'step');
    else link.removeAttribute('aria-current');
  }
  select.value = active.id;
  updateTables();
  if (scroll) {
    const destination = target || active;
    if (destination === active) active.querySelector('.step-title').focus({ preventScroll: true });
    destination.scrollIntoView({ block: 'start' });
  }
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
function updateTables() {
  for (const table of tables) {
    if (table.clientWidth && table.scrollWidth > table.clientWidth) table.tabIndex = 0;
    else table.removeAttribute('tabindex');
  }
}
const tables = [...root.querySelectorAll('.document table')];
if (window.ResizeObserver) {
  const observer = new ResizeObserver(updateTables);
  for (const table of tables) observer.observe(table);
} else window.addEventListener('resize', updateTables);
const navFocus = root.querySelector('.docs-nav :focus');
const articleFocus = document.activeElement?.closest('article[data-step]');
root.classList.add('guide-ready');
root.addEventListener('click', event => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest('a[href^="#schritt-"]');
  if (link && link.hash === location.hash) {
    event.preventDefault();
    show(true);
  }
});
select.addEventListener('change', () => {
  if (location.hash === '#' + select.value) show(true);
  else location.hash = select.value;
});
window.addEventListener('hashchange', () => { if (location.hash !== '#inhalt') show(true); });
window.addEventListener('storage', (event) => {
  if (event.key !== storageKey && event.key !== null) return;
  if (event.newValue === null) memory = null;
  refresh();
});
refresh();
const usePicker = navFocus && select.getClientRects().length;
show(false, usePicker ? steps.find(step => step.dataset.step === navFocus.dataset.nav) : articleFocus);
if (usePicker) select.focus();
else if (location.hash && location.hash !== '#inhalt') {
  const initialHash = location.hash;
  document.addEventListener('DOMContentLoaded', () => requestAnimationFrame(() => {
    if (location.hash === initialHash && document.activeElement === document.body) show(true);
  }));
}
