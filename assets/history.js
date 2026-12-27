(() => {
  const page = document.querySelector('.history');
  const robots = [...page.querySelectorAll('.history-robot')];
  const topics = [...page.querySelectorAll('.history-nav a')];
  if (!robots.length) return;

  page.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
    event.preventDefault();
    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
    show();
    const frame = page.querySelector('.history-robot:not([hidden]) article:not([hidden])');
    if (frame && frame.getBoundingClientRect().top < 0) frame.scrollIntoView({block: 'start'});
  });

  for (const views of page.querySelectorAll('.history-views')) {
    const card = views.closest('article');
    const figures = card.querySelectorAll('.history-pictures figure');
    const choose = (index) => {
      figures.forEach((figure, i) => { figure.hidden = i !== index; });
      views.querySelectorAll('button').forEach((button, i) => button.setAttribute('aria-pressed', i === index));
    };
    views.querySelectorAll('button').forEach((button, i) => button.addEventListener('click', () => choose(i)));
    choose(0);
    views.hidden = false;
  }

  for (const film of page.querySelectorAll('.history-film details')) {
    film.addEventListener('toggle', () => {
      if (!film.open) film.querySelector('video').pause();
    });
  }

  function show() {
    const target = document.getElementById(location.hash.slice(1));
    const selected = target?.closest('.history-robot') || robots[0];
    for (const robot of robots) robot.hidden = robot !== selected;
    for (const topic of topics) topic.setAttribute('aria-current', topic.hash === '#' + selected.id ? 'page' : 'false');
    for (const video of page.querySelectorAll('.history-robot[hidden] video')) video.pause();
    const cards = [...selected.querySelectorAll('.history-step')];
    if (!cards.length) return;
    const index = cards.includes(target) ? cards.indexOf(target) : cards.length - 1;
    cards.forEach((card, i) => { card.hidden = i !== index; });
    for (const video of selected.querySelectorAll('article[hidden] video')) video.pause();
    const strip = selected.querySelector('.history-strip');
    const links = [...strip.querySelectorAll('a')];
    links.forEach((link, i) => link.setAttribute('aria-current', index === i ? 'step' : 'false'));
    const controls = selected.querySelector('.history-controls');
    controls.hidden = cards.length < 2;
    const [older, newer] = controls.querySelectorAll('button');
    older.setAttribute('aria-disabled', index === 0);
    newer.setAttribute('aria-disabled', index === cards.length - 1);
    older.onclick = () => links[index - 1]?.click();
    newer.onclick = () => links[index + 1]?.click();
    strip.onkeydown = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const i = links.indexOf(event.target);
      const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: links.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      links[next]?.focus({ preventScroll: true });
      links[next]?.click();
    };
    const active = links[index].parentElement;
    strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2;
  }
  page.classList.add('interactive');
  window.addEventListener('hashchange', show);
  show();
})();
