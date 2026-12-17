/* LOWDOWN app (part 4): sound, playback, export, popovers, wiring */
const NSOUNDS = S.PRESETS.length;
Object.assign(st.voice, { useCustom: false });
const voiceSpec = () => (st.voice.useCustom && st.voice.custom ? { sample: st.voice.custom } : { preset: S.PRESETS[st.voice.id] });
const voiceLabel = () => (st.voice.useCustom && st.voice.custom ? st.voice.custom.name : S.PRESETS[st.voice.id].name);
const voiceKey = () => (st.voice.useCustom && st.voice.custom ? 'c:' + st.voice.custom.name + st.voice.custom.rootHz.toFixed(2) : 'p:' + st.voice.id) + '|' + st.drive.toFixed(2) + '|' + st.length.toFixed(2) + '|' + st.glide;
const safeName = (s) => String(s).replace(/[♯#]/g, 's').replace(/♭/g, 'b').replace(/[^A-Za-z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').trim();
const ui = {};

// ---------------------------------------------------------------- audition
let auditionCache = new Map(), auditionSrc = null;
function audition(pitch, vel) {
  if (env.plugin) { auditionNative(pitch, vel); return; }
  try { ensureAudio(); } catch (e) { return; }
  const key = voiceKey() + '|' + pitch + '|' + vel + '|' + actx.sampleRate;
  let buf = auditionCache.get(key);
  if (!buf) {
    const sr = actx.sampleRate;
    const f = S.renderPattern([{ start: 0, len: 2, pitch, vel }], { bpm: 120, startBeat: 0, endBeat: 2, sr, voice: voiceSpec(), drive: st.drive, lengthPct: st.length, glideMs: st.glide, wrap: false, keepTail: true, tailSec: 0.5 });
    buf = actx.createBuffer(1, f.length, sr); buf.copyToChannel(f, 0);
    if (auditionCache.size > 90) auditionCache.clear(); auditionCache.set(key, buf);
  }
  const now = actx.currentTime;
  if (auditionSrc) { try { auditionSrc.gn.gain.setTargetAtTime(0, now, 0.008); auditionSrc.s.stop(now + 0.06); } catch (e) { /* already stopped */ } }
  const gn = actx.createGain(); gn.connect(g808);
  const s = actx.createBufferSource(); s.buffer = buf; s.connect(gn); s.start(); auditionSrc = { s, gn };
}
function applyLevels() {
  if (env.plugin) { nativeLevels(); return; }
  if (!actx) return; const t = actx.currentTime;
  g808.gain.setTargetAtTime(st.l808, t, 0.015);
  gSample.gain.setTargetAtTime(st.sampleOn ? st.lsample * (st.src && st.src.kind === 'audio' ? st.src.norm : 1) : 0, t, 0.015);
}

// ---------------------------------------------------------------- loop playback
const P = { on: false, t0: 0, loopSec: 1, secS: 0, bs: 0.5, s808: null, sSmp: null, raf: 0, lvl: 0, wave: null };
let sampleBuf = null, sampleKey = '';
function invalidateSampleBuf() { sampleBuf = null; sampleKey = ''; }
function loopInfo() { const sec = curSection(), bs = beatSec(); return { sec, bs, loopSec: (sec.e - sec.s) * bs }; }
function getSampleBuf() {
  const { sec, bs, loopSec } = loopInfo(), d = st.derived, key = [st.src.id, d.bpm.toFixed(3), sec.s, sec.e].join('|');
  if (sampleBuf && sampleKey === key) return sampleBuf;
  let buf;
  if (st.src.kind === 'audio') {
    const sr = st.src.sr, N = Math.max(1, Math.ceil(loopSec * sr)), off = Math.round((d.t0 + sec.s * bs) * sr), nc = st.src.chs.length;
    buf = actx.createBuffer(nc, N, sr);
    const fade = Math.min(Math.floor(0.004 * sr), N >> 1);
    for (let c = 0; c < nc; c++) {
      const out = buf.getChannelData(c), src = st.src.chs[c];
      for (let i = 0; i < N; i++) { const j = off + i; out[i] = j >= 0 && j < src.length ? src[j] : 0; }
      if (st.section || off !== 0) for (let i = 0; i < fade; i++) { const g = i / fade; out[i] *= g; out[N - 1 - i] *= g; }
    }
  } else {
    const sr = 22050, N = Math.max(1, Math.ceil(loopSec * sr)), f = new Float32Array(N);
    for (const n of d.notes) {
      if (n.e <= sec.s || n.s >= sec.e) continue;
      const s0 = Math.max(n.s, sec.s);
      S.pianoNote(f, sr, (s0 - sec.s) * bs, (Math.min(n.e, sec.e) - s0) * bs, n.pitch, 0.1 * Math.sqrt(n.vel / 127), n.pitch * 31 + Math.round(n.s * 10), true);
    }
    let pk = 0; for (let i = 0; i < N; i++) { const a = Math.abs(f[i]); if (a > pk) pk = a; }
    const g = pk > 0 ? 0.85 / pk : 1; for (let i = 0; i < N; i++) f[i] *= g;
    buf = actx.createBuffer(1, N, sr); buf.copyToChannel(f, 0);
  }
  sampleBuf = buf; sampleKey = key; return buf;
}
function render808() {
  const { sec } = loopInfo(), sr = actx.sampleRate;
  return { sr, f: S.renderPattern(st.notes, { bpm: st.derived.bpm, startBeat: sec.s, endBeat: sec.e, sr, voice: voiceSpec(), drive: st.drive, lengthPct: st.length, glideMs: st.glide, wrap: true }) };
}
function build808Buf() {
  const r = render808(), b = actx.createBuffer(1, Math.max(1, r.f.length), r.sr); b.copyToChannel(r.f, 0); return b;
}
function makeLoop(buf, dest, when, offset) {
  const gn = actx.createGain(); gn.gain.setValueAtTime(0, when); gn.gain.linearRampToValueAtTime(1, when + 0.005); gn.connect(dest);
  const s = actx.createBufferSource(); s.buffer = buf; s.loop = true; s.connect(gn); s.start(when, offset || 0);
  return { s, gn };
}
function stopLoop(l, at) {
  if (!l) return; const t = at == null ? actx.currentTime : at;
  try { l.gn.gain.cancelScheduledValues(t); l.gn.gain.setTargetAtTime(0, t, 0.006); l.s.stop(t + 0.06); } catch (e) { /* already stopped */ }
}
function startPlayback() {
  if (!st.src || !st.derived) { toast('Load a sample first, or press Demo.'); return; }
  try { ensureAudio(); } catch (e) { toast('Audio is not available in this browser.'); return; }
  if (env.plugin) { startNative(); return; }
  stopPlayback(true);
  const { sec, bs, loopSec } = loopInfo(), when = actx.currentTime + 0.06;
  Object.assign(P, { t0: when, loopSec, secS: sec.s, bs });
  P.s808 = makeLoop(build808Buf(), g808, when, 0); P.sSmp = makeLoop(getSampleBuf(), gSample, when, 0);
  P.on = true; P.wave = new Float32Array(an.fftSize); applyLevels(); setPlayUI(true); P.raf = requestAnimationFrame(playTick);
}
function stopPlayback(quiet) {
  if (!P.on) { R.playBeat = null; if (!quiet) setPlayUI(false); return; }
  stopLoop(P.s808); stopLoop(P.sSmp); P.s808 = P.sSmp = null; P.on = false; cancelAnimationFrame(P.raf); R.playBeat = null; if (env.plugin) pluginPlay(false);
  setSpeakerLevel(0); if (!quiet) setPlayUI(false); drawRoll();
}
function restartPlaybackIfOn() { if (P.on) { stopPlayback(true); startPlayback(); } }
function togglePlay() { if (P.on) stopPlayback(); else startPlayback(); }
function setPlayUI(on) {
  $('#btnPlay').classList.toggle('on', on); $('#playLab').textContent = on ? 'STOP' : 'PLAY'; $('#playState').textContent = on ? 'playing' : 'stopped';
  $('#btnPlay svg').innerHTML = on ? '<rect x="6" y="6" width="12" height="12" rx="1.5"/>' : '<path d="M7 4l13 8-13 8z"/>';
}
function setSpeakerLevel(v) { $('#speaker').style.setProperty('--lvl', v.toFixed(3)); }
function playTick() {
  if (!P.on) return;
  const t = actx.currentTime - P.t0, beat = t < 0 ? P.secS : P.secS + (t % P.loopSec) / P.bs;
  R.playBeat = beat; if (performance.now() > (R.noFollow || 0)) ensureVisible(beat);
  paint();
  an.getFloatTimeDomainData(P.wave); let s = 0; for (let i = 0; i < P.wave.length; i++) s += P.wave[i] * P.wave[i];
  const lv = clamp(Math.sqrt(s / P.wave.length) * 3.2, 0, 1); P.lvl = lv > P.lvl ? lv : P.lvl * 0.85 + lv * 0.15; setSpeakerLevel(P.lvl);
  P.raf = requestAnimationFrame(playTick);
}
let refreshTimer = 0;
function scheduleAudioRefresh() {
  if (!P.on) return;
  clearTimeout(refreshTimer); refreshTimer = setTimeout(swap808, 140);
}
function swap808() {
  if (!P.on || !st.derived) return;
  const { sec, loopSec } = loopInfo();
  if (Math.abs(loopSec - P.loopSec) > 1e-6 || sec.s !== P.secS) { restartPlaybackIfOn(); return; }
  if (env.plugin) { push808(); return; }
  const buf = build808Buf(), now = actx.currentTime + 0.02, early = now <= P.t0, old = P.s808;
  P.s808 = makeLoop(buf, g808, early ? P.t0 : now, early ? 0 : (now - P.t0) % P.loopSec); stopLoop(old, early ? P.t0 : now);
}

// ---------------------------------------------------------------- voices
function afterVoiceChange(play) {
  auditionCache.clear(); renderVoice(); scheduleAudioRefresh(); st.ver++; updateExportTiles(); rememberPrefs();
  if (play !== false) { const n = st.notes[0]; audition(n ? n.pitch : Math.round((R.low + R.high) / 2), 108); }
}
function renderVoice() {
  const custom = st.voice.useCustom && st.voice.custom, p = S.PRESETS[st.voice.id];
  $('#voiceGroup').textContent = custom ? 'Your 808' : p.group; $('#voiceName').textContent = custom ? st.voice.custom.name : p.name;
  $('#spkNote').textContent = st.voice.custom ? (custom ? 'Your 808 · root ' + C.noteName(st.voice.custom.rootNote, 'std', false) : 'Your 808 is loaded: pick it in the sound list') : 'Drop your own 808 on the speaker';
  for (const b of $$('#soundPop .sounds button')) b.setAttribute('aria-pressed', String(!custom && +b.dataset.id === st.voice.id));
  const yb = $('#soundPop .yours'); if (yb) yb.setAttribute('aria-pressed', String(!!custom));
}
function stepVoice(d) { st.voice.useCustom = false; st.voice.id = mod(st.voice.id + d, NSOUNDS); afterVoiceChange(); }
async function loadCustom808(file) {
  if (!file) return;
  busy(true, 'Reading your 808…');
  try {
    ensureAudio(); const buf = await decode(await file.arrayBuffer());
    const chs = []; for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) chs.push(buf.getChannelData(c));
    let mono = C.toMono(chs); const maxN = Math.floor(buf.sampleRate * 8); if (mono.length > maxN) mono = mono.subarray(0, maxN);
    let pk = 0; for (let i = 0; i < mono.length; i++) { const a = Math.abs(mono[i]); if (a > pk) pk = a; }
    if (pk < 1e-4) throw new Error('silent');
    const data = new Float32Array(mono.length), g = 0.9 / pk; for (let i = 0; i < mono.length; i++) data[i] = mono[i] * g;
    const root = S.detectSampleRoot(data, buf.sampleRate);
    st.voice.custom = { name: safeName(file.name.replace(/\.[^.]+$/, '')).slice(0, 26) || 'Your 808', data, sr: buf.sampleRate, rootHz: C.midiToHz(root.note), rootNote: root.note };
    st.voice.useCustom = true; afterVoiceChange(); toast('Your 808 is on the speaker, root note ' + C.noteName(root.note, 'std', false) + '. Wrong note? Fix it in the sound list.');
  } catch (err) { console.error(err); toast('That sound could not be read. Try a short WAV or MP3.'); }
  finally { busy(false); }
}
function buildSoundPop() {
  const pop = $('#soundPop'); let html = '<h3>Your own 808</h3><div class="yourrow"><button type="button" class="btn yours" aria-pressed="false">Use it</button><span class="yinfo"></span><button type="button" class="btn ghost" id="yLoad">Load a file…</button><span class="step" id="yRoot"><button type="button" aria-label="Root a semitone down">−</button><span>—</span><button type="button" aria-label="Root a semitone up">+</button></span></div>';
  for (const grp of ['Classic', 'Dirty', 'Pure sub']) {
    html += '<h3>' + grp + '</h3><div class="sounds">';
    for (const p of S.PRESETS) if (p.group === grp) html += '<button type="button" data-id="' + p.id + '" aria-pressed="false">' + p.name + '</button>';
    html += '</div>';
  }
  pop.innerHTML = html;
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.id != null) { st.voice.id = +b.dataset.id; st.voice.useCustom = false; afterVoiceChange(); }
    else if (b.classList.contains('yours')) { if (st.voice.custom) { st.voice.useCustom = true; afterVoiceChange(); } else pick808(); }
    else if (b.id === 'yLoad') pick808();
  });
  const yr = $('#yRoot', pop), [m0, m1] = $$('button', yr);
  const bump = (d) => { const cu = st.voice.custom; if (!cu) return; cu.rootNote += d; cu.rootHz = C.midiToHz(cu.rootNote); updateYours(); afterVoiceChange(); };
  m0.addEventListener('click', () => bump(-1)); m1.addEventListener('click', () => bump(1));
}
function updateYours() {
  const cu = st.voice.custom, pop = $('#soundPop');
  $('.yinfo', pop).textContent = cu ? cu.name : 'no file yet'; $('#yRoot span', pop).textContent = cu ? C.noteName(cu.rootNote, 'std', false) : '—';
  $('.yours', pop).disabled = false;
  for (const b of $$('#yRoot button', pop)) b.disabled = !cu;
}

// ---------------------------------------------------------------- popovers
function placePop(pop, ax, ay, aw) {
  pop.classList.add('on'); pop.style.left = '0px'; pop.style.top = '0px';
  const w = pop.offsetWidth, h = pop.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
  let x = clamp(ax, 8, Math.max(8, vw - w - 8)), y = ay + 6; if (y + h > vh - 8) y = Math.max(8, ay - h - 40);
  pop.style.left = x + 'px'; pop.style.top = y + 'px';
}
function closePops() { for (const p of $$('.pop')) p.classList.remove('on'); }
function openSoundPop() { const r = $('#voicePick').getBoundingClientRect(); updateYours(); renderVoice(); placePop($('#soundPop'), r.left - 40, r.bottom); }
function openChordPop(i, cx, cy) {
  const pop = $('#chordPop'), c = st.chordsUsed[i], d = st.derived; if (!c) return;
  const rawS = c.os != null ? c.os : c.s, key = rawS.toFixed(2), flats = d.flats;
  let html = '<h3>Chord · bar ' + (Math.floor(c.s / 4) + 1) + ', beat ' + (Math.round((c.s % 4) * 100) / 100 + 1) + '</h3><div class="roots">';
  for (let r = 0; r < 12; r++) html += '<button type="button" data-r="' + r + '" aria-pressed="' + (r === c.root) + '">' + C.pcName(r, flats) + '</button>';
  html += '</div><div class="quals">';
  H.QUALS.forEach((q, qi) => { html += '<button type="button" data-q="' + qi + '" aria-pressed="' + (qi === c.qi) + '">' + (q.q || 'maj') + '</button>'; });
  html += '</div><div class="foot"><button type="button" class="btn" data-act="silence">Silence</button><button type="button" class="btn ghost" data-act="reset"' + (c.edited ? '' : ' disabled') + '>Back to detected</button></div>';
  pop.innerHTML = html;
  pop.onclick = (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    let ed = null;
    if (b.dataset.r != null) ed = { root: +b.dataset.r, qi: c.qi }; else if (b.dataset.q != null) ed = { root: c.root, qi: +b.dataset.q }; else if (b.dataset.act === 'silence') ed = { root: -1, qi: 0 };
    if (b.dataset.act === 'reset') commit(() => { delete st.chordEdits[key]; });
    else if (ed) commit(() => { st.chordEdits[key] = ed; });
    else return;
    const j = st.chordsUsed.findIndex((x) => (x.os != null ? x.os : x.s).toFixed(2) === key);
    if (j >= 0 && st.chordsUsed[j].root >= 0) openChordPop(j, cx, cy); else closePops();
    restartPlaybackIfOn();
  };
  placePop(pop, cx - 20, cy + 8);
}

// ---------------------------------------------------------------- export
const EXP = { midi: null, wav: null };
const exportKey = () => st.ver + '|' + voiceKey() + '|' + (st.section ? st.section.s + '-' + st.section.e : 'w') + '|' + (st.derived ? st.derived.bpm.toFixed(2) : '');
function baseName() { const d = st.derived; return safeName('Lowdown ' + keyName(d.key, d.flats) + ' ' + Math.round(d.bpm) + ' BPM'); }
function exportNotes() {
  const sec = curSection(), out = [];
  for (const n of st.notes) {
    if (n.start >= sec.e - 1e-6 || n.start + n.len <= sec.s + 1e-6) continue;
    const s = Math.max(n.start, sec.s), e = Math.min(n.start + n.len, sec.e);
    out.push({ start: s - sec.s, len: e - s, pitch: n.pitch, vel: n.vel, slide: !!n.slide && n.start >= sec.s });
  }
  return out;
}
function getMidiFile() {
  const key = exportKey(); if (EXP.midi && EXP.midi.key === key) return EXP.midi;
  if (EXP.midi) URL.revokeObjectURL(EXP.midi.url);
  const bytes = M.writeMidi(exportNotes(), st.derived.bpm, { name: baseName() }), blob = new Blob([bytes], { type: 'audio/midi' });
  return (EXP.midi = { key, name: baseName() + '.mid', bytes, url: URL.createObjectURL(blob), mime: 'audio/midi' });
}
function renderExportAudio() {
  const sec = curSection(), d = st.derived, sr = 44100;
  const f = S.renderPattern(exportNotes(), { bpm: d.bpm, startBeat: 0, endBeat: sec.e - sec.s, sr, voice: voiceSpec(), drive: st.drive, lengthPct: st.length, glideMs: st.glide, wrap: false, keepTail: true, tailSec: 2.2 });
  const loopN = Math.ceil((sec.e - sec.s) * 60 / d.bpm * sr);
  let last = f.length - 1; while (last > loopN && Math.abs(f[last]) < 4e-4) last--;
  const end = Math.min(f.length, Math.max(loopN, last + Math.floor(0.04 * sr)));
  let pk = 0; for (let i = 0; i < end; i++) { const a = Math.abs(f[i]); if (a > pk) pk = a; }
  const g = pk > 0 ? 0.89 / pk : 1, out = new Float32Array(end), fade = Math.min(end, Math.floor(0.03 * sr));
  for (let i = 0; i < end; i++) out[i] = f[i] * g * (i > end - fade ? (end - i) / fade : 1);
  return out;
}
function getWavFile() {
  const key = exportKey(); if (EXP.wav && EXP.wav.key === key) return EXP.wav;
  if (EXP.wav) URL.revokeObjectURL(EXP.wav.url);
  const bytes = S.encodeWav(renderExportAudio(), 44100, 24), blob = new Blob([bytes], { type: 'audio/wav' });
  return (EXP.wav = { key, name: baseName() + ' ' + safeName(voiceLabel()) + '.wav', bytes, url: URL.createObjectURL(blob), mime: 'audio/wav' });
}
function saveFile(f) {
  if (env.inArtifact && !env.downloads) { toast('Saving is not available in this view.'); return; }
  if (env.downloads) {
    const zipName = f.name.replace(/\.[^.]+$/, '') + '.zip', zip = S.makeZip([{ name: f.name, data: f.bytes }]);
    env.downloads.save({ filename: zipName, data: new Blob([zip], { type: 'application/zip' }) })
      .then(() => toast('Saved ' + zipName + '. The ' + (f.mime === 'audio/wav' ? '.wav' : '.mid') + ' file is inside it.'))
      .catch((err) => { if (err && err.code === 'declined') return; toast('Could not save that here' + (err && err.message ? ': ' + err.message : '.')); });
  } else {
    const a = $('#dl'); a.href = f.url; a.download = f.name; a.click(); toast('Saved ' + f.name);
  }
}
function canExport() { if (!st.src || !st.derived || !st.notes.length) { toast(st.src ? 'There are no notes to export in this section.' : 'Load a sample first.'); return false; } return true; }
function updateExportTiles() {
  $('#tileMidi').textContent = st.notes.length + (st.notes.length === 1 ? ' note' : ' notes'); $('#tileWav').textContent = 'wav · ' + voiceLabel();
  const off = !st.src || !st.notes.length; for (const id of ['#saveMid', '#saveWav']) $(id).disabled = off;
}
function bindDragTile(el, get) {
  el.addEventListener('dragstart', (e) => {
    if (!st.src || !st.notes.length) { e.preventDefault(); return; }
    let f; try { f = get(); } catch (err) { e.preventDefault(); console.error(err); return; }
    e.dataTransfer.effectAllowed = 'copy';
    try { e.dataTransfer.setData('DownloadURL', f.mime + ':' + f.name + ':' + f.url); e.dataTransfer.setData('text/plain', f.name); } catch (err) { /* some browsers refuse custom types */ }
    el.classList.add('dragging');
  });
  el.addEventListener('dragend', () => el.classList.remove('dragging'));
  const act = () => { if (canExport()) saveFile(get()); };
  el.addEventListener('click', act);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
}

// ---------------------------------------------------------------- theme and prefs
const effectiveDark = () => { const t = document.documentElement.getAttribute('data-theme'); return t ? t === 'dark' : !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); };
function paintThemeBtn() {
  $('#btnTheme').innerHTML = effectiveDark() ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
}
function setTheme(t) { if (t) document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme'); R.pal = null; paintThemeBtn(); drawRoll(); if (env.plugin) setTimeout(pushPalette, 30); }
function rememberPrefs() {
  Object.assign(prefs, { naming: st.naming, quant: st.quant, voiceId: st.voice.id, drive: st.drive, length: st.length, glide: st.glide, l808: st.l808, lsample: st.lsample, mode: st.style.mode, genre: st.style.genre, follow: st.style.follow });
  savePrefs();
}

// ---------------------------------------------------------------- controls
const GENRE_LABEL = { 'R&B': 'R&B', 'Boom Bap': 'Boom Bap' };
function syncControls() {
  $('#ld').dataset.mode = st.style.mode;
  ui.segMode.set(st.style.mode); ui.segFollow.set(st.style.follow); ui.segGenre.set(st.style.genre); ui.segSub.set(st.style.sub);
  ui.kDensity.set(st.style.density * 100); ui.kBounce.set(st.style.bounce * 100); ui.kSlide.set(st.style.slide * 100);
  ui.segQuant.set(String(st.quant)); ui.segNames.set(st.naming);
  const w = effWin(), oct = st.win.oct;
  ui.stLow.text(noteLabel(w.low)); ui.stHigh.text(noteLabel(w.high)); ui.stOct.text((oct > 0 ? '+' : '') + oct);
  ui.stLow.enable(w.low > 0, st.win.high - st.win.low > 11); ui.stHigh.enable(st.win.high - st.win.low > 11, w.high < 127);
  ui.stOct.enable(oct > -3 && w.low - 12 >= 0, oct < 3 && w.high + 12 <= 127);
  $('#btnSample').setAttribute('aria-pressed', String(st.sampleOn)); $('#btnSample').classList.toggle('on', st.sampleOn);
  renderVoice(); syncHistoryButtons(); renderReadouts();
}
const inEditable = (t) => t && t.closest && t.closest('input,select,textarea,[contenteditable="true"]');
function onKey(e) {
  if (inEditable(e.target)) return;
  const mod_ = e.ctrlKey || e.metaKey, k = e.key;
  if (mod_ && (k === 'z' || k === 'Z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod_ && (k === 'y' || k === 'Y')) { e.preventDefault(); redo(); return; }
  if (mod_ && (k === 'a' || k === 'A') && document.activeElement === R.cv) { e.preventDefault(); st.sel = new Set(st.notes); drawRoll(); return; }
  if (k === 'Escape') { closePops(); if (st.sel.size) { st.sel.clear(); drawRoll(); } return; }
  const interactive = e.target.closest && e.target.closest('button,a,summary,[role="button"],[role="slider"],[role="radio"],select');
  if ((e.code === 'Space' || k === ' ') && !interactive) { e.preventDefault(); togglePlay(); return; }
  if (k === 'Delete' || k === 'Backspace') { if (st.sel.size && !interactive) { e.preventDefault(); deleteSelected(); } return; }
  if (st.sel.size && (!interactive || e.target === R.cv) && !mod_) {
    const step = st.quant > 0 ? st.quant : 0.25;
    if (k === 'ArrowLeft') { e.preventDefault(); nudgeSelected(-step, 0); } else if (k === 'ArrowRight') { e.preventDefault(); nudgeSelected(step, 0); }
    else if (k === 'ArrowUp') { e.preventDefault(); nudgeSelected(0, e.shiftKey ? 12 : 1); } else if (k === 'ArrowDown') { e.preventDefault(); nudgeSelected(0, e.shiftKey ? -12 : -1); }
  }
}
function buildControls() {
  ui.segMode = makeSeg($('#segMode'), [{ v: 'creative', label: 'Creative' }, { v: 'complex', label: 'Complex' }, { v: 'sub', label: 'Sub' }], (v) => { commit(() => { st.style.mode = v; }); rememberPrefs(); });
  ui.segFollow = makeSeg($('#segFollow'), [{ v: 'root', label: 'Root notes' }, { v: 'bass', label: 'Bass line' }], (v) => { commit(() => { st.style.follow = v; }); rememberPrefs(); });
  ui.segGenre = makeSeg($('#segGenre'), PT.GENRES.map((g) => ({ v: g, label: g })), (v) => { commit(() => { st.style.genre = v; }); rememberPrefs(); });
  ui.segSub = makeSeg($('#segSub'), [{ v: 'hold', label: 'Hold' }, { v: 'bars', label: 'Bars' }, { v: 'half', label: 'Half' }, { v: 'beats', label: 'Beats' }, { v: 'push', label: 'Push' }], (v) => commit(() => { st.style.sub = v; }));
  const pct = (v) => Math.round(v) + '%';
  ui.kDensity = makeKnob($('[data-k=density]'), { label: 'Density', min: 0, max: 100, value: st.style.density * 100, def: 50, fmt: pct, onChange: (v) => commit(() => { st.style.density = v / 100; }) });
  ui.kBounce = makeKnob($('[data-k=bounce]'), { label: 'Bounce', min: 0, max: 100, value: st.style.bounce * 100, def: 50, fmt: pct, onChange: (v) => commit(() => { st.style.bounce = v / 100; }) });
  ui.kSlide = makeKnob($('[data-k=slide]'), { label: 'Slide', min: 0, max: 100, value: st.style.slide * 100, def: 40, fmt: pct, onChange: (v) => commit(() => { st.style.slide = v / 100; }) });
  $('#btnSpin').addEventListener('click', () => commit(() => { st.style.seed++; }));
  $('#btnShuffle').addEventListener('click', () => commit(() => { const others = PT.GENRES.filter((g) => g !== st.style.genre); st.style.genre = others[Math.floor(Math.random() * others.length)]; st.style.seed = 1 + Math.floor(Math.random() * 998); }));
  // detect
  const bassKnob = (sel, label, o, key, conv) => makeKnob($(sel), Object.assign({ label, onChange: (v) => { st.ctrl[key] = conv(v); if (st.src && st.src.kind === 'audio') rederive('Re-tracking bass…'); } }, o));
  ui.kLp = bassKnob('[data-k=lp]', 'Low-pass', { min: 60, max: 600, value: 250, def: 250, log: true, step: 5, fmt: (v) => Math.round(v) + ' Hz' }, 'lp', (v) => v);
  ui.kSens = bassKnob('[data-k=sens]', 'Sensitivity', { min: 0, max: 100, value: 50, def: 50, fmt: pct }, 'sens', (v) => v / 100);
  ui.kMin = bassKnob('[data-k=minlen]', 'Min length', { min: 40, max: 800, value: 300, def: 300, step: 10, fmt: (v) => Math.round(v) + ' ms' }, 'minLen', (v) => v);
  // voice
  const regen = () => { auditionCache.clear(); scheduleAudioRefresh(); st.ver++; updateExportTiles(); rememberPrefs(); };
  ui.kDrive = makeKnob($('[data-k=drive]'), { label: 'Drive', min: 0, max: 100, value: st.drive * 100, def: 0, fmt: (v) => String(Math.round(v)), onInput: (v) => { st.drive = v / 100; regen(); }, onChange: () => audition(st.notes[0] ? st.notes[0].pitch : 60, 108) });
  ui.kLength = makeKnob($('[data-k=length]'), { label: 'Length', min: 4, max: 100, value: st.length * 100, def: 100, fmt: (v) => (v >= 100 ? 'FULL' : Math.round(v) + '%'), onInput: (v) => { st.length = v / 100; regen(); }, onChange: () => audition(st.notes[0] ? st.notes[0].pitch : 60, 108) });
  ui.kGlide = makeKnob($('[data-k=glide]'), { label: 'Glide', min: 1, max: 400, value: st.glide, def: 60, log: true, fmt: (v) => Math.round(v) + ' ms', onInput: (v) => { st.glide = Math.round(v); regen(); } });
  ui.k808 = makeKnob($('[data-k=l808]'), { label: '808', min: 0, max: 100, value: st.l808 * 100, def: 80, fmt: (v) => String(Math.round(v)), onInput: (v) => { st.l808 = v / 100; applyLevels(); rememberPrefs(); } });
  ui.kSample = makeKnob($('[data-k=lsample]'), { label: 'Sample', min: 0, max: 100, value: st.lsample * 100, def: 50, fmt: (v) => String(Math.round(v)), onInput: (v) => { st.lsample = v / 100; applyLevels(); rememberPrefs(); } });
  // grid and range
  ui.segQuant = makeSeg($('#segQuant'), [{ v: '0', label: 'Off' }, { v: '0.25', label: '1/16' }, { v: '0.5', label: '1/8' }, { v: '1', label: '1/4' }, { v: '4', label: 'Bar' }], (v) => {
    const q = +v, prev = st.quant;
    if (!st.dirty && st.src && (q >= 1 || prev >= 1 || (st.style.mode === 'creative' && st.style.follow === 'bass'))) commit(() => { st.quant = q; }); else st.quant = q;
    rememberPrefs();
  });
  ui.segNames = makeSeg($('#segNames'), [{ v: 'fl', label: 'FL C5', title: 'Middle C is called C5' }, { v: 'std', label: 'Std C4', title: 'Middle C is called C4' }, { v: 'abl', label: 'Abl/Logic C3', title: 'Middle C is called C3' }], (v) => { st.naming = v; R.pal = R.pal; syncControls(); drawRoll(); rememberPrefs(); });
  ui.stLow = makeStep($('#stLow'), () => commit(() => { st.win.low--; }), () => commit(() => { st.win.low++; }));
  ui.stHigh = makeStep($('#stHigh'), () => commit(() => { st.win.high--; }), () => commit(() => { st.win.high++; }));
  ui.stOct = makeStep($('#stOct'), () => commit(() => { st.win.oct--; }), () => commit(() => { st.win.oct++; }));
}
function bindEvents() {
  const file = $('#file'), f808 = document.createElement('input'); f808.type = 'file'; f808.accept = 'audio/*'; f808.id = 'file808'; f808.hidden = true; document.body.appendChild(f808);
  $('#btnLoad').addEventListener('click', () => (env.plugin ? pluginPick('source') : file.click()));
  file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; loadFile(f); });
  f808.addEventListener('change', () => { const f = f808.files[0]; f808.value = ''; loadCustom808(f); });
  $('#btnDemo').addEventListener('click', loadDemo);
  $('#btnClear').addEventListener('click', clearSource);
  $('#btnUndo').addEventListener('click', undo); $('#btnRedo').addEventListener('click', redo);
  $('#zoomIn').addEventListener('click', () => setZoom(st.zoom * 1.25)); $('#zoomOut').addEventListener('click', () => setZoom(st.zoom / 1.25));
  $('#btnTheme').addEventListener('click', () => { const t = effectiveDark() ? 'light' : 'dark'; setTheme(t); prefs.theme = t; savePrefs(); });
  // tempo and key
  const bpmIn = $('#bpmIn');
  bpmIn.addEventListener('change', () => {
    const v = parseFloat(String(bpmIn.value).replace(',', '.'));
    if (st.src && isFinite(v) && v >= 40 && v <= 260) { st.ctrl.bpm = Math.round(v * 100) / 100; st.ctrl.bpmSource = 'manual'; rederive('Re-gridding…'); } else renderReadouts();
  });
  bpmIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') bpmIn.blur(); });
  const setBpm = (f) => { if (!st.derived) return; const v = st.derived.bpm * f; if (v < 40 || v > 260) { toast('That tempo is out of range.'); return; } st.ctrl.bpm = Math.round(v * 100) / 100; st.ctrl.bpmSource = 'manual'; rederive('Re-gridding…'); };
  $('#bpmHalf').addEventListener('click', () => setBpm(0.5)); $('#bpmDouble').addEventListener('click', () => setBpm(2));
  $('#bpmReset').addEventListener('click', () => { st.ctrl.bpm = null; st.ctrl.bpmSource = null; rederive('Re-gridding…'); });
  $('#keySel').addEventListener('change', (e) => {
    const v = e.target.value;
    if (v === 'auto') { st.ctrl.key = null; st.ctrl.keySource = null; } else { const p = v.split(':'); st.ctrl.key = { tonic: +p[0], mode: p[1] }; st.ctrl.keySource = 'manual'; }
    rederive('Re-reading chords…');
  });
  $('#secReset').addEventListener('click', () => setSection(null));
  // trial
  $('#btnPlay').addEventListener('click', togglePlay);
  $('#btnSample').addEventListener('click', () => { st.sampleOn = !st.sampleOn; $('#btnSample').setAttribute('aria-pressed', String(st.sampleOn)); $('#btnSample').classList.toggle('on', st.sampleOn); applyLevels(); });
  $('#voicePrev').addEventListener('click', () => stepVoice(-1)); $('#voiceNext').addEventListener('click', () => stepVoice(1));
  $('#voicePick').addEventListener('click', (e) => { e.stopPropagation(); if ($('#soundPop').classList.contains('on')) closePops(); else openSoundPop(); });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.pop') && !e.target.closest('#voicePick')) { const cp = $('#chordPop'), sp = $('#soundPop'); if (cp.classList.contains('on') || sp.classList.contains('on')) closePops(); } }, true);
  // files dropped anywhere / on the speaker
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0;
  let depth = 0; const veil = $('#dropveil'), spk = $('#speaker');
  window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; veil.classList.add('on'); });
  window.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) { veil.classList.remove('on'); spk.classList.remove('over'); } });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return; e.preventDefault(); depth = 0; veil.classList.remove('on'); spk.classList.remove('over');
    const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (!f) return;
    if (e.target.closest && e.target.closest('#speaker')) loadCustom808(f); else loadFile(f);
  });
  spk.addEventListener('dragenter', (e) => { if (hasFiles(e)) spk.classList.add('over'); }); spk.addEventListener('dragover', (e) => { if (hasFiles(e)) spk.classList.add('over'); });
  spk.addEventListener('dragleave', (e) => { if (!spk.contains(e.relatedTarget)) spk.classList.remove('over'); });
  spk.addEventListener('click', pick808); spk.style.cursor = 'pointer'; spk.tabIndex = 0; spk.setAttribute('role', 'button');
  spk.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick808(); } });
  // export
  bindDragTile($('#dragMidi'), getMidiFile); bindDragTile($('#dragWav'), getWavFile);
  $('#saveMid').addEventListener('click', () => { if (canExport()) saveFile(getMidiFile()); });
  $('#saveWav').addEventListener('click', () => { if (canExport()) saveFile(getWavFile()); });
  document.addEventListener('keydown', onKey);
  R.box.addEventListener('wheel', () => { R.noFollow = performance.now() + 2500; }, { passive: true });
  R.box.addEventListener('pointerdown', () => { R.noFollow = performance.now() + 2500; });
}
/** Web fonts are added after first paint, so a slow or blocked font host never holds the page back. */
function loadFonts() {
  try {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '%%FONTS%%';
    (document.head || document.documentElement).appendChild(l);
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => drawRoll());
  } catch (e) { /* the page works with the fallback fonts */ }
}
async function initEnv() {
  if (env.plugin) { try { pluginInit(); } catch (e) { console.error(e); } return; }
  try {
    env.inArtifact = !!(window.claude && typeof window.claude.use === 'function');
    if (env.inArtifact) {
      for (const id of ['#dragMidi', '#dragWav']) { const t = $(id); t.draggable = false; t.classList.add('clickonly'); t.title = 'Click to save'; t.querySelector('.t1').textContent = 'SAVE'; }
      const dl = await window.claude.use('downloads');
      if (dl && typeof dl.save === 'function') { env.downloads = dl; $('#exportNote').textContent = 'Here a file is saved as a .zip with the .mid or .wav inside. The standalone version saves them directly and lets you drag them into your DAW.'; }
      else { $('#exportNote').textContent = 'Saving is switched off in this view.'; }
      updateExportTiles();
    }
  } catch (e) { env.inArtifact = false; }
}
function boot() {
  const p = prefs;
  if (p.naming && C.NAMING[p.naming] != null) st.naming = p.naming;
  if ([0, 0.25, 0.5, 1, 4].indexOf(p.quant) >= 0) st.quant = p.quant;
  if (Number.isInteger(p.voiceId) && p.voiceId >= 0 && p.voiceId < NSOUNDS) st.voice.id = p.voiceId;
  for (const [k, lo, hi] of [['drive', 0, 1], ['length', 0.04, 1], ['glide', 1, 400], ['l808', 0, 1], ['lsample', 0, 1]]) if (typeof p[k] === 'number' && isFinite(p[k])) st[k] = clamp(p[k], lo, hi);
  if (['creative', 'complex', 'sub'].indexOf(p.mode) >= 0) st.style.mode = p.mode;
  if (PT.GENRES.indexOf(p.genre) >= 0) st.style.genre = p.genre;
  if (p.follow === 'root' || p.follow === 'bass') st.style.follow = p.follow;
  if (p.theme === 'dark' || p.theme === 'light') document.documentElement.setAttribute('data-theme', p.theme);
  else if (env.plugin) document.documentElement.setAttribute('data-theme', 'dark'); // plugin windows open dark, like the DAW around them
  buildControls(); buildSoundPop(); bindRoll(); bindEvents();
  paintThemeBtn(); renderKeyOptions(); layoutRoll(); syncControls(); updateExportTiles(); paint();
  initEnv(); if (!env.plugin) loadFonts();
  // The demo loop is built after first paint, so the page shows up and answers at once.
  busy(true, 'Warming up the demo loop…');
  setTimeout(() => { if (!st.src) loadDemo(); else busy(false); }, 450);
}
boot();
if (window.__LD_DEBUG__) Object.assign(window.__LD_DEBUG__, { JB, NP, pluginPick, env, st, R, P, derive, regenerate, undo, redo, audition, getMidiFile, getWavFile, exportNotes, noteAt, bxOf, pyOf, noteRect, usedChords, ensureAudio, setSection });
