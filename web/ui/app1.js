/* LOWDOWN app (part 1): helpers, state, widgets */
const C = LD.core, A = LD.analysis, E = LD.engine, H = LD.harmony, M = LD.midi, PT = LD.patterns, S = LD.synth;
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const clamp = C.clamp, mod = C.mod;
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const MAX_SEC = 150;

// ---------------------------------------------------------------- prefs (best effort)
const PREF_KEY = 'lowdown.prefs.v1';
let prefs = {};
try { prefs = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch (e) { prefs = {}; }
// inside the plugin the saved settings come with the host project
try { const ij = window.__JUCE__ && window.__JUCE__.initialisationData && window.__JUCE__.initialisationData.ldState; if (ij && ij.length && ij[0]) prefs = JSON.parse(ij[0]) || {}; } catch (e) { /* keep the defaults */ }
function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* storage may be blocked */ } if (env.plugin) pluginSaveState(); }

// ---------------------------------------------------------------- state
const st = {
  src: null, derived: null, chordsUsed: [],
  ctrl: { bpm: null, bpmSource: null, key: null, keySource: null, lp: 250, sens: 0.5, minLen: 300 },
  style: { mode: 'creative', follow: 'root', genre: 'Trap', seed: 0, density: 0.5, bounce: 0.5, slide: 0.4, sub: 'hold' },
  win: { low: 57, high: 72, oct: 0 },
  naming: 'fl', quant: 0.5, section: null,
  notes: [], sel: new Set(), dirty: false, fallback: false, nextId: 1, chordEdits: {},
  voice: { id: 0, custom: null },
  drive: 0, length: 1, glide: 60, l808: 0.8, lsample: 0.5, sampleOn: false,
  zoom: 1, ver: 0, hist: { undo: [], redo: [] },
};
const env = { downloads: null };
const effWin = () => ({ low: st.win.low + 12 * st.win.oct, high: st.win.high + 12 * st.win.oct });
const beatSec = () => 60 / (st.derived ? st.derived.bpm : 120);
const curSection = () => (st.section ? st.section : { s: 0, e: st.derived ? st.derived.totalBeats : 16 });
const keyName = (k, flats) => C.pcName(k.tonic, flats == null ? C.keyUsesFlats(k.tonic, k.mode) : flats) + ' ' + k.mode;
const noteLabel = (m) => C.noteName(m, st.naming, st.derived ? st.derived.flats : false);

// ---------------------------------------------------------------- small UI helpers
let toastTimer = 0;
function toast(msg, ms) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), ms || 3400);
}
let busyTimer = 0;
function busy(on, text) {
  const b = $('#busy'); clearTimeout(busyTimer);
  if (on) { $('#busyText').textContent = text || 'Listening…'; busyTimer = setTimeout(() => b.classList.add('on'), 120); }
  else b.classList.remove('on');
}

function polar(cx, cy, r, deg) { const a = deg * Math.PI / 180; return [cx + r * Math.sin(a), cy - r * Math.cos(a)]; }
function arc(cx, cy, r, d0, d1) {
  const p0 = polar(cx, cy, r, d0), p1 = polar(cx, cy, r, d1);
  return 'M' + p0[0].toFixed(2) + ' ' + p0[1].toFixed(2) + 'A' + r + ' ' + r + ' 0 ' + (Math.abs(d1 - d0) > 180 ? 1 : 0) + ' 1 ' + p1[0].toFixed(2) + ' ' + p1[1].toFixed(2);
}
/** Rotary control: drag vertically, wheel, arrow keys, double-click to reset. */
function makeKnob(host, o) {
  const k = { min: o.min, max: o.max, val: o.value, def: o.def == null ? o.value : o.def, log: !!o.log };
  const fmt = o.fmt || ((v) => String(Math.round(v)));
  host.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true"><path class="tr" d="' + arc(32, 32, 27, -135, 135) + '"/><path class="vl" d=""/><circle class="bd" cx="32" cy="32" r="19.5"/><circle class="bd2" cx="32" cy="32" r="15"/><line class="pt" x1="32" y1="32" x2="32" y2="17.5"/></svg><div class="kv"></div><div class="kl">' + o.label + '</div>';
  host.tabIndex = 0; host.setAttribute('role', 'slider'); host.setAttribute('aria-label', o.label);
  const vl = $('.vl', host), pt = $('.pt', host), kv = $('.kv', host);
  const to01 = (v) => k.log ? Math.log(v / k.min) / Math.log(k.max / k.min) : (v - k.min) / (k.max - k.min);
  const from01 = (t) => k.log ? k.min * Math.pow(k.max / k.min, t) : k.min + t * (k.max - k.min);
  const quant = (v) => { const s = o.step || 1; return clamp(Math.round(v / s) * s, k.min, k.max); };
  function paint() {
    const t = clamp(to01(k.val), 0, 1), ang = -135 + 270 * t;
    pt.setAttribute('transform', 'rotate(' + ang.toFixed(1) + ' 32 32)');
    vl.setAttribute('d', t > 0.004 ? arc(32, 32, 27, -135, ang) : '');
    kv.textContent = fmt(k.val);
    host.setAttribute('aria-valuemin', k.min); host.setAttribute('aria-valuemax', k.max); host.setAttribute('aria-valuenow', k.val); host.setAttribute('aria-valuetext', fmt(k.val));
  }
  let changeTimer = 0;
  const fireChange = () => { clearTimeout(changeTimer); o.onChange && o.onChange(k.val); };
  function set(v, silent, viaUser) {
    v = quant(v); if (v === k.val && !viaUser) { paint(); return; }
    const was = k.val; k.val = v; paint();
    if (!silent && v !== was) o.onInput && o.onInput(v);
  }
  let drag = null;
  host.addEventListener('pointerdown', (e) => {
    if (e.button) return; e.preventDefault(); host.focus({ preventScroll: true });
    drag = { y: e.clientY, t: clamp(to01(k.val), 0, 1) }; host.setPointerCapture(e.pointerId);
  });
  host.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const t = clamp(drag.t + (drag.y - e.clientY) / (e.shiftKey ? 700 : 170), 0, 1);
    set(from01(t), false, true);
  });
  const end = () => { if (drag) { drag = null; fireChange(); } };
  host.addEventListener('pointerup', end); host.addEventListener('pointercancel', end);
  host.addEventListener('dblclick', () => { set(k.def, false, true); fireChange(); });
  host.addEventListener('wheel', (e) => {
    e.preventDefault(); const t = clamp(to01(k.val) - Math.sign(e.deltaY) * (e.shiftKey ? 0.006 : 0.025), 0, 1);
    set(from01(t), false, true); clearTimeout(changeTimer); changeTimer = setTimeout(fireChange, 260);
  }, { passive: false });
  host.addEventListener('keydown', (e) => {
    const big = e.key === 'PageUp' || e.key === 'PageDown'; let d = 0;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === 'PageUp') d = 1; else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'PageDown') d = -1;
    else if (e.key === 'Home') { e.preventDefault(); set(k.min, false, true); fireChange(); return; } else if (e.key === 'End') { e.preventDefault(); set(k.max, false, true); fireChange(); return; }
    if (!d) return; e.preventDefault();
    const t = clamp(to01(k.val) + d * (big ? 0.1 : 0.02), 0, 1); set(from01(t), false, true); clearTimeout(changeTimer); changeTimer = setTimeout(fireChange, 260);
  });
  paint();
  return { set: (v) => set(v, true), get: () => k.val, el: host };
}
/** Single-choice button row. */
function makeSeg(host, items, onPick) {
  host.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.v = it.v; b.textContent = it.label;
    if (it.title) b.title = it.title; host.appendChild(b);
  }
  const api = { set(v) { for (const b of host.children) b.setAttribute('aria-checked', String(b.dataset.v === String(v))); } };
  host.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || !host.contains(b)) return; api.set(b.dataset.v); onPick(b.dataset.v); });
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const bs = Array.from(host.children), i = bs.indexOf(document.activeElement); if (i < 0) return;
    e.preventDefault(); const n = bs[clamp(i + (e.key === 'ArrowRight' ? 1 : -1), 0, bs.length - 1)]; n.focus(); n.click();
  });
  return api;
}
function makeStep(host, onDec, onInc) {
  const [b0, b1] = $$('button', host), sp = $('span', host);
  b0.addEventListener('click', onDec); b1.addEventListener('click', onInc);
  return { text(t) { sp.textContent = t; }, enable(dec, inc) { b0.disabled = !dec; b1.disabled = !inc; } };
}
