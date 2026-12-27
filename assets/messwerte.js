(() => {
  const { t, number } = window.siteI18n;
  const box = document.querySelector('[data-messung]');
  if (!box) return;
  const data = JSON.parse(document.getElementById('messung-data').textContent);
  const storageKey = box.dataset.storage;
  const select = box.querySelector('[data-messung-variante]');
  const temperature = data.temperatur;
  let memory = null;

  const load = () => {
    if (memory) return memory;
    try { return JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { return {}; }
  };
  const save = (state) => {
    try { localStorage.setItem(storageKey, JSON.stringify(state)); memory = null; } catch { memory = state; }
  };
  const plain = (v, digits) => number(v, { maximumFractionDigits: digits, useGrouping: false });
  const shown = (v, low = null, high = null) => {
    const side = (x) => [low !== null && x < low * (1 - data.rand), high !== null && x > high * (1 + data.rand)].join();
    const usual = Math.abs(v) < 1 ? 4 : 2;
    for (let n = usual; n < 10; n += 1) if (side(Number(v.toFixed(n))) === side(v)) return plain(v, n);
    return plain(v, 9);
  };
  const split = (text) => text.trim().split(/[\s;]+/).filter(Boolean);
  const numbers = (text) => split(text).map((part) => (/^[-+]?\d+(?:[.,]\d+)?$/.test(part) ? Number(part.replace(',', '.')) : NaN));
  const ambiguous = (text) => split(text).find((part) => /^[-+]?[1-9]\d{0,2}[.,]\d{3}$/.test(part));
  function unclear(part) {
    const [whole, decimals] = part.split(/[.,]/), sign = part.match(/[.,]/)[0];
    return { state: 'fehler', text: t('nicht eindeutig'),
             note: t('„{eingabe}“ kann {ganz} oder eine Zahl mit drei Nachkommastellen sein. Für {ganz} die Ziffern ohne Trennzeichen schreiben, sonst eine Null anhängen: {dezimal}.',
               { eingabe: part, ganz: whole + decimals, dezimal: `${whole}${sign}${decimals}0` }) };
  }
  const inside = (v, low, high) => (low === null || v >= low * (1 - data.rand)) && (high === null || v <= high * (1 + data.rand));

  const verdict = (said) => Object.entries({ gut: t('gut'), schlecht: t('schlecht') }).find((words) => words.includes(said))?.[0] ?? said;

  function judge(g, raw, tempText, variant) {
    if (!raw.trim()) return { state: 'leer', text: t('noch kein Wert'), note: '' };
    if (ambiguous(raw)) return unclear(ambiguous(raw));
    const entered = numbers(raw);
    const need = g.paare || g.phasen ? 3 : 1;
    if (!entered.every(Number.isFinite)) {
      return { state: 'fehler', text: t('keine Zahl'), note: t('Komma oder Punkt als Dezimalzeichen, mehrere Werte durch Leerzeichen trennen.') };
    }
    if (entered.length !== need) {
      const what = g.paare ? t('Die Leiterpaare AB, BC und CA, wie gemessen.') : need === 3 ? t('Je Phase einen Wert.') : '';
      return { state: 'fehler', text: need === 1 ? t('ein Wert nötig') : t('drei Werte nötig'), note: what };
    }
    let values = entered, note = '';
    if (g.paare) {
      const half = entered.reduce((a, b) => a + b, 0) / 2;
      if (Math.min(...entered) <= 0 || Math.max(...entered) >= half) {
        return { state: 'fehler', text: t('kein Stern'), note: t('Jedes Leiterpaar ist die Summe zweier Phasen: keines null, keines so groß wie die beiden anderen zusammen. Einheit, Messung und Anschluss prüfen.') };
      }
      values = g.paare.map((row) => row.reduce((sum, k, i) => sum + k * entered[i], 0));
    }
    const [lowOk, highOk] = g.plausibel;
    if (values.some((v) => (lowOk !== null && v < lowOk) || (highOk !== null && v > highOk))) {
      const range = highOk === null ? t('ab {wert}', { wert: plain(lowOk, 6) }) : `${plain(lowOk ?? 0, 6)} … ${plain(highOk, 6)}`;
      return { state: 'fehler', text: t('nicht plausibel'), note: t('Die Abnahmeprüfung nimmt nur {bereich} {einheit} an.', { bereich: range, einheit: g.einheit }) };
    }
    const limits = g.grenzen[variant];
    const [low, high] = limits || [null, null];
    if (g.phasen) {
      if (ambiguous(tempText || '')) return { ...unclear(ambiguous(tempText)), field: 'temperature' };
      const [warm, ...more] = numbers(tempText || '');
      if (!Number.isFinite(warm) || more.length) return { state: 'fehler', field: 'temperature', text: t('Temperatur fehlt'), note: t('Wicklungstemperatur in °C eintragen.') };
      if (warm < temperature.von || warm > temperature.bis) {
        return { state: 'fehler', field: 'temperature', text: t('kein Urteil'), note: t('Die Abnahmeprüfung bewertet {groesse} nur bei {von} … {bis} °C Wicklungstemperatur.',
          { groesse: g.id, von: plain(temperature.von, 1), bis: plain(temperature.bis, 1) }) };
      }
      const factor = 1 + temperature.alpha * (warm - temperature.bezug);
      const measured = values.map((v, i) => `${'ABC'[i]} ${shown(v, low && low * factor, high && high * factor)}`).join(', ');
      values = values.map((v) => v / factor);
      note = [t('je Phase bei {temperatur} °C: {werte} {einheit}', { temperatur: plain(temperature.bezug, 1), werte: values.map((v) => shown(v, low, high)).join(' / '), einheit: g.einheit }),
        t('ins Protokoll die Rohwerte: Phase {werte} {einheit} bei {temperatur} °C', { werte: measured, einheit: g.einheit, temperatur: plain(warm, 9) })].join(' · ');
    } else if (g.paare) {
      note = t('je Phase: {werte} {einheit}', { werte: values.map((v) => shown(v, low, high)).join(' / '), einheit: g.einheit });
    }
    if (!limits) return { state: 'offen', text: t('ohne Urteil'), note: [note, t('für diese Wicklung ist keine Grenze festgelegt')].filter(Boolean).join(' · ') };
    const each = g.paare ? entered.map((v) => v / 2) : entered;
    if (each.some((v) => (high !== null && v > data.einheit_faktor * high) || (low !== null && v >= 0 && v < low / data.einheit_faktor))) {
      note = [note, t('mehr als das {faktor}-Fache neben der Grenze: Einheit prüfen (die Abnahmeprüfung rechnet in {einheit}), sonst Messaufbau und Anschluss',
        { faktor: data.einheit_faktor, einheit: g.einheit })].filter(Boolean).join(' · ');
    }
    const ok = values.every((v) => inside(v, low, high));
    const said = ok ? g.innen[variant] : g.aussen[variant];
    if (said) return { state: verdict(said), text: said, note: ok ? note : [note, t('außerhalb der Grenze')].filter(Boolean).join(' · ') };
    return { state: ok ? 'innen' : 'aussen', text: ok ? t('innerhalb des Richtwerts') : t('außerhalb des Richtwerts'),
             note: [note, t('kein Urteil, bis der Grenzwert freigegeben ist')].filter(Boolean).join(' · ') };
  }

  const rows = [...box.querySelectorAll('[data-messgroesse]')].map((row) => ({
    row, g: data.groessen.find((x) => x.id === row.dataset.messgroesse),
    input: row.querySelector('[data-messwert]'), temp: row.querySelector('[data-messung-temp]'),
    limit: row.querySelector('[data-limit]'), verdict: row.querySelector('[data-verdict]'),
  }));

  function render() {
    const variant = select.value;
    for (const r of rows) {
      r.limit.textContent = r.g.text[variant];
      const v = judge(r.g, r.input.value, r.temp?.value, variant);
      r.row.dataset.urteil = v.state;
      r.input.setAttribute('aria-invalid', String(v.state === 'fehler' && !v.field));
      r.temp?.setAttribute('aria-invalid', String(v.field === 'temperature'));
      if (r.verdict.textContent === v.text + (v.note || '')) continue;
      r.verdict.replaceChildren(v.text);
      if (v.note) r.verdict.append(Object.assign(document.createElement('small'), { textContent: v.note }));
    }
  }

  function store() {
    const state = { variante: select.value, werte: {} };
    for (const r of rows) {
      if (r.input.value.trim()) state.werte[r.g.id] = r.input.value;
      if (r.temp?.value.trim()) state.temperatur = r.temp.value;
    }
    save(state);
  }

  function restore() {
    const state = load();
    select.value = data.varianten.some((v) => v.id === state.variante) ? state.variante : data.variante;
    for (const r of rows) {
      r.input.value = state.werte?.[r.g.id] ?? '';
      if (r.temp) r.temp.value = state.temperatur ?? '';
    }
    render();
  }

  for (const r of rows) for (const field of [r.input, r.temp].filter(Boolean)) field.addEventListener('input', () => { render(); store(); });
  select.addEventListener('change', () => { render(); store(); });
  window.addEventListener('storage', (event) => { if (event.key === storageKey || event.key === null) restore(); });
  restore();
})();
