// Spritfinder TV – Dashboard für Samsung Frame (Tizen-Browser) und andere Fernseher.
// Fester Ort statt GPS, alle drei Kraftstoffe gleichzeitig, automatische Aktualisierung.
import {
  FUELS,
  RADII,
  formatAge,
  formatDelta,
  formatDistance,
  formatPrice,
  friendlyError,
  nextRefreshDelay,
  normalizeGooglePlaces,
  parseCoords,
  pushHistory,
  selectStations,
  summarizeFuel,
  trendRappen,
} from './core.js';
import { geocode, rawSource } from './providers.js';

window.__tvReady = true;

const STORE_KEY = 'spritfinder.tv.v1';
const LAST_KEY = 'spritfinder.tv.last.v1';
const HIST_KEY = 'spritfinder.tv.history.v1';
const APP_KEY = 'spritfinder.v1'; // Key der iPhone-App (gleiches Gerät/Origin), als Vorgabe
const QUIET = { from: 23, to: 5 };
const DEMO_PLACE = { lat: 46.8508, lng: 9.532, label: 'Chur (Demo)' };
const TREND_DAYS = 7;

const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* nur für diese Sitzung */
  }
};

const defaults = { googleKey: '', demo: false, place: null, radiusKm: 10, intervalMin: 60, quiet: true };
const settings = { ...defaults, ...(read(STORE_KEY) || {}) };
if (!settings.googleKey) settings.googleKey = read(APP_KEY)?.googleKey || '';

// Einrichtung per Link, z. B. tv.html#key=AIza…&ort=Chur&radius=10&interval=60
// (Fragment geht nie an einen Server). Ort als Text oder lat/lng.
const pendingPlace = (() => {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('key')) settings.googleKey = h.get('key').trim();
  if (Number(h.get('radius')) > 0) settings.radiusKm = Number(h.get('radius'));
  if (Number(h.get('interval')) >= 15) settings.intervalMin = Number(h.get('interval'));
  const lat = Number(h.get('lat'));
  const lng = Number(h.get('lng'));
  let pending = null;
  if (h.get('lat') && Number.isFinite(lat) && Number.isFinite(lng)) settings.place = { lat, lng, label: h.get('ort') || `${lat}, ${lng}` };
  else if (h.get('ort')) pending = h.get('ort');
  if ([...h.keys()].length) {
    write(STORE_KEY, settings);
    history.replaceState(null, '', location.pathname + location.search);
  }
  if (new URLSearchParams(location.search).has('demo')) settings.demo = true;
  return pending;
})();

const save = () => write(STORE_KEY, settings);
const hasSource = () => Boolean(settings.googleKey.trim() || settings.demo);
const currentPlace = () => settings.place || (settings.demo ? DEMO_PLACE : null);

// ---- DOM ------------------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const els = {
  board: $('board'),
  place: $('place'),
  time: $('time'),
  date: $('date'),
  banner: $('banner'),
  status: $('status'),
  refresh: $('btn-refresh'),
  settingsBtn: $('btn-settings'),
  overlay: $('settings'),
  form: $('settings-form'),
  setPlace: $('set-place'),
  setRadius: $('set-radius'),
  setInterval: $('set-interval'),
  setQuiet: $('set-quiet'),
  setKey: $('set-key'),
  setDemo: $('set-demo'),
  setError: $('set-error'),
  hintUrl: $('hint-url'),
};
const cols = Object.fromEntries([...document.querySelectorAll('.fuel')].map((s) => [s.dataset.fuel, s]));

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}
const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs) {
  const n = document.createElementNS(SVG, tag);
  Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
  return n;
}

const clock = (d) => d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
const rp = (n) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n)} Rp.`;

const state = { data: null, error: null, busy: false, timer: 0, nextAt: 0, ctrl: null };

// ---- Anzeige --------------------------------------------------------------------------------
function renderClock() {
  const now = new Date();
  els.time.textContent = clock(now);
  els.date.textContent = now.toLocaleDateString('de-CH', { weekday: 'long', day: 'numeric', month: 'long' });
}

function renderHeader() {
  const p = currentPlace();
  els.place.textContent = p ? `${p.label} · Umkreis ${state.data?.radiusKm || settings.radiusKm} km` : 'Kein Ort eingerichtet';
}

function renderStatus() {
  const parts = [];
  if (state.busy) parts.push('Aktualisiere …');
  else if (state.data) parts.push(`Aktualisiert ${clock(new Date(state.data.at))} (${formatAge(state.data.at)})`);
  if (!state.busy && state.nextAt) parts.push(`nächste ${clock(new Date(state.nextAt))}`);
  parts.push(settings.demo && !settings.googleKey ? 'Demo-Daten' : 'Preise: Google Maps');
  els.status.textContent = parts.join(' · ');
}

function showBanner(text, kind = '') {
  els.banner.textContent = text || '';
  els.banner.className = `banner ${kind}`.trim();
  els.banner.hidden = !text;
}

function sparkline(history, fuel) {
  const now = Date.now();
  const pts = history.filter((h) => typeof h[fuel] === 'number' && now - h.t <= TREND_DAYS * 86400000);
  const box = el('div', 'trend');
  const head = el('div', 'trend-head');
  head.append(el('span', '', `Günstigster Preis, ${TREND_DAYS} Tage`));
  const delta = trendRappen(history, fuel, now, TREND_DAYS * 86400000);
  const b = el('b', '', delta === null ? '' : rp(delta));
  head.append(b);
  box.append(head);
  if (pts.length < 2) {
    box.append(el('div', 'trend-empty', 'Verlauf folgt nach weiteren Aktualisierungen'));
    return box;
  }
  const W = 300;
  const H = 60;
  const t0 = pts[0].t;
  const t1 = Math.max(pts[pts.length - 1].t, t0 + 1);
  const vals = pts.map((p) => p[fuel]);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (hi - lo < 0.02) {
    const mid = (hi + lo) / 2;
    lo = mid - 0.01;
    hi = mid + 0.01;
  }
  const x = (t) => ((t - t0) / (t1 - t0)) * W;
  const y = (v) => H - 4 - ((v - lo) / (hi - lo)) * (H - 8);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p[fuel]).toFixed(1)}`).join('');
  const s = svg('svg', { class: 'spark', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img' });
  s.setAttribute('aria-label', `Verlauf ${FUELS[fuel]}: ${formatPrice(vals[0])} bis ${formatPrice(vals[vals.length - 1])} CHF`);
  s.append(
    svg('path', { class: 'area', d: `${d}L${W},${H}L0,${H}Z` }),
    svg('line', { class: 'base', x1: 0, x2: W, y1: H, y2: H }),
    svg('path', { class: 'line', d }),
  );
  box.append(s);
  return box;
}

function renderSkeleton() {
  Object.entries(cols).forEach(([fuel, col]) => {
    const h = el('h2', '', FUELS[fuel]);
    const bars = [
      ['55%', '5.4rem'],
      ['70%', '1.4rem'],
      ['100%', '3.4rem'],
      ['100%', '10rem'],
    ].map(([w, hgt]) => {
      const b = el('div', 'skel');
      b.style.width = w;
      b.style.height = hgt;
      return b;
    });
    col.replaceChildren(h, ...bars);
  });
}

function renderBoard() {
  const data = state.data;
  if (!data) return;
  const history = read(HIST_KEY) || [];
  els.board.classList.toggle('stale', Boolean(state.error));
  Object.entries(cols).forEach(([fuel, col]) => {
    const sum = summarizeFuel(data.fuels[fuel] || [], 4);
    const h = el('h2', '', FUELS[fuel]);
    if (!sum) {
      col.replaceChildren(h, el('div', 'empty', `Keine offene Tankstelle mit ${FUELS[fuel]}-Preis im Umkreis von ${data.radiusKm} km. Grösseren Umkreis in den Einstellungen wählen.`), sparkline(history, fuel));
      return;
    }
    h.append(el('span', 'badge', 'Günstigste'));
    const hero = el('div', 'hero');
    hero.append(el('strong', '', formatPrice(sum.best.price)), el('small', '', 'CHF/l'));
    const meta = [formatDistance(sum.best.distKm)];
    if (sum.best.address) meta.unshift(sum.best.address);
    const age = formatAge(sum.best.updatedAt);
    const station = el('div', 'station');
    station.append(el('span', '', sum.best.brand));
    if (age) station.append(el('small', '', `Preis ${age}`));

    const stats = el('div', 'stats');
    [
      [formatPrice(sum.avg), 'Durchschnitt'],
      [`${Math.round((sum.max - sum.min) * 100)} Rp.`, 'Spanne'],
      [String(sum.count), 'geöffnet'],
    ].forEach(([v, label]) => {
      const s = el('div', 'stat');
      s.append(el('b', '', v), el('span', '', label));
      stats.append(s);
    });

    const rank = el('ol', 'rank');
    sum.ranked.slice(1).forEach((s, i) => {
      const li = el('li');
      const name = el('span', 'name', s.brand);
      name.append(el('small', '', formatDistance(s.distKm)));
      li.append(el('span', 'n', String(i + 2)), name, el('span', 'p', formatPrice(s.price)), el('span', 'd', formatDelta(s.price, sum.best.price) || '±0 Rp.'));
      rank.append(li);
    });

    col.replaceChildren(h, hero, station, el('div', 'station-meta', meta.join(' · ')), stats, sparkline(history, fuel), rank);
  });
}

function renderAll() {
  renderHeader();
  renderStatus();
  renderBoard();
}

// ---- Abfrage --------------------------------------------------------------------------------
async function refresh() {
  if (state.busy) return;
  clearTimeout(state.timer);
  state.nextAt = 0;
  const place = currentPlace();
  const source = rawSource(settings);
  if (!place || !source) {
    showBanner(!source ? 'Noch nicht eingerichtet: Google-Maps-Key eintragen oder Demo-Daten wählen.' : 'Noch kein Ort eingerichtet.', 'error');
    renderHeader();
    renderStatus();
    openSettings();
    return;
  }

  state.busy = true;
  els.refresh.disabled = true;
  renderStatus();
  if (!state.data) renderSkeleton();
  state.ctrl = new AbortController();
  const origin = { lat: place.lat, lng: place.lng };

  try {
    let fuels = null;
    let radiusKm = settings.radiusKm;
    const radii = RADII.filter((r) => r >= settings.radiusKm);
    for (const r of radii.length ? radii : [settings.radiusKm]) {
      radiusKm = r;
      const raw = await source.fetch({ origin, radiusKm: r, settings, signal: state.ctrl.signal });
      fuels = Object.fromEntries(Object.keys(FUELS).map((f) => [f, selectStations(normalizeGooglePlaces(raw, origin, f), r)]));
      if (Object.values(fuels).some((l) => l.length)) break; // nur wenn gar nichts da ist erweitern (jede Stufe kostet eine Abfrage)
    }
    state.data = { at: Date.now(), radiusKm, fuels };
    state.error = null;
    write(LAST_KEY, { ...state.data, place });
    const entry = { t: state.data.at };
    Object.entries(fuels).forEach(([f, l]) => {
      const s = summarizeFuel(l);
      if (s) entry[f] = s.min;
    });
    write(HIST_KEY, pushHistory(read(HIST_KEY), entry));
    showBanner(radiusKm > settings.radiusKm ? `Umkreis auf ${radiusKm} km erweitert, weil in ${settings.radiusKm} km keine offene Tankstelle mit Preis zu finden war.` : '');
  } catch (err) {
    state.error = err;
    const msg = friendlyError(err.message, { pattern: `${location.origin}${location.pathname.replace(/[^/]*$/, '')}*` });
    showBanner(state.data ? `${msg} Angezeigt wird der letzte Stand.` : msg, 'error');
  } finally {
    state.busy = false;
    els.refresh.disabled = false;
    schedule();
    renderAll();
  }
}

function schedule() {
  clearTimeout(state.timer);
  const delay = nextRefreshDelay(new Date(), state.error ? Math.min(10, settings.intervalMin) : settings.intervalMin, settings.quiet ? QUIET : null);
  state.nextAt = Date.now() + delay;
  state.timer = setTimeout(refresh, delay);
}

// ---- Einstellungen ------------------------------------------------------------------------
function openSettings() {
  const p = settings.place;
  els.setPlace.value = p ? p.label : '';
  els.setRadius.value = String(settings.radiusKm);
  els.setInterval.value = String(settings.intervalMin);
  els.setQuiet.checked = settings.quiet;
  els.setKey.value = settings.googleKey;
  els.setDemo.checked = settings.demo;
  els.setError.hidden = true;
  els.hintUrl.textContent = `${location.origin}${location.pathname}#key=…&ort=Chur`;
  els.overlay.hidden = false;
  (p ? $('set-save') : els.setPlace).focus();
}
function closeSettings() {
  els.overlay.hidden = true;
  els.settingsBtn.focus();
}

els.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const key = els.setKey.value.trim();
  const demo = els.setDemo.checked;
  const text = els.setPlace.value.trim();
  const fail = (m) => {
    els.setError.textContent = m;
    els.setError.hidden = false;
  };
  if (!key && !demo) return fail('Bitte einen Google-Maps-Key eintragen oder Demo-Daten wählen.');

  let place = settings.place;
  if (!text) place = null;
  else if (!place || text !== place.label) {
    const c = parseCoords(text);
    if (c) place = { ...c, label: text };
    else if (key) {
      $('set-save').disabled = true;
      try {
        place = await geocode(text, { googleKey: key });
      } catch (err) {
        return fail(/nicht gefunden/.test(err.message) ? err.message : friendlyError(err.message));
      } finally {
        $('set-save').disabled = false;
      }
    } else return fail('Ohne Key bitte Koordinaten eingeben, z. B. «46.85, 9.53».');
  }
  if (!place && !demo) return fail('Bitte einen Ort oder eine Adresse eingeben.');

  const placeChanged = JSON.stringify(place) !== JSON.stringify(settings.place);
  Object.assign(settings, {
    googleKey: key,
    demo,
    place,
    radiusKm: Number(els.setRadius.value),
    intervalMin: Number(els.setInterval.value),
    quiet: els.setQuiet.checked,
  });
  save();
  if (placeChanged) {
    write(HIST_KEY, []); // Verlauf gilt nur für einen Ort
    state.data = null;
  }
  closeSettings();
  refresh();
});
$('set-cancel').addEventListener('click', closeSettings);
els.settingsBtn.addEventListener('click', openSettings);
els.refresh.addEventListener('click', refresh);

// Fernbedienung: Zurück (Tizen 10009) / Esc schliesst die Einstellungen
document.addEventListener('keydown', (e) => {
  if ((e.keyCode === 10009 || e.key === 'Escape') && !els.overlay.hidden) {
    e.preventDefault();
    closeSettings();
  }
});

// Bildschirm wach halten, wo unterstützt (Tizen ignoriert es meist; dann TV-Einstellung nötig)
async function keepAwake() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') await navigator.wakeLock.request('screen');
  } catch {
    /* nicht verfügbar */
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  keepAwake();
  // nach Standby/Art-Modus: verpasste Aktualisierung nachholen
  if (state.nextAt && Date.now() > state.nextAt) refresh();
});

// ---- Start ------------------------------------------------------------------------------------
renderClock();
setInterval(() => {
  renderClock();
  renderStatus();
  if (!state.busy && state.nextAt && Date.now() > state.nextAt + 60000) refresh(); // Timer im Standby verpasst
}, 15000);
keepAwake();

{
  const last = read(LAST_KEY);
  const p = currentPlace();
  if (last && p && last.place && last.place.lat === p.lat && last.place.lng === p.lng && last.fuels) {
    state.data = { at: last.at, radiusKm: last.radiusKm, fuels: last.fuels };
  }
}
renderAll();

if (pendingPlace && settings.googleKey) {
  geocode(pendingPlace, settings)
    .then((p) => {
      settings.place = p;
      save();
    })
    .catch((err) => showBanner(friendlyError(err.message), 'error'))
    .finally(refresh);
} else if (state.data && Date.now() - state.data.at < settings.intervalMin * 60000) {
  // gespeicherter Stand ist frisch genug: Kontingent schonen
  state.nextAt = state.data.at + settings.intervalMin * 60000;
  state.timer = setTimeout(refresh, state.nextAt - Date.now());
  renderStatus();
} else {
  refresh();
}
