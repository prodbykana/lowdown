/* LOWDOWN audio analysis: onset envelope, tempo + grid, harmonic chroma, bass tracker. */
(function (LD) {
'use strict';
const C = LD.core;
const SR = 22050;

// ---------------------------------------------------------------- onset envelope
function onsetEnvelope(x, sr) {
  const N = 1024, hop = 256, pad = N / 2;
  const xp = new Float32Array(x.length + N); xp.set(x, pad);
  const nF = Math.floor(x.length / hop) + 1;
  const nb = 28, fmin = 30, fmax = Math.min(10000, sr * 0.45), binHz = sr / N, nbins = N / 2 + 1;
  const mel = (f) => 2595 * Math.log10(1 + f / 700), imel = (m) => 700 * (Math.pow(10, m / 2595) - 1);
  const m0 = mel(fmin), m1 = mel(fmax), cen = [];
  for (let i = 0; i < nb + 2; i++) cen.push(imel(m0 + (m1 - m0) * i / (nb + 1)));
  const fbK0 = new Int32Array(nb), fbW = [];
  for (let b = 0; b < nb; b++) {
    const lo = cen[b], c = cen[b + 1], hi = cen[b + 2];
    const k0 = Math.max(0, Math.floor(lo / binHz)), k1 = Math.min(nbins - 1, Math.ceil(hi / binHz));
    const w = []; let s = 0;
    for (let k = k0; k <= k1; k++) {
      const f = k * binHz; let v = f < c ? (f - lo) / (c - lo) : (hi - f) / (hi - c);
      v = Math.max(0, v); w.push(v); s += v;
    }
    if (s <= 0) { w.length = 0; w.push(1); fbK0[b] = Math.min(nbins - 1, Math.round(c / binHz)); s = 1; } else fbK0[b] = k0;
    fbW.push(w.map((v) => v / s));
  }
  const win = C.hann(N), flux = new Float32Array(nF);
  const prev = new Float64Array(nb), cur = new Float64Array(nb);
  C.stftMagnitudes(xp, N, hop, nF, win, (f, mag) => {
    for (let b = 0; b < nb; b++) {
      const w = fbW[b], k0 = fbK0[b]; let e = 0;
      for (let j = 0; j < w.length; j++) e += w[j] * mag[k0 + j];
      cur[b] = Math.log(1 + 40 * e);
    }
    let fl = 0;
    for (let b = 0; b < nb; b++) {
      const pm = Math.max(prev[b], b > 0 ? prev[b - 1] : 0, b < nb - 1 ? prev[b + 1] : 0);
      const d = cur[b] - pm; if (d > 0) fl += d;
    }
    flux[f] = f === 0 ? 0 : fl;
    prev.set(cur);
  });
  // remove slow trend, rectify, normalise
  const fps = sr / hop, w = Math.max(3, Math.round(fps * 0.4)), env = new Float32Array(nF);
  const cs = new Float64Array(nF + 1); for (let i = 0; i < nF; i++) cs[i + 1] = cs[i] + flux[i];
  for (let i = 0; i < nF; i++) {
    const a = Math.max(0, i - w), b = Math.min(nF, i + w + 1), m = (cs[b] - cs[a]) / (b - a);
    env[i] = Math.max(0, flux[i] - m);
  }
  const sorted = Float32Array.from(env).sort(); const p98 = sorted[Math.floor(sorted.length * 0.98)] || 1;
  for (let i = 0; i < nF; i++) env[i] /= (p98 + 1e-9);
  return { env, fps };
}

// ---------------------------------------------------------------- tempo
function smoothGauss(a, sigma) {
  const r = Math.ceil(sigma * 3), k = []; let s = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-0.5 * i * i / (sigma * sigma)); k.push(v); s += v; }
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) {
    let acc = 0;
    for (let j = -r; j <= r; j++) { const idx = i + j; if (idx >= 0 && idx < a.length) acc += a[idx] * k[j + r]; }
    out[i] = acc / s;
  }
  return out;
}
function interpAt(a, pos) {
  if (pos < 0 || pos > a.length - 1) return 0;
  const i = Math.floor(pos), f = pos - i;
  return i + 1 < a.length ? a[i] * (1 - f) + a[i + 1] * f : a[i];
}
/** Mean envelope at beat positions for a tempo/phase, relative to the overall mean (grid strength). */
function gridStrength(envS, fps, bpm, phaseSec) {
  const T = 60 / bpm * fps; let s = 0, n = 0;
  for (let p = phaseSec * fps; p < envS.length - 1; p += T) { s += interpAt(envS, p); n++; }
  let m = 0; for (let i = 0; i < envS.length; i++) m += envS[i]; m /= envS.length;
  return n ? (s / n) / (m + 1e-9) : 0;
}
function bestPhase(envS, fps, bpm) {
  const T = 60 / bpm * fps, steps = Math.max(16, Math.round(T * 2));
  let best = -1, bp = 0;
  for (let s = 0; s < steps; s++) {
    const p0 = T * s / steps; let sum = 0, n = 0;
    for (let p = p0; p < envS.length - 1; p += T) { sum += interpAt(envS, p); n++; }
    const v = n ? sum / n : 0;
    if (v > best) { best = v; bp = p0; }
  }
  return { phaseSec: bp / fps, score: best };
}
const TEMPO_CFG = { w2: 0.2, w3: 0.1, w4: 0.1, center: 112, sigma: 0.7, floor: 0.25 };
function estimateTempo(onset) {
  const { env, fps } = onset, M = env.length, cfg = TEMPO_CFG;
  let mean = 0; for (let i = 0; i < M; i++) mean += env[i]; mean /= M;
  const e = new Float32Array(M); let varr = 0;
  for (let i = 0; i < M; i++) { e[i] = env[i] - mean; varr += e[i] * e[i]; }
  const maxLag = Math.min(M - 2, Math.floor(fps * 6));
  const R = new Float32Array(maxLag + 1);
  for (let L = 1; L <= maxLag; L++) {
    let s = 0; for (let i = 0; i + L < M; i++) s += e[i] * e[i + L];
    R[L] = s / (M - L) / (varr / M + 1e-12);
  }
  const lagLo = Math.max(2, Math.floor(fps * 60 / 200)), lagHi = Math.min(maxLag, Math.ceil(fps * 60 / 55));
  const S = new Float32Array(maxLag + 1);
  let bestL = lagLo, best = -1e9;
  for (let L = lagLo; L <= lagHi; L++) {
    let v = R[L];
    if (2 * L <= maxLag) v += cfg.w2 * R[2 * L];
    if (3 * L <= maxLag) v += cfg.w3 * R[3 * L];
    if (4 * L <= maxLag) v += cfg.w4 * R[4 * L];
    const bpm = 60 * fps / L, prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / cfg.center) / cfg.sigma, 2));
    S[L] = v * (cfg.floor + (1 - cfg.floor) * prior);
    if (S[L] > best) { best = S[L]; bestL = L; }
  }
  let Lr = bestL;
  if (bestL > lagLo && bestL < lagHi) {
    const a = S[bestL - 1], b = S[bestL], c = S[bestL + 1], d = a - 2 * b + c;
    if (d < 0) Lr = bestL + 0.5 * (a - c) / d;
  }
  const bpm0 = 60 * fps / Lr;
  // fine search with a comb over the smoothed envelope
  const envS = smoothGauss(env, 1.5);
  let bb = bpm0, bs = -1, bph = 0;
  for (let b = bpm0 * 0.975; b <= bpm0 * 1.025; b += 0.05) {
    const r = bestPhase(envS, fps, b);
    if (r.score > bs) { bs = r.score; bb = b; bph = r.phaseSec; }
  }
  return { bpm: bb, bpmCoarse: bpm0, phaseSec: bph, envS };
}

// ---------------------------------------------------------------- harmonic chroma
const HW = [1, 0.45, 0.25, 0.15];
function chromaPass(x, sr) {
  const N = 8192, hop = 1024, pad = N / 2;
  const xp = new Float32Array(x.length + N); xp.set(x, pad);
  const nF = Math.floor(x.length / hop) + 1, binHz = sr / N;
  const kmin = Math.ceil(60 / binHz), kmax = Math.min(N / 2 - 2, Math.floor(5000 / binHz));
  const MAXP = 40;
  const pkF = new Float32Array(nF * MAXP), pkA = new Float32Array(nF * MAXP), pkN = new Uint8Array(nF);
  const frameMax = new Float32Array(nF), rms = new Float32Array(nF);
  const win = C.hann(N);
  const candK = new Int32Array(512), candA = new Float64Array(512);
  C.stftMagnitudes(xp, N, hop, nF, win, (f, A) => {
    let mx = 0; for (let k = kmin; k <= kmax; k++) if (A[k] > mx) mx = A[k];
    frameMax[f] = mx;
    // time-domain rms of the (unwindowed) frame
    let s = 0; const o = f * hop; for (let i = 0; i < N; i++) { const v = xp[o + i]; s += v * v; }
    rms[f] = Math.sqrt(s / N);
    if (mx < 1e-5) return;
    const thr = mx * 0.02; let nc = 0;
    for (let k = kmin; k <= kmax && nc < 512; k++) {
      const a = A[k];
      if (a > thr && a > A[k - 1] && a >= A[k + 1]) { candK[nc] = k; candA[nc] = a; nc++; }
    }
    // keep the strongest MAXP
    const idx = Array.from({ length: nc }, (_, i) => i).sort((p, q) => candA[q] - candA[p]).slice(0, MAXP);
    let n = 0;
    for (const i of idx) {
      const k = candK[i], l0 = Math.log(A[k - 1] + 1e-12), l1 = Math.log(A[k] + 1e-12), l2 = Math.log(A[k + 1] + 1e-12);
      const den = l0 - 2 * l1 + l2; let d = den < 0 ? 0.5 * (l0 - l2) / den : 0;
      if (d > 0.5) d = 0.5; if (d < -0.5) d = -0.5;
      pkF[f * MAXP + n] = (k + d) * binHz; pkA[f * MAXP + n] = Math.exp(l1 - 0.25 * (l0 - l2) * d); n++;
    }
    pkN[f] = n;
  });
  // tuning estimate (circular mean of pitch deviation from 12-TET, strong peaks only)
  let sx = 0, sy = 0, sw = 0;
  for (let f = 0; f < nF; f++) {
    for (let j = 0; j < pkN[f]; j++) {
      const a = pkA[f * MAXP + j]; if (a < 0.1 * frameMax[f]) continue;
      const m = C.hzToMidi(pkF[f * MAXP + j]), d = m - Math.round(m), w = Math.sqrt(a);
      sx += w * Math.cos(C.PI2 * d); sy += w * Math.sin(C.PI2 * d); sw += w;
    }
  }
  let tuning = 0;
  if (sw > 0 && Math.hypot(sx, sy) / sw > 0.25) tuning = Math.atan2(sy, sx) / C.PI2;      // semitones
  const chroma = new Float32Array(nF * 12), lowChroma = new Float32Array(nF * 12), energy = new Float32Array(nF);
  for (let f = 0; f < nF; f++) {
    for (let j = 0; j < pkN[f]; j++) {
      const fr = pkF[f * MAXP + j], a = pkA[f * MAXP + j], w0 = Math.sqrt(a);
      const m = C.hzToMidi(fr) - tuning;
      for (let h = 1; h <= HW.length; h++) {
        const mh = m - 12 * Math.log2(h);
        if (mh < 33) break;
        const pc = C.mod(mh, 12), i0 = Math.floor(pc), fr2 = pc - i0, w = w0 * HW[h - 1];
        chroma[f * 12 + i0] += w * (1 - fr2); chroma[f * 12 + (i0 + 1) % 12] += w * fr2;
      }
      if (fr <= 260) {
        const pc = C.mod(m, 12), i0 = Math.floor(pc), fr2 = pc - i0;
        lowChroma[f * 12 + i0] += w0 * (1 - fr2); lowChroma[f * 12 + (i0 + 1) % 12] += w0 * fr2;
      }
    }
    let e = 0; for (let i = 0; i < 12; i++) e += chroma[f * 12 + i]; energy[f] = e;
  }
  return { chroma, lowChroma, energy, rms, nF, hop, N, sr, tuning, hopSec: hop / sr };
}

// ---------------------------------------------------------------- bass tracker (NSDF / McLeod)
function trackBass(x, sr, cutoff) {
  const lp = C.lowpass4(x, Math.min(cutoff, sr * 0.2), sr);
  const D = Math.max(1, Math.floor(sr / 5600)), fs = sr / D, n = Math.floor(lp.length / D);
  const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = lp[i * D];
  const W = 1024, hop = 256, nF = Math.max(1, Math.floor(n / hop) + 1), pad = W / 2;
  const yp = new Float64Array(n + W); for (let i = 0; i < n; i++) yp[pad + i] = y[i];
  const cs2 = new Float64Array(yp.length + 1); for (let i = 0; i < yp.length; i++) cs2[i + 1] = cs2[i] + yp[i] * yp[i];
  const tauMin = Math.max(3, Math.floor(fs / 420)), tauMax = Math.min(W / 2 - 2, Math.ceil(fs / 30));
  const f0 = new Float32Array(nF), clarity = new Float32Array(nF), rms = new Float32Array(nF);
  const ns = new Float64Array(tauMax + 3);
  for (let f = 0; f < nF; f++) {
    const off = f * hop;
    const e = (cs2[off + W] - cs2[off]); rms[f] = Math.sqrt(e / W);
    if (rms[f] < 1e-5) continue;
    for (let tau = 1; tau <= tauMax + 1; tau++) {
      const m = W - tau; let r = 0;
      for (let j = 0; j < m; j++) r += yp[off + j] * yp[off + j + tau];
      const den = (cs2[off + m] - cs2[off]) + (cs2[off + W] - cs2[off + tau]);
      ns[tau] = den > 1e-12 ? 2 * r / den : 0;
    }
    let i = 1; while (i < tauMax && ns[i] > 0) i++;
    const peaks = []; let maxV = 0;
    while (i < tauMax) {
      while (i < tauMax && ns[i] <= 0) i++;
      let bv = -1, bi = i;
      while (i < tauMax && ns[i] > 0) { if (ns[i] > bv) { bv = ns[i]; bi = i; } i++; }
      if (bv > 0 && bi >= tauMin && bi <= tauMax) { peaks.push([bi, bv]); if (bv > maxV) maxV = bv; }
    }
    if (!peaks.length) continue;
    let pick = peaks[0];
    for (const p of peaks) if (p[1] >= 0.88 * maxV) { pick = p; break; }
    const t = pick[0], a = ns[t - 1], b = ns[t], c = ns[t + 1], d = a - 2 * b + c;
    const dt = d < 0 ? 0.5 * (a - c) / d : 0, tau = t + Math.max(-0.5, Math.min(0.5, dt));
    f0[f] = fs / tau; clarity[f] = b - 0.25 * (a - c) * dt;
  }
  return { f0, clarity, rms, nF, hopSec: hop * D / sr, centerOffsetSec: 0, sr, cutoff };
}
/** Turn a pitch track into notes (seconds). params: sensitivity 0..1, minLenMs */
function bassNotes(track, params, tuning) {
  const sens = params.sensitivity == null ? 0.5 : params.sensitivity, minLen = (params.minLenMs == null ? 300 : params.minLenMs) / 1000;
  const { f0, clarity, rms, nF, hopSec } = track;
  const sr = [...rms].sort((a, b) => a - b), p95 = sr[Math.floor(sr.length * 0.95)] || 1;
  const thC = 0.9 - 0.4 * sens, thR = p95 * (0.30 - 0.27 * sens);
  const midiF = new Float32Array(nF).fill(NaN), voiced = new Uint8Array(nF);
  for (let i = 0; i < nF; i++) {
    if (f0[i] > 0 && clarity[i] >= thC && rms[i] >= thR) { voiced[i] = 1; midiF[i] = C.hzToMidi(f0[i]) - (tuning || 0); }
  }
  // 5-frame median on voiced neighbours
  const med = new Float32Array(nF).fill(NaN);
  for (let i = 0; i < nF; i++) {
    if (!voiced[i]) continue;
    const v = []; for (let j = i - 2; j <= i + 2; j++) if (j >= 0 && j < nF && voiced[j]) v.push(midiF[j]);
    v.sort((a, b) => a - b); med[i] = v[v.length >> 1];
  }
  const notes = []; let cur = null;
  const close = () => { if (cur) { notes.push(cur); cur = null; } };
  for (let i = 0; i < nF; i++) {
    if (!voiced[i]) { if (cur && i - cur.last > 2) close(); continue; }
    const p = Math.round(med[i]);
    if (cur && cur.p === p && i - cur.last <= 3) { cur.last = i; cur.cl += clarity[i]; cur.n++; }
    else { close(); cur = { p, first: i, last: i, cl: clarity[i], n: 1 }; }
  }
  close();
  const out = notes.map((n) => ({ t0: Math.max(0, (n.first - 0.5) * hopSec), t1: (n.last + 0.5) * hopSec, midi: n.p, conf: n.cl / n.n }))
    .filter((n) => n.t1 - n.t0 >= minLen);
  // merge neighbours with the same pitch separated by a short gap
  const merged = [];
  for (const n of out) {
    const l = merged[merged.length - 1];
    if (l && l.midi === n.midi && n.t0 - l.t1 < 0.12) { l.t1 = n.t1; l.conf = (l.conf + n.conf) / 2; } else merged.push({ ...n });
  }
  return merged;
}

// ---------------------------------------------------------------- orchestration (stage 1: heavy)
function prepareAudio(mono, sr, opts) {
  opts = opts || {};
  let x = sr === SR ? mono : C.resample(mono, sr, SR);
  let peak = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; }
  if (peak > 0 && peak !== 1) { const g = 0.9 / peak; const y = new Float32Array(x.length); for (let i = 0; i < x.length; i++) y[i] = x[i] * g; x = y; }
  const duration = x.length / SR;
  const onset = onsetEnvelope(x, SR);
  const tempo = estimateTempo(onset);
  const ch = chromaPass(x, SR);
  const bassTracks = {};
  bassTracks[250] = trackBass(x, SR, 250);
  return { kind: 'audio', x, sr: SR, duration, onset, tempo, chroma: ch, bassTracks, peaks: C.computePeaks(x, SR, 200) };
}
function getBassTrack(prep, cutoff) {
  const key = Math.round(cutoff);
  if (!prep.bassTracks[key]) prep.bassTracks[key] = trackBass(prep.x, prep.sr, key);
  return prep.bassTracks[key];
}

LD.analysis = { SR, TEMPO_CFG, onsetEnvelope, estimateTempo, gridStrength, bestPhase, smoothGauss, interpAt, chromaPass, trackBass, bassNotes, prepareAudio, getBassTrack };
})(typeof LD !== 'undefined' ? LD : (globalThis.LD = globalThis.LD || {}));
