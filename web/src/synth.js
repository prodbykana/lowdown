/* LOWDOWN synth: 52 built-in 808/sub voices, sample-based custom 808, offline renderer, WAV + ZIP writers, demo loop. */
(function (LD) {
'use strict';
const C = LD.core;
const TAU = Math.PI * 2;

// ------------------------------------------------------------------ wavetables
const TS = 4096, TABLES = {};
function table(kind) {
  if (TABLES[kind]) return TABLES[kind];
  const t = new Float32Array(TS + 1);
  const harm = { sine: [[1, 1]], tri: [], sq: [], saw: [], soft: [[1, 1], [2, 0.18], [3, 0.1]], round: [[1, 1], [3, 0.12], [5, 0.04]], pulse: [] }[kind] || [[1, 1]];
  if (kind === 'tri') for (let k = 1; k <= 15; k += 2) harm.push([k, (((k - 1) / 2) % 2 ? -1 : 1) / (k * k) * 8 / (Math.PI * Math.PI)]);
  if (kind === 'sq') for (let k = 1; k <= 15; k += 2) harm.push([k, 4 / Math.PI / k * 0.9]);
  if (kind === 'saw') for (let k = 1; k <= 10; k++) harm.push([k, (k % 2 ? 1 : -1) * 2 / Math.PI / k]);
  if (kind === 'pulse') for (let k = 1; k <= 14; k++) harm.push([k, 2 / (Math.PI * k) * Math.sin(Math.PI * k * 0.25)]);
  let pk = 0;
  for (let i = 0; i < TS; i++) { let v = 0; for (const [k, a] of harm) v += a * Math.sin(TAU * k * i / TS); t[i] = v; if (Math.abs(v) > pk) pk = Math.abs(v); }
  for (let i = 0; i < TS; i++) t[i] /= pk; t[TS] = t[0];
  return (TABLES[kind] = t);
}
const fastSat = (x) => (x < -3 ? -1 : x > 3 ? 1 : x * (27 + x * x) / (27 + 9 * x * x));

// ------------------------------------------------------------------ the 52 voices
// p: wave, pe (pitch-env start, semitones), pt (pitch-env time, ms), dc (decay, s), sus (held level), rl (release, ms), sat (drive), lp (Hz), ck (click), cd (ms), sub, det (cents), fm, wob (cents)
const D = { w: 'sine', pe: 14, pt: 32, dc: 1.4, sus: 0, rl: 60, sat: 0.6, lp: 9000, ck: 0, cd: 6, sub: 0, det: 0, fm: 0, wob: 0, mix: 0 };
const V = (group, name, o) => Object.assign({ group, name }, D, o);
const G1 = 'Classic', G2 = 'Dirty', G3 = 'Pure sub';
const PRESETS = [
  // Classic 808s: sine body, pitch drop, long natural tail
  V(G1, 'Boomer',      { pe: 16, pt: 38, dc: 1.9, sat: 0.9, ck: 0.12 }),
  V(G1, 'Long Haul',   { pe: 12, pt: 30, dc: 3.2, sat: 0.5, rl: 90 }),
  V(G1, 'Thump',       { pe: 20, pt: 24, dc: 0.7, sat: 1.0, ck: 0.2, cd: 5 }),
  V(G1, 'Punch Card',  { pe: 24, pt: 18, dc: 0.9, sat: 1.4, ck: 0.3, cd: 4 }),
  V(G1, 'Dusty Tape',  { pe: 13, pt: 40, dc: 1.6, sat: 1.2, lp: 2600, wob: 9 }),
  V(G1, 'Warm Room',   { pe: 10, pt: 45, dc: 1.8, sat: 0.4, lp: 1800, w: 'soft' }),
  V(G1, 'Round House', { pe: 9, pt: 50, dc: 1.3, sat: 0.7, w: 'round' }),
  V(G1, 'Heavy Lid',   { pe: 18, pt: 34, dc: 2.4, sat: 1.8, lp: 5200, ck: 0.1 }),
  V(G1, 'Low Tide',    { pe: 7, pt: 70, dc: 2.8, sat: 0.35, sub: 0.35 }),
  V(G1, 'Velvet Kick', { pe: 22, pt: 26, dc: 1.1, sat: 0.8, lp: 3600, ck: 0.15 }),
  V(G1, 'Roll Call',   { pe: 15, pt: 22, dc: 0.45, sat: 0.9, ck: 0.18, cd: 4 }),
  V(G1, 'Fat Cat',     { pe: 12, pt: 36, dc: 2.0, sat: 2.2, lp: 4200, w: 'soft' }),
  V(G1, 'Subway',      { pe: 8, pt: 60, dc: 2.6, sat: 0.6, sub: 0.5, lp: 1400 }),
  V(G1, 'Gravel Road', { pe: 14, pt: 30, dc: 1.5, sat: 3.2, lp: 3800, ck: 0.1 }),
  V(G1, 'Mono Mountain', { pe: 11, pt: 42, dc: 3.8, sus: 0.08, sat: 0.7, rl: 120 }),
  V(G1, 'Analog Rain', { pe: 17, pt: 33, dc: 1.7, sat: 1.0, wob: 5, w: 'round', det: 4 }),
  V(G1, 'Studio B',    { pe: 13, pt: 35, dc: 1.2, sat: 0.55, lp: 7000, ck: 0.08 }),
  V(G1, 'Back Alley',  { pe: 19, pt: 28, dc: 1.0, sat: 1.5, lp: 3000, wob: 7 }),
  // Dirty: driven, harmonically rich
  V(G2, 'Grit',        { pe: 14, pt: 30, dc: 1.4, sat: 4.5, lp: 4500 }),
  V(G2, 'Smash',       { pe: 20, pt: 20, dc: 0.9, sat: 7, lp: 5200, ck: 0.35, cd: 4 }),
  V(G2, 'Burnt Toast', { pe: 12, pt: 36, dc: 1.6, sat: 6, lp: 2400, w: 'soft' }),
  V(G2, 'Fuzzbox',     { pe: 10, pt: 40, dc: 2.0, sat: 9, lp: 3200, w: 'tri' }),
  V(G2, 'Crunchy',     { pe: 16, pt: 26, dc: 1.0, sat: 5, lp: 6500, ck: 0.25 }),
  V(G2, 'Overdrive',   { pe: 13, pt: 32, dc: 1.7, sat: 6.5, lp: 8000 }),
  V(G2, 'Blown Out',   { pe: 18, pt: 28, dc: 1.3, sat: 12, lp: 3500 }),
  V(G2, 'Rust',        { pe: 11, pt: 44, dc: 1.8, sat: 5.5, lp: 1900, wob: 11 }),
  V(G2, 'Scorch',      { pe: 22, pt: 22, dc: 0.8, sat: 8, lp: 7500, ck: 0.3, cd: 3 }),
  V(G2, 'Melt',        { pe: 9, pt: 55, dc: 2.4, sat: 5, lp: 1500, fm: 0.5 }),
  V(G2, 'Static',      { pe: 15, pt: 30, dc: 1.2, sat: 4, lp: 9500, ck: 0.5, cd: 12 }),
  V(G2, 'Splinter',    { w: 'saw', pe: 12, pt: 28, dc: 0.8, sat: 2.5, lp: 900 }),
  V(G2, 'Bitten',      { pe: 17, pt: 24, dc: 0.6, sat: 7, lp: 6000, ck: 0.4, cd: 5 }),
  V(G2, 'Tar Pit',     { pe: 7, pt: 65, dc: 3.0, sat: 7, lp: 1100, sub: 0.4 }),
  V(G2, 'Gnash',       { pe: 14, pt: 30, dc: 1.1, sat: 4, lp: 4000, fm: 1.4 }),
  V(G2, 'Cracked Cone', { pe: 19, pt: 26, dc: 1.0, sat: 10, lp: 2800, wob: 14 }),
  V(G2, 'Rage Fuel',   { pe: 24, pt: 18, dc: 0.7, sat: 11, lp: 6800, ck: 0.45, cd: 4, fm: 0.4 }),
  // Pure sub: sustained, no drop, clean
  V(G3, 'Pure Sine',   { pe: 0, pt: 10, dc: 1, sus: 1, sat: 0, rl: 80, ck: 0 }),
  V(G3, 'Soft Sine',   { pe: 0, pt: 10, dc: 1, sus: 1, sat: 0.15, rl: 120, lp: 400 }),
  V(G3, 'Hollow Tri',  { w: 'tri', pe: 0, dc: 1, sus: 1, sat: 0.2, rl: 90, lp: 1200 }),
  V(G3, 'Round Tri',   { w: 'tri', pe: 2, pt: 25, dc: 3, sus: 0.7, sat: 0.4, rl: 100, lp: 700 }),
  V(G3, 'Glass Sub',   { w: 'round', pe: 0, dc: 1, sus: 1, sat: 0.3, rl: 70, lp: 2500 }),
  V(G3, 'Felt Sub',    { pe: 3, pt: 40, dc: 3.5, sus: 0.55, sat: 0.2, rl: 150, lp: 380 }),
  V(G3, 'Dark Square', { w: 'sq', pe: 0, dc: 1, sus: 1, sat: 0.3, rl: 90, lp: 320 }),
  V(G3, 'Warm Sub',    { w: 'soft', pe: 1, pt: 30, dc: 2.5, sus: 0.8, sat: 0.7, rl: 110, lp: 900 }),
  V(G3, 'Chorus Sub',  { pe: 0, dc: 1, sus: 1, sat: 0.3, rl: 100, det: 9, lp: 1500 }),
  V(G3, 'Pulse Sub',   { w: 'pulse', pe: 0, dc: 1, sus: 1, sat: 0.4, rl: 80, lp: 450 }),
  V(G3, 'Ladder Sub',  { w: 'saw', pe: 0, dc: 1, sus: 1, sat: 1.2, rl: 100, lp: 260 }),
  V(G3, 'Rubber Sub',  { pe: 5, pt: 90, dc: 1.4, sus: 0.5, sat: 0.6, rl: 100, lp: 700 }),
  V(G3, 'Kick Sub',    { pe: 16, pt: 20, dc: 0.5, sus: 0.3, sat: 0.7, rl: 60, ck: 0.1 }),
  V(G3, 'Tape Sub',    { pe: 1, pt: 30, dc: 2.2, sus: 0.75, sat: 0.9, rl: 110, lp: 1000, wob: 8 }),
  V(G3, 'Velvet Sub',  { w: 'round', pe: 0, dc: 1, sus: 1, sat: 0.5, rl: 130, lp: 600, det: 3 }),
  V(G3, 'Low Beam',    { pe: 0, dc: 1, sus: 1, sat: 0.1, rl: 60, sub: 0.45 }),
  V(G3, 'Growl Sub',   { w: 'soft', pe: 0, dc: 1, sus: 1, sat: 1.6, rl: 90, lp: 700, fm: 0.8 }),
];
if (PRESETS.length !== 52) throw new Error('expected 52 sounds, got ' + PRESETS.length);
PRESETS.forEach((p, i) => { p.id = i; });

// MIDI note -> sounding frequency: MIDI 60 (FL C5) sounds C1, so a window of A4..C6 is A0..C2
const BASE_SHIFT = 36;
const noteHz = (pitch) => C.midiToHz(pitch - BASE_SHIFT);

/**
 * Render a monophonic 808 pattern. notes: [{start,len (beats), pitch, vel, slide}]
 * o: { bpm, startBeat, endBeat, sr, voice:{preset:p}|{sample:{data,sr,rootHz}}, drive (0..1), lengthPct (0..1), glideMs, wrap, tailSec }
 */
function renderPattern(notes, o) {
  const sr = o.sr || 44100, beatSec = 60 / o.bpm;
  const t0 = o.startBeat * beatSec, winSec = (o.endBeat - o.startBeat) * beatSec, tail = o.tailSec == null ? 1.5 : o.tailSec;
  const N = Math.ceil(winSec * sr), Ntot = N + Math.ceil(tail * sr);
  const out = new Float32Array(Ntot);
  const drive = C.clamp(o.drive || 0, 0, 1), lengthPct = C.clamp(o.lengthPct == null ? 1 : o.lengthPct, 0.04, 1);
  const glide = Math.max(1, o.glideMs == null ? 60 : o.glideMs) / 1000, alphaG = 1 - Math.exp(-1 / (sr * glide / 3));
  const list = notes.filter((n) => n.start + n.len > o.startBeat && n.start < o.endBeat + 1e-6).slice().sort((a, b) => a.start - b.start);
  // build voice chains: a slide note continues the previous voice
  const chains = [];
  for (const n of list) {
    const s = (n.start - o.startBeat) * beatSec, len = n.len * beatSec * lengthPct;
    const nn = { t: s, len, f: noteHz(n.pitch), vel: (n.vel || 100) / 127, end: s + len };
    const last = chains[chains.length - 1];
    if (n.slide && last && s <= last.gateEnd + 0.02) { last.notes.push(nn); last.gateEnd = Math.max(last.gateEnd, nn.end); }
    else chains.push({ notes: [nn], gateEnd: nn.end, t: s });
  }
  const P = o.voice.preset, S = o.voice.sample;
  const gainCal = P ? calibrate(P) : 0.6;
  const wt = P ? table(P.w) : null;
  const rl = Math.max(0.01, (P ? P.rl : 70) / 1000);
  const satG = P ? 1 + (P.sat + drive * 9) : 1 + drive * 9, satNorm = fastSat(satG);
  let seed = 12345;
  for (let ci = 0; ci < chains.length; ci++) {
    const ch = chains[ci], nextT = ci + 1 < chains.length ? chains[ci + 1].t : Infinity;
    const i0 = Math.max(0, Math.floor(ch.t * sr)), tOff = ch.gateEnd;
    const tEnd = Math.min(nextT + 0.006, tOff + rl * 7, winSec + tail - 0.001);
    const i1 = Math.min(Ntot, Math.ceil(tEnd * sr));
    let ni = 0, f = ch.notes[0].f, ph = 0, ph2 = 0, rp = 0, lpS = 0, lpC = 0, dc1 = 0, x1 = 0, vel = ch.notes[0].vel;
    const aDec = P ? Math.exp(-1 / (sr * P.dc)) : 1, pDec = P ? Math.exp(-1 / (sr * Math.max(0.002, P.pt / 1000))) : 1;
    let envD = 1, pEnv = 1;
    const pe = P ? Math.pow(2, P.pe / 12) - 1 : 0;
    const ckDec = P && P.ck ? Math.exp(-1 / (sr * Math.max(0.0005, P.cd / 1000))) : 0;
    let ckEnv = 1;
    const lpA = P ? 1 - Math.exp(-TAU * P.lp / sr) : 1;
    const rootHz = S ? S.rootHz : 1, sRatio = S ? S.sr / sr : 1;
    const wobR = P && P.wob ? TAU * 5.2 / sr : 0, wobD = P ? P.wob / 1200 * Math.LN2 : 0;
    let wobPh = 0;
    for (let i = i0; i < i1; i++) {
      const t = i / sr, tt = t - ch.t;
      while (ni + 1 < ch.notes.length && t >= ch.notes[ni + 1].t) { ni++; vel = ch.notes[ni].vel; }
      const target = ch.notes[ni].f;
      if (ni === 0 && tt < 1e-9) f = target; else f += (target - f) * alphaG;
      // release envelope after the gate closes; hard fade just before the next voice
      let rel = 1;
      if (t > tOff) rel = Math.exp(-(t - tOff) / rl * 1.0);
      let fade = 1; if (t > nextT) fade = Math.max(0, 1 - (t - nextT) / 0.006);
      const atk = Math.min(1, tt / (P ? 0.0016 : 0.003));
      let y;
      if (P) {
        const fm = f * (1 + pe * pEnv);
        const wob = wobR ? 1 + wobD * Math.sin(wobPh) : 1; if (wobR) wobPh += wobR;
        ph += fm * wob / sr; ph -= Math.floor(ph);
        let pos = ph * TS, ip = pos | 0, fr = pos - ip;
        if (P.fm) { const pm = P.fm * 0.35 * wt[(((ph * 2) % 1) * TS) | 0]; pos = (((ph + pm) % 1 + 1) % 1) * TS; ip = pos | 0; fr = pos - ip; }
        y = wt[ip] + (wt[ip + 1] - wt[ip]) * fr;
        if (P.det) { ph2 += fm * Math.pow(2, P.det / 1200) / sr; ph2 -= Math.floor(ph2); const p2 = ph2 * TS, i2 = p2 | 0; y = 0.5 * (y + wt[i2] + (wt[i2 + 1] - wt[i2]) * (p2 - i2)); }
        if (P.sub) { rp += fm * 0.5 / sr; rp -= Math.floor(rp); y += P.sub * wt[((rp * TS) | 0)]; }
        const env = (P.sus + (1 - P.sus) * envD);
        y *= env * 0.9;
        if (P.ck) { seed = (seed * 1664525 + 1013904223) >>> 0; const nz = (seed / 2147483648 - 1); lpC += 0.35 * (nz - lpC); y += P.ck * lpC * ckEnv * 2.2; ckEnv *= ckDec; }
        y = fastSat(y * satG) / satNorm;
        lpS += lpA * (y - lpS); y = lpS;
        envD *= aDec; pEnv *= pDec;
      } else {
        rp += (f / rootHz) * sRatio;
        const ip = rp | 0, fr = rp - ip;
        y = ip + 1 < S.data.length ? S.data[ip] + (S.data[ip + 1] - S.data[ip]) * fr : 0;
        if (drive > 0) { y = fastSat(y * satG) / satNorm; }
      }
      y *= atk * rel * fade * (0.55 + 0.45 * vel) * gainCal;
      // DC blocker
      const yo = y - x1 + 0.9989 * dc1; x1 = y; dc1 = yo;
      out[i] += yo;
    }
  }
  // soft limiter
  let pk = 0; for (let i = 0; i < Ntot; i++) { const v = out[i]; if (Math.abs(v) > pk) pk = Math.abs(v); }
  const lim = pk > 0.92 ? 0.92 / pk : 1;
  const res = new Float32Array(N);
  if (o.wrap) { for (let i = 0; i < Ntot; i++) res[i % N] += out[i] * lim; } else for (let i = 0; i < N; i++) res[i] = out[i] * lim;
  if (!o.wrap && tail > 0 && o.keepTail) { const full = new Float32Array(Ntot); for (let i = 0; i < Ntot; i++) full[i] = out[i] * lim; return full; }
  return res;
}

// per-preset gain so all sounds sit at a similar loudness
const CAL = new Map();
function calibrate(P) {
  if (CAL.has(P.id)) return CAL.get(P.id);
  CAL.set(P.id, 1);
  const sr = 22050, probe = renderPattern([{ start: 0, len: 2, pitch: 65, vel: 110 }], { bpm: 120, startBeat: 0, endBeat: 2, sr, voice: { preset: P }, tailSec: 0.1 });
  let s = 0, pk = 0; const n = Math.min(probe.length, Math.floor(0.6 * sr));
  for (let i = 0; i < n; i++) { s += probe[i] * probe[i]; if (Math.abs(probe[i]) > pk) pk = Math.abs(probe[i]); }
  const rms = Math.sqrt(s / n) + 1e-9;
  const g = Math.min(0.30 / rms, 0.95 / (pk + 1e-9));
  CAL.set(P.id, g); return g;
}

// ------------------------------------------------------------------ custom 808 sample: find its pitch
function detectSampleRoot(data, sr) {
  // use the sustained part just after the transient
  let pk = 0, pi = 0; for (let i = 0; i < data.length; i++) { const a = Math.abs(data[i]); if (a > pk) { pk = a; pi = i; } }
  const a = Math.min(data.length - 1, pi + Math.floor(0.04 * sr)), b = Math.min(data.length, a + Math.floor(0.45 * sr));
  let seg = data.subarray(a, b);
  if (seg.length < sr * 0.1) seg = data;
  const x = C.resample(seg, sr, 22050);
  const tr = LD.analysis.trackBass(x, 22050, 400);
  const hs = []; for (let i = 0; i < tr.nF; i++) if (tr.f0[i] > 0 && tr.clarity[i] > 0.6) hs.push(tr.f0[i]);
  let hz = 0;
  if (hs.length >= 2) { hs.sort((p, q) => p - q); hz = hs[hs.length >> 1]; }
  if (!hz) {                                      // fallback: strongest low spectral peak
    const N = 16384, re = new Float64Array(N), im = new Float64Array(N), w = C.hann(Math.min(x.length, N));
    for (let i = 0; i < Math.min(x.length, N); i++) re[i] = x[i] * w[i];
    C.getFFT(N)(re, im);
    let best = 0, bk = 0; for (let k = Math.ceil(25 * N / 22050); k < 250 * N / 22050; k++) { const m = Math.hypot(re[k], im[k]); if (m > best) { best = m; bk = k; } }
    hz = bk * 22050 / N || 55;
  }
  const m = C.hzToMidi(hz);
  return { hz, midi: m, note: Math.round(m) };
}

// ------------------------------------------------------------------ encoders
function encodeWav(x, sr, bits) {
  bits = bits || 24; const bps = bits / 8, n = x.length, out = new Uint8Array(44 + n * bps), dv = new DataView(out.buffer);
  const wr = (o, s) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  wr(0, 'RIFF'); dv.setUint32(4, 36 + n * bps, true); wr(8, 'WAVE'); wr(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * bps, true); dv.setUint16(32, bps, true); dv.setUint16(34, bits, true); wr(36, 'data'); dv.setUint32(40, n * bps, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, x[i]));
    if (bits === 16) { dv.setInt16(o, Math.round(v * 32767), true); o += 2; }
    else { const q = Math.round(v * 8388607); out[o] = q & 255; out[o + 1] = (q >> 8) & 255; out[o + 2] = (q >> 16) & 255; o += 3; }
  }
  return out;
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(d) { let c = 0xFFFFFFFF; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
/** store-only zip. files: [{name, data:Uint8Array}] */
function makeZip(files) {
  const enc = new TextEncoder(), parts = [], cd = []; let off = 0;
  const now = new Date(), dt = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(), tm = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  for (const f of files) {
    const nm = enc.encode(f.name), crc = crc32(f.data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, tm, true); h.setUint16(12, dt, true);
    h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), nm, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, tm, true); c.setUint16(14, dt, true);
    c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    cd.push(new Uint8Array(c.buffer), nm); off += 30 + nm.length + f.data.length;
  }
  let cdLen = 0; for (const p of cd) cdLen += p.length;
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdLen, true); e.setUint32(16, off, true);
  const all = parts.concat(cd, [new Uint8Array(e.buffer)]); let tot = 0; for (const p of all) tot += p.length;
  const out = new Uint8Array(tot); let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

// ------------------------------------------------------------------ simple keys sound for MIDI sources and the built-in demo
function pianoNote(buf, sr, t0, dur, midi, amp, seed, wrap) {
  // Nine decaying partials per note. Each partial is a rotating phasor and a running exponential,
  // so the inner loop has no sin() or exp() calls (about ten times faster than the direct form).
  const f0 = C.midiToHz(midi), L = buf.length, i0 = Math.floor(t0 * sr), n = Math.floor((dur + 0.45) * sr);
  const r = C.mulberry32(seed || midi * 31 + 7), att = 0.004 * sr, kRel = dur * sr, relMul = Math.exp(-1 / (0.07 * sr));
  for (let h = 1; h <= 9; h++) {
    const f = f0 * h * Math.sqrt(1 + 0.00015 * h * h); if (f > 9000) break;
    const a = amp * Math.pow(h, -1.15), tau = 1.5 / (1 + 0.6 * h), w = TAU * f / sr, ph = r() * 6.28;
    const cw = Math.cos(w), sw = Math.sin(w), decay = Math.exp(-1 / (tau * sr));
    let sn = Math.sin(ph), cs = Math.cos(ph), e = 1, rel = 0;
    for (let k = 0; k < n; k++) {
      let j = i0 + k; if (j >= L) { if (!wrap) break; j %= L; }
      let env = e; if (k < att) env *= k / att;
      if (k > kRel) { rel = rel === 0 ? Math.exp(-(k - kRel) / (0.07 * sr)) : rel * relMul; env *= rel; }
      buf[j] += a * env * sn;
      const s2 = sn * cw + cs * sw; cs = cs * cw - sn * sw; sn = s2; e *= decay;
    }
  }
}
function renderMidiSource(notes, bpm, sr, endBeat) {
  const beat = 60 / bpm, buf = new Float32Array(Math.ceil((endBeat * beat + 1.2) * sr));
  for (const n of notes) pianoNote(buf, sr, n.s * beat, (n.e - n.s) * beat, n.pitch, 0.12 * Math.sqrt(n.vel / 127));
  return buf;
}
function softBass(buf, sr, t0, dur, midi, amp, wrap) {
  const f = C.midiToHz(midi), L = buf.length, i0 = Math.floor(t0 * sr), n = Math.floor((dur + 0.08) * sr); let ph = 0;
  for (let k = 0; k < n; k++) {
    const t = k / sr; let env = Math.min(1, t / 0.006) * Math.exp(-t / 0.9); if (t > dur) env *= Math.exp(-(t - dur) / 0.03);
    ph += f / sr; const y = Math.sin(TAU * ph) + 0.25 * Math.sin(TAU * 2 * ph);
    let j = i0 + k; if (j >= L) { if (!wrap) break; j %= L; } buf[j] += amp * env * y;
  }
}
function drumHit(buf, sr, t0, kind, amp, rnd, wrap) {
  const L = buf.length, i0 = Math.floor(t0 * sr);
  const len = Math.floor((kind === 'kick' ? 0.32 : kind === 'snare' ? 0.2 : 0.05) * sr); let ph = 0, lp = 0;
  for (let k = 0; k < len; k++) {
    const t = k / sr; let y = 0;
    if (kind === 'kick') { ph += (46 + 90 * Math.exp(-t / 0.035)) / sr; y = Math.sin(TAU * ph) * Math.exp(-t / 0.11); }
    else if (kind === 'snare') { const nz = rnd() * 2 - 1; lp += 0.55 * (nz - lp); ph += 185 / sr; y = (0.7 * (nz - 0.5 * lp) + 0.5 * Math.sin(TAU * ph)) * Math.exp(-t / 0.055); }
    else { const nz = rnd() * 2 - 1; y = (nz - lp) * Math.exp(-t / 0.012); lp += 0.85 * (nz - lp); }
    let j = i0 + k; if (j >= L) { if (!wrap) break; j %= L; } buf[j] += amp * y;
  }
}
/** A one-minute-friendly loop in F minor at 84 BPM (8 bars, wrapped tail, light drums and bass) so the tool opens with something real to analyse. */
function demoLoop(sr) {
  sr = sr || 44100;
  const bpm = 84, beat = 60 / bpm, bars = 8, N = Math.round(bars * 4 * beat * sr), buf = new Float32Array(N);
  const prog = [[5, [0, 3, 7, 10]], [1, [0, 4, 7, 11]], [10, [0, 3, 7, 10]], [0, [0, 4, 7, 10]]]; // Fm7 Dbmaj7 Bbm7 C7
  const rnd = C.mulberry32(42), W = true;
  const melPos = [[0, 2], [1.5, 0.5], [2, 1], [3.5, 0.5]];
  for (let c = 0; c < bars; c++) {
    const [root, iv] = prog[c % 4], t = c * 4 * beat;
    const base = 48 + (root > 6 ? root - 12 : root);
    iv.forEach((v, k) => pianoNote(buf, sr, t + k * 0.011, 4 * beat * 0.98, base + v, 0.1, 100 + c * 7 + k, W));
    pianoNote(buf, sr, t, 4 * beat * 0.98, base + 12, 0.06, 500 + c, W);
    for (const [b, d] of melPos) {
      if (c % 4 === 3 && b === 3.5) continue;
      const tone = iv[Math.floor(rnd() * 4)];
      pianoNote(buf, sr, t + b * beat, d * beat * 0.9, 72 + ((root + tone) % 12) % 12 - (root > 6 ? 0 : 0), 0.07, 900 + c * 5 + Math.floor(b * 4), W);
    }
    // bass: root, repeat, fifth pick-up
    const bm = 36 + (root > 6 ? root - 12 : root) + 12 * (root > 6 ? 1 : 0);
    softBass(buf, sr, t, 1.45 * beat, bm, 0.2, W); softBass(buf, sr, t + 1.5 * beat, 0.45 * beat, bm, 0.16, W);
    softBass(buf, sr, t + 2.5 * beat, 0.45 * beat, bm + 7, 0.14, W); softBass(buf, sr, t + 3 * beat, 0.9 * beat, bm, 0.18, W);
    // drums: kick 1, 2.5; snare 2, 4; hats on eighths
    drumHit(buf, sr, t, 'kick', 0.26, rnd, W); drumHit(buf, sr, t + 2.5 * beat, 'kick', 0.2, rnd, W);
    drumHit(buf, sr, t + 1 * beat, 'snare', 0.2, rnd, W); drumHit(buf, sr, t + 3 * beat, 'snare', 0.2, rnd, W);
    for (let h = 0; h < 8; h++) drumHit(buf, sr, t + h * 0.5 * beat, 'hat', h % 2 ? 0.05 : 0.08, rnd, W);
  }
  return { data: buf, sr, bpm, name: 'Demo loop.wav' };
}

LD.synth = { PRESETS, BASE_SHIFT, noteHz, renderPattern, detectSampleRoot, encodeWav, makeZip, crc32, renderMidiSource, demoLoop, pianoNote, calibrate };
})(typeof LD !== 'undefined' ? LD : (globalThis.LD = globalThis.LD || {}));
