/* LOWDOWN plugin bridge: only active when this page runs inside the JUCE plugin window.
   Everywhere else JB is null and none of this code runs. */
const JB = (() => {
  const J = window.__JUCE__;
  try { if (!J || !J.backend || !J.initialisationData || !(J.initialisationData.ldPlugin || []).length) return null; } catch (e) { return null; }
  const pending = new Map(), handlers = []; let seq = 0;
  J.backend.addEventListener('__juce__complete', (d) => { const r = pending.get(d.promiseId); if (r) { pending.delete(d.promiseId); r(d.result); } });
  J.backend.addEventListener('ld', (m) => { for (const h of handlers) { try { h(m); } catch (e) { console.error(e); } } });
  const platform = (J.initialisationData.__juce__platform || [])[0] || '';
  return {
    root: platform === 'windows' || platform === 'android' ? 'https://juce.backend/' : 'juce://juce.backend/',
    call(name, ...params) {
      return new Promise((res) => {
        const id = seq++; pending.set(id, res);
        try { J.backend.emitEvent('__juce__invoke', { name, params, resultId: id }); } catch (e) { pending.delete(id); res(null); }
      });
    },
    on(h) { handlers.push(h); },
  };
})();
env.plugin = !!JB;

const NP = { pos: 0, posAt: 0, rms: 0, smpBuf: null, seenKey: '', stable: 0, sent: { mid: '', wav: '' }, pal: '', aud: new Map(), stateTimer: 0 };

// ---------------------------------------------------------------- encoding
function b64Bytes(u8) {
  let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
/** 16-bit little-endian PCM as base64 (every platform the plugin runs on is little-endian). */
function b64I16(f) {
  const n = f.length, o = new Int16Array(n);
  for (let i = 0; i < n; i++) { const v = f[i] < -1 ? -1 : f[i] > 1 ? 1 : f[i]; o[i] = v < 0 ? v * 32768 : v * 32767; }
  return b64Bytes(new Uint8Array(o.buffer));
}
function monoOf(buf) {
  if (buf.numberOfChannels < 2) return buf.getChannelData(0);
  const a = buf.getChannelData(0), b = buf.getChannelData(1), o = new Float32Array(a.length);
  for (let i = 0; i < o.length; i++) o[i] = 0.5 * (a[i] + b[i]);
  return o;
}

// ---------------------------------------------------------------- playback goes to the host through the plugin
function nativeLevels() {
  JB.call('ldSetMix', st.l808, st.sampleOn ? st.lsample * (st.src && st.src.kind === 'audio' ? st.src.norm : 1) : 0);
}
function push808() { const { loopSec } = loopInfo(), r = render808(); return JB.call('ldSetLayer', '808', r.sr, loopSec, b64I16(r.f)); }
function pushSample() {
  const b = getSampleBuf(); if (NP.smpBuf === b) return Promise.resolve();
  NP.smpBuf = b; const { loopSec } = loopInfo();
  return JB.call('ldSetLayer', 'src', b.sampleRate, loopSec, b64I16(monoOf(b)));
}
function pluginPlay(on) { JB.call('ldPlay', !!on); }
function startNative() {
  stopPlayback(true);
  const { sec, bs, loopSec } = loopInfo();
  Object.assign(P, { loopSec, secS: sec.s, bs, on: true });
  NP.smpBuf = null; push808(); pushSample(); nativeLevels(); pluginPlay(true);
  NP.pos = 0; NP.posAt = performance.now(); NP.rms = 0; P.lvl = 0;
  setPlayUI(true); P.raf = requestAnimationFrame(tickNative);
}
function tickNative() {
  if (!P.on) return;
  const now = performance.now(), t = NP.pos + (now - NP.posAt) / 1000, beat = P.secS + (t % P.loopSec) / P.bs;
  R.playBeat = beat; if (now > (R.noFollow || 0)) ensureVisible(beat);
  paint();
  const lv = clamp(NP.rms * 3.2, 0, 1); P.lvl = lv > P.lvl ? lv : P.lvl * 0.85 + lv * 0.15; setSpeakerLevel(P.lvl);
  P.raf = requestAnimationFrame(tickNative);
}
function auditionNative(pitch, vel) {
  const sr = 44100, key = voiceKey() + '|' + pitch + '|' + vel;
  let f = NP.aud.get(key);
  if (!f) {
    f = S.renderPattern([{ start: 0, len: 2, pitch, vel }], { bpm: 120, startBeat: 0, endBeat: 2, sr, voice: voiceSpec(), drive: st.drive, lengthPct: st.length, glideMs: st.glide, wrap: false, keepTail: true, tailSec: 0.5 });
    if (NP.aud.size > 90) NP.aud.clear(); NP.aud.set(key, f);
  }
  JB.call('ldAudition', key, sr, '').then((ok) => { if (ok === false) JB.call('ldAudition', key, sr, b64I16(f)); });
}

// ---------------------------------------------------------------- files
async function pluginPick(kind) {
  const r = await JB.call('ldPickFile', kind);
  if (!r || !r.ok) { if (r && r.error) toast(r.error); return; }
  busy(true, 'Reading ' + String(r.name).slice(0, 36));
  try {
    const resp = await fetch(JB.root + 'file/' + r.token), ab = await resp.arrayBuffer();
    const f = { name: r.name, type: '', arrayBuffer: () => Promise.resolve(ab) };
    if (kind === '808') await loadCustom808(f); else await loadFile(f);
  } catch (e) { console.error(e); toast('That file could not be read.'); }
  finally { busy(false); }
}
const pick808 = () => (env.plugin ? pluginPick('808') : $('#file808').click());

// ---------------------------------------------------------------- export files for the drag tiles in the plugin window
/** Text that goes to the plugin travels percent-encoded, so no web view can mangle accents or symbols on the way. */
const enc = (s) => encodeURIComponent(String(s));

function exportPump() {
  if (!st.src || !st.derived || !st.notes.length) {
    if (NP.sent.mid || NP.sent.wav || NP.seenKey) { NP.sent = { mid: '', wav: '' }; NP.seenKey = ''; JB.call('ldClearExport'); }
    return;
  }
  const key = exportKey() + '|' + st.notes.length;
  if (key !== NP.seenKey) { NP.seenKey = key; NP.stable = 0; JB.call('ldExportDirty'); return; }
  if (NP.stable < 2) { NP.stable++; return; }
  if (NP.sent.mid !== key) {
    NP.sent.mid = key; const f = getMidiFile();
    JB.call('ldSetExport', 'mid', enc(f.name), enc(st.notes.length + (st.notes.length === 1 ? ' note' : ' notes')), b64Bytes(f.bytes));
  }
  if (NP.sent.wav !== key) {
    NP.sent.wav = key;
    if (loopInfo().loopSec > 70) { JB.call('ldSetExport', 'wav', '', enc('pick a section under a minute'), ''); return; }
    const f = getWavFile();
    JB.call('ldSetExport', 'wav', enc(f.name), enc('wav \u00b7 ' + voiceLabel()), b64Bytes(f.bytes));
  }
}

// ---------------------------------------------------------------- theme colours for the native export bar, state for the host project
function cssColor(name) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const c = document.createElement('canvas'); c.width = c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#000'; g.fillStyle = v; g.fillRect(0, 0, 1, 1);
  const d = g.getImageData(0, 0, 1, 1).data;
  return '#' + [d[0], d[1], d[2]].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function pushPalette() {
  if (!env.plugin) return;
  const p = {}; for (const k of ['bg', 'panel', 'line', 'ink', 'dim', 'acc', 'acc-ink']) p[k.replace('-', '')] = cssColor('--' + k);
  const s = JSON.stringify(p); if (s === NP.pal) return; NP.pal = s; JB.call('ldSetPalette', p);
}
function pluginSaveState() { clearTimeout(NP.stateTimer); NP.stateTimer = setTimeout(() => JB.call('ldSetState', JSON.stringify(prefs)), 300); }
function onNative(m) {
  if (!m) return;
  if (m.t === 'tick') { NP.pos = +m.pos || 0; NP.posAt = performance.now(); NP.rms = +m.rms || 0; }
  else if (m.t === 'toast') toast(String(m.text || ''));
}
function pluginInit() {
  document.documentElement.classList.add('plugin');
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  JB.on(onNative);
  if (window.matchMedia) { const mq = window.matchMedia('(prefers-color-scheme: dark)'); if (mq.addEventListener) mq.addEventListener('change', () => setTimeout(pushPalette, 50)); }
  pushPalette(); setInterval(exportPump, 350);
}
