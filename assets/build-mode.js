// Build mode: full-screen 3D assembly guide, one part or part group per step (site/PRD.md, section 15).
// One module for every guide. The page brings the launch card, the dialog and the data (pages.build_mode);
// the 3D stage is loaded when the mode is opened. Progress stays in this browser, one key per guide.
// Check items of the text guide (input[data-key][data-step]) stay where they are: the build mode mirrors
// them at the end of a chapter, and a chapter ticked there counts as built here.
// A reset on either side sends `guide-reset`, both sides clear their part.
// Labels, numbers and dates follow the language of the page (site/i18n/PRD.md, section 4). Progress and ticks are stored
// under the same keys in both languages, so they survive the switch.
const { t, number, date } = window.siteI18n;
/** The programs of the winder and the configuration of its controller have German comments. Their label is the file name,
    which no dictionary holds: on pages in another language the link says so. */
const named = (label, href) => (window.siteI18n.lang === 'en' && /\.(ya?ml|gcode)$/.test(href) && !label.includes('(') ? t('{name} (Kommentare deutsch)', { name: label }) : label);
const card = document.getElementById('build-mode');
if (card) buildMode(card);

function buildMode(root) {
  const dialog = document.getElementById('build-mode-dialog');
  const frame = dialog.querySelector('.bm-frame');
  const data = JSON.parse(document.getElementById('build-mode-data').textContent);
  const steps = data.schritte;
  const part = (name, within = dialog) => within.querySelector(`[data-bm="${name}"]`);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const make = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const seconds = (value) => number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  // ------------------------------------------------------------ progress
  let memory = null;                       // only while the browser refuses localStorage: progress of this page view
  function load() {
    if (memory) return memory;
    try { return JSON.parse(localStorage.getItem(data.speicher)) || {}; } catch { return {}; }
  }
  function save(state) {
    try { localStorage.setItem(data.speicher, JSON.stringify(state)); memory = null; } catch { memory = state; }
  }
  const ticks = (chapter) => [...document.querySelectorAll('input[data-key][data-step]')].filter((box) => box.dataset.step === chapter);

  /** Stored progress plus the chapters that are completely ticked in the text guide. */
  function progress() {
    const state = load(), done = {};
    for (const s of steps) if (state.erledigt?.[s.id]) done[s.id] = state.erledigt[s.id];
    for (const chapter of data.kapitel) {
      const boxes = ticks(chapter.id);
      if (!boxes.length || !boxes.every((box) => box.checked)) continue;
      for (const s of steps) if (s.kapitel === chapter.id) done[s.id] ??= true;
    }
    const open = steps.findIndex((s) => !done[s.id]);
    let at = steps.findIndex((s) => s.id === state.schritt);
    if (at < 0 && open < 0) at = steps.length - 1;
    else if (at < 0 || (done[steps[at].id] === true && open >= 0)) at = open; // after the chapters ticked in the text guide
    const count = Object.keys(done).length;
    return { at, open, done, count, last: date(state.zuletzt), started: at > 0 || count > 0, complete: open < 0 };
  }
  function store(change) {
    const state = load();
    save({ ...state, ...change, erledigt: { ...state.erledigt, ...change.erledigt }, zuletzt: new Date().toISOString() });
  }

  function showProgress() {
    const p = progress();
    for (const bar of document.querySelectorAll('[data-bm="bar"]')) {
      bar.setAttribute('aria-valuenow', p.count);
      bar.setAttribute('aria-valuetext', t('{fertig} von {alle} Schritten erledigt', { fertig: p.count, alle: steps.length }));
      bar.firstElementChild.style.width = `${100 * p.count / steps.length}%`;
    }
    part('start-label', root).textContent = p.complete ? t('Baumodus noch einmal ansehen')
      : p.started ? t('Weiterbauen bei Schritt {nr}', { nr: p.at + 1 }) : t('Baumodus starten');
    part('summary', root).textContent = !p.started ? t('{alle} Schritte, noch keiner erledigt', { alle: steps.length })
      : [t('{fertig} von {alle} Schritten erledigt', { fertig: p.count, alle: steps.length }),
        p.last && t('zuletzt gebaut am {datum}', { datum: p.last })].filter(Boolean).join(' · ');
    for (const option of part('jump').querySelectorAll('option')) {
      const s = steps[Number(option.value)];
      option.textContent = `${p.done[s.id] ? '✓ ' : ''}${s.nr} · ${s.titel}`;
    }
    return p;
  }

  // ------------------------------------------------------------ stage
  let stage = null, loading = null, index = 0, dragging = false, byTab = false;
  const pictures = new Map();
  const say = (text) => { part('message').textContent = text; part('message').hidden = !text; };

  function loadStage() {
    loading ??= import('./build-mode-stage.js').then((module) => module.createStage({
      canvas: part('canvas'), glb: data.glb, names: data.knoten, steps, reduced: reduced.matches, onFrame,
      inset: () => ({ top: part('top').offsetHeight, bottom: part('player').offsetHeight }),
    })).then((made) => {
      stage = made;
      part('player').disabled = false;
      say('');
      if (dialog.open) { stage.open(); stage.show(index); drawPictures(); performance.mark('build-mode-ready'); }
    }).catch((error) => {
      loading = null;
      console.warn(t('Baumodus ohne 3D-Ansicht:'), error);
      say(t('Die 3D-Ansicht lässt sich hier nicht öffnen. Texte, Teilelisten und Downloads funktionieren trotzdem.'));
    });
    return loading;
  }

  function onFrame({ time, duration, playing }) {
    const slider = part('time'), button = part('play');
    if (!dragging) slider.value = duration ? Math.round(1000 * time / duration) : 0;
    slider.style.setProperty('--at', `${duration ? 100 * time / duration : 0}%`);
    const text = `${seconds(time)} / ${seconds(duration)} s`;
    part('clock').textContent = text;
    slider.setAttribute('aria-valuetext', t('{zeit} von {dauer} Sekunden', { zeit: seconds(time), dauer: seconds(duration) }));
    if (button.dataset.playing !== String(playing)) {
      button.dataset.playing = playing;
      button.setAttribute('aria-label', playing ? t('Pause') : t('Abspielen'));
    }
  }
  const toggle = () => { if (stage) (stage.status.playing ? stage.pause() : stage.play()); };

  function drawPictures() {
    if (!stage) return;
    const shown = [...part('parts').querySelectorAll('canvas[data-nodes]')];
    const missing = [...new Set(shown.map((c) => c.dataset.nodes))].filter((id) => !pictures.has(id));
    for (const id of missing) pictures.set(id, make('canvas', { width: shown[0].width, height: shown[0].height }));
    stage.thumbnails(missing.map((id) => [id.split(',').map(Number), pictures.get(id)]));
    for (const canvas of shown) canvas.getContext('2d').drawImage(pictures.get(canvas.dataset.nodes), 0, 0);
  }

  // ------------------------------------------------------------ one step
  function partRow(row) {
    const picture = row.bild.length
      ? make('canvas', { className: 'bm-thumb', width: 160, height: 160 })
      : make('span', { className: 'bm-thumb bm-thumb-none', innerHTML: part('icon-none').innerHTML });
    if (row.bild.length) picture.dataset.nodes = row.bild.join(',');
    picture.setAttribute('aria-hidden', 'true');
    const detail = row.aus ? t('fertig aus Schritt {nr}', { nr: row.aus }) : row.detail;
    return make('li', {}, picture, make('span', { className: 'bm-count', textContent: `${row.menge} ×` }),
      make('span', { className: 'bm-part' }, row.name, ...(detail ? [make('small', { textContent: detail })] : [])));
  }

  function checks(step) {
    const list = part('checks'), boxes = step.kapitelende ? ticks(step.kapitel) : [];
    part('checks-section').hidden = !boxes.length;
    list.replaceChildren(...boxes.map((box) => {
      const copy = make('input', { type: 'checkbox', checked: box.checked });
      copy.addEventListener('change', () => {            // the text guide stores the tick
        box.checked = copy.checked;
        box.dispatchEvent(new Event('change', { bubbles: true }));
        showProgress();
      });
      const label = make('label', {}, copy, make('span', { innerHTML: box.closest('label').innerHTML }));
      label.querySelector('span input')?.remove();
      return make('li', {}, label);
    }));
  }

  function section(name, filled) { part(`${name}-section`).hidden = !filled; }

  function show(next) {
    index = next;
    const step = steps[index], chapter = data.kapitel.find((k) => k.id === step.kapitel);
    part('counter').textContent = `${step.nr} / ${steps.length}`;
    part('chapter').textContent = [t('Kapitel {nr}: {titel}', { nr: data.kapitel.indexOf(chapter) + 1, titel: chapter.titel }), step.abschnitt].filter(Boolean).join(' · ');
    part('side').hidden = !step.baugruppe;
    part('side').textContent = step.baugruppe ? t('Baugruppe daneben: {name}', { name: step.baugruppe }) : '';
    part('title').textContent = step.titel;
    part('short').innerHTML = step.kurz;
    section('warning', step.warnung);
    part('warning').innerHTML = step.warnung;
    section('parts', step.liste.length);
    part('parts').replaceChildren(...step.liste.map(partRow));
    section('tools', step.werkzeug.length);
    part('tools').replaceChildren(...step.werkzeug.map((name) => make('li', { textContent: name })));
    checks(step);
    part('text-section').open = false;
    part('text').innerHTML = step.text;
    for (const link of part('text').querySelectorAll('a:not([href^="#"])')) Object.assign(link, { target: '_blank', rel: 'noopener' });
    part('chapter-link').href = `#${chapter.anker}`;
    section('downloads', step.downloads.length);
    part('downloads-section').open = false;
    part('downloads-label').textContent = t('Downloads ({zahl})', { zahl: step.downloads.length });
    part('downloads').replaceChildren(...step.downloads.map((d) => make('a', { href: d.href, download: '', textContent: named(d.label, d.href) })));
    part('back').disabled = index === 0;
    part('next-label').textContent = index === steps.length - 1 ? t('Fertig') : t('Nächster Schritt');
    part('jump').value = String(index);
    part('scroll').scrollTop = 0;
    askReset(false);
    showProgress();
    const focus = document.activeElement;                // a button that is gone now must not take the keys with it
    if (dialog.open && (!dialog.contains(focus) || focus.disabled || !focus.getClientRects().length)) part('next').focus({ preventScroll: true });
    if (stage && dialog.open) { stage.show(index); drawPictures(); }
  }

  function go(to, done) {
    if (to < 0 || to >= steps.length) return;
    store({ schritt: steps[to].id, erledigt: done ? { [steps[index].id]: new Date().toISOString() } : {} });
    show(to);
  }
  function next() {
    if (!dialog.open) return;                            // Enter right after Esc: the button has kept the focus for a moment
    if (index < steps.length - 1) { go(index + 1, true); return; }
    store({ schritt: steps[index].id, erledigt: { [steps[index].id]: new Date().toISOString() } });
    const { open: left } = progress();
    if (left >= 0) store({ schritt: steps[left].id });    // steps were skipped: go on there
    close();
  }
  const back = () => go(index - 1, false);

  // ------------------------------------------------------------ open and close
  let awake = null, away = false;                        // away: a link leads to the text guide, the page stays there
  const wake = () => navigator.wakeLock?.request('screen').then((lock) => {      // one lock at most, also when requests overlap
    if (dialog.open && (!awake || awake.released)) awake = lock;
    else lock.release();
  }).catch(() => {});
  let tapped = null;                                    // the click that opened the mode
  function open(event) {
    if (dialog.open) return;
    tapped = event;
    away = byTab = dragging = false;                     // Esc may have come while the timeline was held
    performance.mark('build-mode-open');
    dialog.showModal();
    document.documentElement.classList.add('bm-open');
    const p = progress(), at = p.complete ? 0 : p.at;
    if (stage) stage.open();
    show(at);
    part('next').focus();
    if (!stage) { say(t('3D-Modell wird geladen …')); loadStage(); }
    fullscreen(true);
    wake();
  }
  function close() { if (dialog.open) dialog.close(); }
  function leave() { away = true; close(); }
  /** Back on the page: at the start button, after a link at its target (leaving the full screen moves the page). */
  function arrive() {
    if (!away) part('start', root).focus();
    else document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  }
  dialog.addEventListener('close', () => {
    if (dialog.open) return;                             // the event comes one task later, the mode may be open again
    stage?.close();
    awake?.release().catch(() => {});
    awake = null;
    fullscreen(false);
    document.documentElement.classList.remove('bm-open');
    showProgress();
    arrive();
  });
  document.addEventListener('visibilitychange', () => { if (dialog.open && !document.hidden) wake(); });      // the lock ends with the tab
  // Without the Fullscreen API (iPhone) the dialog still covers the whole window.
  // The browser switches with a delay, the mode may be closed or opened again in between: `wanted` is what counts.
  // Esc ends the full screen in the browser itself and closes the mode. A link in a new tab ends it too, the mode then waits.
  let wanted = false, leaving = false, wasFull = false, newTab = false;
  function fullscreen(on) {
    wanted = on;
    if (document.fullscreenElement !== frame) {
      if (on) frame.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
    } else if (!leaving) {                               // opened again at once: the dialog now covers the old full screen, so it ends too
      leaving = true;
      document.exitFullscreen().catch(() => { leaving = false; });
    }
  }
  document.addEventListener('fullscreenchange', () => {
    const full = document.fullscreenElement === frame, ours = leaving;
    part('full').setAttribute('aria-pressed', full);
    part('full').setAttribute('aria-label', full ? t('Vollbild verlassen') : t('Vollbild'));
    leaving = false;
    if (full && !wanted) fullscreen(false);              // closed before the full screen was there
    else if (wasFull && !full) {
      if (ours && wanted) fullscreen(true);              // opened again before the old full screen was gone
      else if (!ours && !newTab && !document.hidden) close();
      if (!dialog.open) arrive();                        // the browser drops the focus with the full screen
    }
    wasFull = full;
    newTab = false;
  });

  // ------------------------------------------------------------ controls
  part('start', root).addEventListener('click', open);
  for (const type of ['pointerenter', 'focus']) {        // fetch the 3D code early, the click then opens at once
    part('start', root).addEventListener(type, () => import('./build-mode-stage.js').catch(() => {}), { once: true });
  }
  dialog.addEventListener('click', (event) => {          // on a small phone the second tap of a double tap on the start button lands on a button here
    const twice = event.detail && event.timeStamp - tapped.timeStamp < 500 && Math.hypot(event.screenX - tapped.screenX, event.screenY - tapped.screenY) < 40;
    if (twice) { event.preventDefault(); event.stopPropagation(); }
  }, true);
  part('close').addEventListener('click', close);
  part('full').addEventListener('click', () => fullscreen(document.fullscreenElement !== frame));
  if (!frame.requestFullscreen) part('full').hidden = true;
  part('next').addEventListener('click', next);
  part('back').addEventListener('click', back);
  part('play').addEventListener('click', toggle);
  part('repeat').addEventListener('click', () => { stage?.seek(0); stage?.play(); });
  part('home').addEventListener('click', () => stage?.resetView());
  for (const button of dialog.querySelectorAll('[data-speed]')) {
    button.addEventListener('click', () => {
      if (stage) stage.speed = Number(button.dataset.speed);
      for (const other of dialog.querySelectorAll('[data-speed]')) other.setAttribute('aria-pressed', other === button);
    });
  }
  const slider = part('time');
  slider.addEventListener('pointerdown', () => { dragging = true; });
  slider.addEventListener('input', () => { stage?.seek(slider.value / 1000 * stage.status.duration); });
  for (const type of ['pointerup', 'pointercancel']) slider.addEventListener(type, () => { dragging = false; });
  part('jump').replaceChildren(...data.kapitel.map((chapter, i) => {
    const group = make('optgroup', { label: `${i + 1} ${chapter.titel}` });
    group.append(...steps.map((s, at) => [s, at]).filter(([s]) => s.kapitel === chapter.id).map(([, at]) => make('option', { value: String(at) })));
    return group;
  }));
  part('jump').addEventListener('change', (event) => { go(Number(event.target.value), false); if (!byTab) event.target.blur(); });
  part('chapter-link').addEventListener('click', leave);
  part('text').addEventListener('click', (event) => {
    const link = event.target.closest('a');
    if (link?.matches('[href^="#"]')) leave();            // to the text guide
    else if (link) newTab = !(event.ctrlKey || event.metaKey || event.shiftKey);      // a tab in the background leaves the full screen as it is
  });

  // Keys. An element reached with Tab keeps its own keys; after a click, arrows and Space belong to the film.
  document.addEventListener('keydown', (event) => { if (event.key === 'Tab') byTab = true; }, true);
  dialog.addEventListener('pointerdown', () => { byTab = newTab = false; }, true);
  const busy = (event) => byTab && event.target !== slider && event.target.matches('button, a, input, select, summary');
  let swallow = false;
  document.addEventListener('keydown', (event) => {      // on the document: the keys work without a focused element too
    newTab = false;
    if (event.key === 'Enter' && event.repeat && (dialog.open || event.target === part('start', root))) { event.preventDefault(); return; }      // held down it would press one button after the other
    if (!dialog.open || event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    if (key === 'Escape') { event.preventDefault(); close(); return; }
    if (key === ' ') {
      if (busy(event)) return;
      event.preventDefault();
      swallow = true;                                    // the button under the focus must not click on keyup
      if (!event.repeat) toggle();
      return;
    }
    if (key.startsWith('Arrow') && event.target === slider && byTab) {     // a quarter second instead of a thousandth of the film
      event.preventDefault();
      stage?.seek(stage.status.time + (key === 'ArrowRight' || key === 'ArrowUp' ? .25 : -.25));
    } else if (key.startsWith('Arrow') && event.shiftKey) {
      event.preventDefault();
      stage?.turn(...{ ArrowLeft: [-.17, 0], ArrowRight: [.17, 0], ArrowUp: [0, -.17], ArrowDown: [0, .17] }[key]);
    } else if (key === '+' || key === '-') stage?.zoom(key === '+' ? 1.15 : 1 / 1.15);
    else if ((key === 'ArrowRight' || key === 'ArrowLeft') && !(byTab && event.target.matches('input, select'))) {
      event.preventDefault();
      if (event.repeat) return;
      if (key === 'ArrowLeft') back();
      else if (index < steps.length - 1) next();         // the last step is finished with the button only
    }
  });
  document.addEventListener('keyup', (event) => { if (event.key === ' ' && swallow) { event.preventDefault(); swallow = false; } });

  // ------------------------------------------------------------ reset
  function askReset(open) { part('reset').hidden = open; part('reset-ask').hidden = !open; }
  part('reset').addEventListener('click', () => { askReset(true); part('reset-no').focus(); });
  part('reset-no').addEventListener('click', () => { askReset(false); part('reset').focus(); });
  part('reset-yes').addEventListener('click', () => document.dispatchEvent(new CustomEvent('guide-reset')));
  for (const name of document.querySelectorAll('main a[download] span')) name.textContent = named(name.textContent, name.closest('a').href);
  // The question of the text guide stands in GUIDE_SCRIPT (site/pages.py), in German only. Asked here first, it comes in the
  // language of the page. German pages keep their own question.
  if (window.siteI18n.lang === 'en') document.addEventListener('click', (event) => {
    if (!event.target.closest?.('[data-guide-reset]')) return;
    event.stopPropagation();
    if (window.confirm(t('Alle Haken und den Fortschritt im Baumodus in diesem Browser löschen?'))) document.dispatchEvent(new CustomEvent('guide-reset'));
  }, true);
  document.addEventListener('guide-reset', () => {
    memory = null;
    try { localStorage.removeItem(data.speicher); } catch { /* nothing stored */ }
    if (dialog.open) show(0); else showProgress();
  });
  document.addEventListener('change', (event) => { if (event.target.matches?.('input[data-key]')) showProgress(); });
  window.addEventListener('storage', (event) => {        // another tab; the text guide has refreshed its ticks before
    if (event.key === null || (event.key === data.speicher && event.newValue === null)) memory = null;      // reset there
    showProgress();
    if (dialog.open) checks(steps[index]);
  });

  part('start', root).hidden = false;
  showProgress();
  /** Read access for browser tests and the console. */
  root.buildMode = {
    get step() { return index + 1; },
    get steps() { return steps.length; },
    get ready() { return Boolean(stage); },
    get status() { return stage?.status; },
    visibleNodes: () => stage?.visibleNodes() || [],
    camera: () => stage?.camera(),
    offsetOf: (name) => stage?.offsetOf(name),
    turnOf: (name) => stage?.turnOf(name),
    stateOf: (name) => stage?.stateOf(name),
    seek: (seconds) => stage?.seek(seconds),
    goTo: (nr) => show(nr - 1),
  };
}
