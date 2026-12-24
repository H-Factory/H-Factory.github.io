/*i18n*/// Language of the page (site/i18n/PRD.md): texts and number formats for scripts, the switch DE | EN, shared files.
// English pages load it in <head>, after their table assets/i18n-en.js. On German pages it is the first part of nav.js,
// where site/i18n/translate.py puts it; only the German home page loads it in <head> as well, to redirect early.
(() => {
  if (window.siteI18n) return;
  const CHOICE = 'site-language';
  const lang = document.documentElement.lang === 'en' ? 'en' : 'de';
  const locale = lang === 'en' ? 'en-GB' : 'de-DE';
  const { texts = {}, files = [] } = lang === 'en' ? window.siteI18nTable || {} : {};
  const site = new URL('..', document.currentScript.src);   // folder of the German pages and of all shared files
  const english = new URL('en/', site);

  // ---------------------------------------------------------------- texts and numbers
  const number = (value, options = {}) => new Intl.NumberFormat(locale, options).format(value);

  /** t('Schritt {n} von {m}', {n: 3, m: 12}). The key is the German text; a text without translation stays German. */
  function t(german, values = {}) {
    const text = Object.hasOwn(texts, german) ? texts[german] : german;
    return text.replace(/\{(\w+)\}/g, (hole, name) => {
      if (!(name in values)) return hole;
      return typeof values[name] === 'number' ? number(values[name]) : String(values[name]);
    });
  }

  const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  /** 23.12.2026 or 23 Dec 2026. Other forms with the options of Intl.DateTimeFormat. */
  function date(value, options) {
    // A date without a time means this day everywhere; new Date('2026-12-23') is still the 22nd in America.
    const bare = /^(\d{4})-(\d\d)-(\d\d)$/.exec(value);
    const day = value instanceof Date ? value : bare ? new Date(bare[1], bare[2] - 1, bare[3]) : new Date(value);
    if (Number.isNaN(day.getTime())) return '';
    if (options) return new Intl.DateTimeFormat(locale, options).format(day);
    if (lang === 'de') return new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(day);
    return `${day.getDate()} ${MONTHS[day.getMonth()]} ${day.getFullYear()}`;
  }

  /** Address of a shared file such as 'models/p01.glb', right for pages in both folders. */
  function asset(path) {
    const url = new URL(path, document.baseURI);
    if (lang !== 'en' || !url.href.startsWith(english.href)) return url.href;
    const name = decodeURIComponent(url.href.slice(english.href.length).replace(/[?#].*$/, ''));
    if (!name || files.includes(name) || name.endsWith('.html')) return url.href;
    return new URL(url.href.slice(english.href.length), site).href;
  }

  window.siteI18n = Object.freeze({ lang, locale, t, number, date, asset });

  // Scripts name files relative to the page (fetch('data/models.json'), GLTFLoader). Images, models and data exist
  // once, beside the German pages; only the files listed in the table have an English edition.
  if (lang === 'en') {
    const load = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!(input instanceof Request)) return load(asset(String(input)), init);
      const url = asset(input.url);
      return load(url === input.url ? input : new Request(url, input), init);
    };
    // Links that a script writes, such as the download of a model: corrected before they are used. A link without an
    // ending leads to a page (a server may hide „.html“); without one in fetch() it is the feedback server (api/feedback).
    for (const type of ['pointerdown', 'focusin', 'click']) {
      document.addEventListener(type, (event) => {
        const link = event.target.closest?.('a[href]');
        if (link && /\.\w+$/.test(link.pathname) && asset(link.href) !== link.href) link.href = asset(link.href);
      }, true);
    }
  }

  // ---------------------------------------------------------------- remembered choice
  const read = () => { try { return localStorage.getItem(CHOICE); } catch { return null; } };
  const remember = (value) => { try { localStorage.setItem(CHOICE, value); } catch { /* private mode: this page only */ } };
  // Only the home page follows the choice. A link to a deeper page always opens the page it names.
  const inside = location.href.startsWith(site.href) ? location.pathname.slice(site.pathname.length) : null;
  const atHome = lang === 'de' && (inside === '' || inside === 'index.html');
  // Only the switch leads from an English page to the German home page: German was chosen, also with a middle click
  // that opens a new tab. German documents are reached from English pages by ordinary links and say nothing.
  if (atHome && document.referrer.startsWith(english.href)) remember('de');
  // The page itself says whether there is an English edition: the public package may hold the German pages alone, and
  // then it has no such link (site/publish/package.py). The link stands in <head> before every script.
  if (atHome && read() === 'en' && document.querySelector('link[rel="alternate"][hreflang="en"]')) {
    location.replace(new URL('index.html' + location.search + location.hash, english));
    return;
  }

  // ---------------------------------------------------------------- switch
  function ready() {
    const note = document.getElementById('german-only');
    if (note) {
      const home = Object.assign(document.createElement('a'), { href: new URL('index.html', english).href, textContent: 'English home page' });
      home.addEventListener('click', () => remember('en'));
      note.append(' ', home);
    }
    const showNote = () => note.classList.add('is-shown');
    if (note && (read() === 'en' || new URLSearchParams(location.search).get('lang') === 'en')) showNote();

    const link = document.querySelector('.lang-switch a');
    if (!link) return;
    const page = link.getAttribute('href');
    // Same page, same query, same anchor. The page may change both while it is open.
    const sync = () => {
      if (note) return;
      const query = new URLSearchParams(location.search);
      query.delete('lang');
      link.setAttribute('href', page + (query.size ? `?${query}` : '') + location.hash);
    };
    sync();
    for (const type of ['pointerdown', 'focus', 'pointerenter']) link.addEventListener(type, sync);
    window.addEventListener('hashchange', sync);
    link.addEventListener('auxclick', (event) => { if (event.button === 1) remember(link.hreflang); });     // middle click
    link.addEventListener('click', (event) => {
      remember(link.hreflang);
      if (!note) { sync(); return; }
      event.preventDefault();
      showNote();
      note.tabIndex = -1;
      note.focus();
    });
    if (lang === 'en') translateReviewTools();
  }

  // The review tools (assets/review.js) build their German forms themselves. They exist only with the review portal,
  // so their few labels are replaced here instead of in their code.
  function translateReviewTools() {
    // "Kopiert:" is followed by what was copied, so it is a pattern as well.
    const open = Object.entries(texts).map((pair) => (pair[0].endsWith(':') ? pair.map((part) => part + ' {*}') : pair));
    const patterns = open.filter(([german]) => german.includes('{*}')).map(([german, text]) => [
      new RegExp('^' + german.split('{*}').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)') + '$'), text]);
    const find = (raw) => {
      const text = raw.replace(/\s+/g, ' ').trim();
      if (!text) return null;
      if (Object.hasOwn(texts, text)) return texts[text];
      for (const [pattern, english] of patterns) {
        const parts = pattern.exec(text)?.slice(1);
        if (parts) return english.replace(/\{\*\}/g, () => { const part = parts.shift(); return texts[part] ?? part; });
      }
      return null;
    };
    const change = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = find(node.data);
        if (text !== null && text !== node.data.trim()) node.data = node.data.replace(/^(\s*)[^]*?(\s*)$/, (all, before, after) => before + text + after);
        return;
      }
      for (const name of ['aria-label', 'title', 'placeholder']) {
        const text = node.getAttribute?.(name) && find(node.getAttribute(name));
        if (text && text !== node.getAttribute(name)) node.setAttribute(name, text);
      }
      node.childNodes.forEach(change);
    };
    const watch = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'childList') record.addedNodes.forEach(change);
        else change(record.target);
      }
    });
    for (const root of document.querySelectorAll('.fb-float, .review-dialog, .review-toast, .ref-tag, .fb-count-text')) {
      change(root);
      if (!root.matches('.ref-tag')) watch.observe(root, { subtree: true, childList: true, characterData: true });
    }
  }

  document.addEventListener('DOMContentLoaded', ready);
})();
/*/i18n*/
// The review menu also works inside the phone menu.
(() => {
  const nav = document.querySelector('.site-header nav');   // its label differs between the languages
  const toggles = Array.from(nav?.querySelectorAll('.nav-toggle') || []);
  if (!toggles.length) return;
  const isOpen = (toggle) => toggle.getAttribute('aria-expanded') === 'true';
  const visible = (toggle) => toggle.getClientRects().length > 0;
  const set = (toggle, open) => toggle.setAttribute('aria-expanded', String(open));
  const openToggle = () => toggles.findLast(isOpen);
  const closeAll = () => toggles.forEach((toggle) => set(toggle, false));

  for (const toggle of toggles) {
    toggle.addEventListener('click', () => {
      const open = !isOpen(toggle);
      for (const other of toggles) {
        if (!other.parentElement.contains(toggle)) set(other, false);
      }
      set(toggle, open);
    });
    // The button and its panel share one parent; focus moving out of it closes the panel.
    toggle.parentElement.addEventListener('focusout', (event) => {
      if (isOpen(toggle) && event.relatedTarget && !toggle.parentElement.contains(event.relatedTarget)) set(toggle, false);
    });
  }
  // Capture phase: an open menu takes the Escape key before the tour or the design studio see it.
  document.addEventListener('keydown', (event) => {
    const toggle = openToggle();
    if (event.key !== 'Escape' || !toggle || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();
    set(toggle, false);
    toggle.focus();
  }, true);
  document.addEventListener('pointerdown', (event) => {
    for (const toggle of toggles) {
      if (isOpen(toggle) && !toggle.parentElement.contains(event.target)) set(toggle, false);
    }
  }, true);
  // A resize across the breakpoint hides the button of an open menu: close it, else it stays open unseen.
  window.addEventListener('resize', () => {
    if (toggles.some((toggle) => isOpen(toggle) && !visible(toggle))) closeAll();
  });
  // The back button restores a page as it was left; it should come back with closed menus.
  window.addEventListener('pagehide', closeAll);
})();
