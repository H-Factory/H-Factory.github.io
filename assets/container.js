const filters = document.querySelector('.sheet-filters');
const buttons = [...filters.querySelectorAll('button')];
const sheets = [...document.querySelectorAll('.cell-sheet')];
function selectGroup(group) {
  for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.filter === group));
  for (const sheet of sheets) sheet.hidden = Boolean(group && sheet.dataset.group !== group);
}
for (const button of buttons) button.addEventListener('click', () => selectGroup(button.dataset.filter));
filters.hidden = false;

const nodes = [...document.querySelectorAll('.factory-map a')];
const wires = document.querySelectorAll('.cell-routes polyline');
const table = document.querySelector('.all-routes table');
const intro = document.querySelector('.map-intro');
const detail = document.querySelector('.map-detail');
const profile = detail.querySelector('a');
intro.querySelector('.map-hint').hidden = false;

function selectCell(node) {
  const key = node?.dataset.key;
  const neighbours = new Set();
  for (const wire of wires) {
    const { source, target } = wire.dataset;
    const connected = key === source || key === target;
    wire.classList.toggle('connected', connected);
    if (connected) neighbours.add(key === source ? target : source);
  }
  for (const link of nodes) {
    link.classList.toggle('neighbour', neighbours.has(link.dataset.key));
    if (link === node) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  intro.hidden = Boolean(node);
  detail.hidden = !node;
  if (!node) return;

  // Reuse the translated table, including routes to external suppliers and customers.
  const row = [...table.tBodies[0].rows].find(row => row.dataset.key === key);
  detail.querySelector('h3').textContent = row.cells[0].textContent;
  const list = detail.querySelector('dl');
  list.replaceChildren();
  for (const cell of [...row.cells].slice(1)) {
    if (!cell.querySelector('li')) continue;
    const term = document.createElement('dt');
    term.textContent = table.tHead.rows[0].cells[cell.cellIndex].textContent;
    const description = document.createElement('dd');
    description.append(cell.firstElementChild.cloneNode(true));
    list.append(term, description);
  }
  profile.setAttribute('href', row.querySelector('a').getAttribute('href'));
}

function showCell(node) {
  selectCell(node);
  node.scrollIntoView({ block: 'nearest' });
  detail.scrollIntoView({ block: 'nearest' });
}

for (const node of nodes) {
  node.setAttribute('aria-controls', detail.id);
  node.setAttribute('href', '#' + node.id);
  node.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== node.hash) history.pushState(null, '', node.hash);
    showCell(node);
    if (!event.detail) detail.querySelector('h3').focus({ preventScroll: true });
  });
}

function resetMap() {
  const current = nodes.find(node => node.hasAttribute('aria-current'));
  if (!current) return;
  history.pushState(null, '', '#kreislauf');
  selectCell(null);
  current.focus();
}
detail.querySelector('button').addEventListener('click', resetMap);
document.querySelector('.factory-layout').addEventListener('keydown', event => {
  if (event.key === 'Escape') resetMap();
});

function reveal() {
  const target = document.getElementById(location.hash.slice(1));
  if (nodes.includes(target)) {
    showCell(target);
    return;
  }
  if (!sheets.includes(target)) {
    selectCell(null);
    return;
  }
  selectCell(nodes.find(node => node.dataset.key === target.dataset.cell));
  if (target.hidden) selectGroup('');
  target.open = true;
  target.querySelector('summary').focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start' });
}
window.addEventListener('hashchange', reveal);
document.querySelector('.sheet-page').addEventListener('click', event => {
  const link = event.target.closest('a[href^="#cell-"]');
  if (link && !event.defaultPrevented && link.hash === location.hash) reveal();
});
reveal();
