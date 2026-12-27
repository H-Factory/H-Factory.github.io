const filter = document.querySelector('.catalog-filter');
const buttons = [...filter.querySelectorAll('button')];
const select = filter.querySelector('select');
const groups = [...document.querySelectorAll('.catalog-group')];
const status = filter.querySelector('[role=status]');
const more = document.querySelector('.catalog-expand');
const variants = [...document.querySelectorAll('#motors .catalog-card')].slice(6);

function expand() {
  for (const card of variants) card.hidden = false;
  more.hidden = true;
}

if (more && variants.length) {
  more.hidden = false;
  for (const card of variants) card.hidden = true;
  more.addEventListener('click', () => {
    expand();
    variants[0].querySelector('summary').focus({preventScroll: true});
    variants[0].scrollIntoView({block: 'start'});
  });
}

function show(key) {
  const top = window.scrollY + filter.previousElementSibling.getBoundingClientRect().bottom;
  if (key === 'motors') expand();
  for (const group of groups) group.hidden = key !== 'all' && group.id !== key;
  for (const button of buttons) button.setAttribute('aria-pressed', String(button.value === key));
  select.value = key;
  const count = document.querySelectorAll('.catalog-group:not([hidden]) article').length;
  status.textContent = select.selectedOptions[0].textContent + ' · ' + count;
  if (window.scrollY > top) window.scrollTo({top, behavior: 'instant'});
}

function reveal() {
  const target = document.getElementById(location.hash.slice(1));
  if (!target?.matches('.catalog-card, .catalog-group')) return;
  const group = target.closest('.catalog-group');
  if (group.hidden) show(group.id);
  if (target.matches('.catalog-card')) {
    if (target.hidden) expand();
    target.querySelector('details').open = true;
  }
  target.scrollIntoView({block: 'start', behavior: 'instant'});
}

for (const button of buttons) button.addEventListener('click', () => show(button.value));
select.addEventListener('change', () => show(select.value));
window.addEventListener('hashchange', reveal);
document.querySelector('.catalog').addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  if (link && link.hash === location.hash) reveal();
});
filter.hidden = false;
reveal();

for (const sheet of document.querySelectorAll('article details')) {
  const card = sheet.closest('article');
  sheet.addEventListener('toggle', () => {
    if (sheet.querySelector('summary') !== document.activeElement) return;
    const target = sheet.open && window.innerWidth >= 701 ? card : sheet.querySelector('summary');
    target.scrollIntoView({block: sheet.open ? 'start' : 'nearest', behavior: 'instant'});
  });
}
