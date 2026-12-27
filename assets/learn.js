(() => {
  const page = document.querySelector('.learn');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const degrees = value => siteI18n.number(value || 0, { maximumFractionDigits: 1 }) + '°';

  function motorDemo() {
    const figure = page.querySelector('#motor figure');
    const rotor = figure.querySelector('.magnet-ring');
    const motor = figure.querySelector('.learn-motor');
    const pairs = Number(motor.dataset.pairs);
    const lead = Number(motor.dataset.lead);
    const coils = Array.from(figure.querySelectorAll('.coil'), node => ({
      node, axis: Number(node.dataset.axis), direction: Number(node.dataset.direction),
    }));
    const slider = figure.querySelector('input');
    const angle = figure.querySelector('.learn-angle');
    const button = figure.querySelector('button');
    let running = !reduced.matches;
    let visible = false;
    let frame = 0, previous = 0, position = 0;

    function draw() {
      const theta = slider.valueAsNumber;
      const electrical = theta * pairs + lead;
      rotor.setAttribute('transform', `rotate(${theta})`);
      for (const { node, axis, direction } of coils) {
        const current = direction * Math.cos((electrical - axis) * Math.PI / 180);
        const sign = Math.abs(current) < 1e-8 ? 'off' : current > 0 ? 'plus' : 'minus';
        if (sign !== node.dataset.sign) node.dataset.sign = sign;
      }
      angle.textContent = degrees(theta);
      slider.setAttribute('aria-valuetext', angle.textContent);
    }

    function tick(now) {
      if (previous) position = (position + (now - previous) / 60) % Number(slider.max);
      previous = now;
      if (Math.round(position) !== slider.valueAsNumber) {
        slider.value = Math.round(position);
        draw();
      }
      frame = requestAnimationFrame(tick);
    }

    function sync() {
      cancelAnimationFrame(frame);
      previous = 0;
      if (running && visible && !document.hidden) frame = requestAnimationFrame(tick);
    }

    function stop() {
      running = false;
      button.textContent = siteI18n.t('Weiterdrehen');
      sync();
    }

    slider.addEventListener('input', () => { stop(); draw(); });
    slider.addEventListener('focus', stop);
    figure.addEventListener('pointerdown', event => {
      if (!button.contains(event.target)) stop();
    });
    button.addEventListener('click', () => {
      if (running) stop();
      else {
        position = slider.valueAsNumber;
        running = true;
        button.textContent = siteI18n.t('Anhalten');
        sync();
      }
    });
    reduced.addEventListener('change', () => { if (reduced.matches) stop(); });
    document.addEventListener('visibilitychange', sync);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    }).observe(rotor.ownerSVGElement);
    if (!running) stop();
    draw();
    slider.parentElement.hidden = false;
  }

  function gearDemo() {
    const figure = page.querySelector('#aktuator figure');
    const slider = figure.querySelector('input');
    const eccentric = figure.querySelector('.eccentric');
    const disc = figure.querySelector('.disc');
    const output = figure.querySelector('.output');
    const turn = Number(figure.querySelector('.learn-gear').dataset.spin);

    function draw() {
      const input = slider.valueAsNumber;
      const spin = turn * input / Number(slider.max);
      eccentric.setAttribute('transform', `rotate(${input})`);
      disc.setAttribute('transform', `rotate(${spin - input})`);
      output.setAttribute('transform', `rotate(${spin})`);
      figure.querySelector('.learn-angle').textContent = degrees(input);
      figure.querySelector('.learn-output').textContent = degrees(spin);
      slider.setAttribute('aria-valuetext', siteI18n.t('Eingang {a}, Abtrieb {b}', {
        a: degrees(input), b: degrees(spin),
      }));
    }

    slider.addEventListener('input', draw);
    draw();
    slider.parentElement.hidden = false;
  }

  const rail = page.querySelector('.learn-rail');
  const menu = rail.querySelector('details');
  const chapters = [...page.querySelectorAll('.learn-chapter')];
  let current = -1;

  function markChapter(index) {
    if (current === index) return;
    current = index;
    const target = '#' + chapters[index].id;
    for (const link of rail.querySelectorAll('a')) {
      if (link.hash === target) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
    const name = rail.querySelector('[aria-current]').textContent;
    menu.querySelector('summary').textContent = siteI18n.t('Kapitel {n} von {m} · {name}', {
      n: siteI18n.number(index + 1), m: siteI18n.number(chapters.length), name,
    });
  }

  menu.addEventListener('click', event => { if (event.target.closest('a')) menu.open = false; });
  menu.addEventListener('focusout', event => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  });
  document.addEventListener('click', event => { if (!menu.contains(event.target)) menu.open = false; });

  const wire = page.querySelector('.learn-wire');
  const path = wire.querySelector('path');
  const tip = wire.querySelector('circle');
  const stops = [];
  let starts = [];

  function run(svg, origin) {
    const matrix = svg.getScreenCTM();
    const points = [];
    const commands = svg.querySelector('path').getAttribute('d').replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => {
      const point = [Number(x) * matrix.a + matrix.e - origin.left, Number(y) * matrix.d + matrix.f - origin.top];
      points.push(point);
      return point.join(' ');
    });
    return { commands, start: points[0], end: points.at(-1) };
  }

  function measure() {
    const origin = wire.getBoundingClientRect();
    if (!origin.width) return;
    const spine = page.querySelector('.learn-chapters').getBoundingClientRect().left - origin.left;
    const spool = run(page.querySelector('.learn-spool .learn-route'), origin);
    const motor = run(page.querySelector('#motor .learn-route'), origin);
    let d = spool.commands;
    stops.length = 0;

    function stopAt(y) {
      path.setAttribute('d', d);
      stops.push({ y, length: path.getTotalLength() });
    }

    const [sx, sy] = spool.end;
    const corner = Math.min(32, (sx - spine) / 2);
    d += ` L${spine + corner} ${sy} Q${spine} ${sy} ${spine} ${sy + corner}`;
    stopAt(sy + corner);
    starts = chapters.map(chapter => chapter.getBoundingClientRect().top - origin.top);

    const [x, y] = motor.start;
    const [, exit] = motor.end;
    const r = Math.min(20, (x - spine) / 2);
    d += ` V${y - r} Q${spine} ${y} ${x} ${y}`;
    stopAt(y);
    d += motor.commands.replace(/^M/, ' L');
    d += ` Q${spine} ${exit} ${spine} ${exit + r}`;
    stopAt(exit + r);

    const button = page.querySelector('.learn-next a').getBoundingClientRect();
    const end = button.top + button.height / 2 - origin.top;
    d += ` V${end - r} q0 ${r} ${r} ${r} H${button.left - origin.left}`;
    stopAt(end);
    page.classList.add('wired');
    update();
  }

  function update() {
    if (!stops.length) return;
    const top = -wire.getBoundingClientRect().top;
    const focus = top + innerHeight * .35;
    markChapter(Math.max(0, starts.filter(start => start <= focus).length - 1));
    const y = top + innerHeight * .83;
    const next = stops.findIndex(stop => stop.y > y);
    const length = stops.at(-1).length;
    let distance = length;
    if (reduced.matches || next === -1) {
      path.removeAttribute('stroke-dasharray');
    } else {
      const a = stops[Math.max(0, next - 1)];
      const b = stops[next];
      distance = next ? a.length + (b.length - a.length) * (y - a.y) / (b.y - a.y) : a.length;
      path.setAttribute('stroke-dasharray', `${distance} ${length}`);
    }
    const point = path.getPointAtLength(distance);
    tip.setAttribute('cx', point.x);
    tip.setAttribute('cy', point.y);
  }

  motorDemo();
  gearDemo();
  const observer = new ResizeObserver(measure);
  for (const node of [page, ...chapters, ...page.querySelectorAll('.learn-plot, .learn-spool')]) observer.observe(node);
  reduced.addEventListener('change', update);
  window.addEventListener('scroll', update, { passive: true });
  measure();
})();
