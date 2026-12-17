/* LOWDOWN core: math, FFT, filters, resampling, helpers. Plain JS, no deps. */
(function (LD) {
'use strict';
const PI2 = Math.PI * 2;

function mulberry32(a) {
  a = a >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const mod = (n, m) => ((n % m) + m) % m;
const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const hzToMidi = (f) => 69 + 12 * Math.log2(f / 440);

// ---------- FFT (radix-2, in place, cached by size) ----------
const fftCache = new Map();
function getFFT(n) {
  let f = fftCache.get(n);
  if (f) return f;
  const levels = Math.round(Math.log2(n));
  if ((1 << levels) !== n) throw new Error('FFT size must be a power of two');
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(PI2 * i / n); sin[i] = Math.sin(PI2 * i / n); }
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) rev[i] = (rev[i >> 1] >> 1) | ((i & 1) << (levels - 1));
  f = function (re, im) {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half;
          const tre = re[l] * cos[k] + im[l] * sin[k];
          const tim = -re[l] * sin[k] + im[l] * cos[k];
          re[l] = re[j] - tre; im[l] = im[j] - tim;
          re[j] += tre; im[j] += tim;
        }
      }
    }
  };
  fftCache.set(n, f);
  return f;
}
function hann(n) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(PI2 * i / n);
  return w;
}
/** Magnitude STFT of a real signal; calls cb(frameIndex, mags[0..N/2]) for every frame. Two real frames per complex FFT. */
function stftMagnitudes(x, N, hop, nF, win, cb) {
  const fft = getFFT(N), re = new Float64Array(N), im = new Float64Array(N);
  const magA = new Float64Array(N / 2 + 1), magB = new Float64Array(N / 2 + 1);
  let ws = 0; for (let i = 0; i < N; i++) ws += win[i];
  const norm = 2 / ws, len = x.length;
  for (let f = 0; f < nF; f += 2) {
    const hasB = f + 1 < nF, oa = f * hop, ob = (f + 1) * hop;
    for (let i = 0; i < N; i++) {
      const w = win[i], ia = oa + i, ib = ob + i;
      re[i] = ia < len ? x[ia] * w : 0;
      im[i] = hasB && ib < len ? x[ib] * w : 0;
    }
    fft(re, im);
    for (let k = 0; k <= N / 2; k++) {
      const k2 = (N - k) & (N - 1);
      const zr = re[k], zi = im[k], yr = re[k2], yi = im[k2];
      magA[k] = 0.5 * norm * Math.hypot(zr + yr, zi - yi);
      magB[k] = 0.5 * norm * Math.hypot(zi + yi, zr - yr);
    }
    cb(f, magA);
    if (hasB) cb(f + 1, magB);
  }
}

// ---------- biquads ----------
function lowpassCoefs(fc, fs, Q) {
  const w0 = PI2 * fc / fs, cw = Math.cos(w0), alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  return { b0: (1 - cw) / 2 / a0, b1: (1 - cw) / a0, b2: (1 - cw) / 2 / a0, a1: -2 * cw / a0, a2: (1 - alpha) / a0 };
}
function highpassCoefs(fc, fs, Q) {
  const w0 = PI2 * fc / fs, cw = Math.cos(w0), alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  return { b0: (1 + cw) / 2 / a0, b1: -(1 + cw) / a0, b2: (1 + cw) / 2 / a0, a1: -2 * cw / a0, a2: (1 - alpha) / a0 };
}
function biquad(x, c, out) {
  const y = out || new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    const yi = c.b0 * xi + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1; x1 = xi; y2 = y1; y1 = yi; y[i] = yi;
  }
  return y;
}
/** 4th-order Butterworth low-pass */
function lowpass4(x, fc, fs) {
  const y = biquad(x, lowpassCoefs(fc, fs, 0.5412));
  return biquad(y, lowpassCoefs(fc, fs, 1.3066), y);
}
function highpass2(x, fc, fs) { return biquad(x, highpassCoefs(fc, fs, 0.7071)); }

// ---------- resampling (windowed sinc, table driven) ----------
function resample(x, srIn, srOut) {
  if (srIn === srOut) return x;
  const ratio = srOut / srIn, n = Math.floor(x.length * ratio);
  const out = new Float32Array(n);
  const fc = 0.5 * Math.min(1, ratio) * 0.97;         // cycles per input sample
  const zc = 10, half = Math.ceil(zc / (2 * fc)), taps = 2 * half + 1, PH = 256;
  const table = new Float32Array((PH + 1) * taps);
  for (let p = 0; p <= PH; p++) {
    const frac = p / PH;
    let sum = 0;
    for (let j = 0; j < taps; j++) {
      const t = (j - half) - frac;                     // input-sample distance from output position
      const a = 2 * fc * t;
      const s = Math.abs(a) < 1e-9 ? 1 : Math.sin(Math.PI * a) / (Math.PI * a);
      const wt = 0.42 + 0.5 * Math.cos(Math.PI * t / (half + 1)) + 0.08 * Math.cos(2 * Math.PI * t / (half + 1));
      const v = 2 * fc * s * (Math.abs(t) <= half ? wt : 0);
      table[p * taps + j] = v; sum += v;
    }
    for (let j = 0; j < taps; j++) table[p * taps + j] /= sum;
  }
  const len = x.length;
  for (let i = 0; i < n; i++) {
    const pos = i / ratio, base = Math.floor(pos), ph = Math.round((pos - base) * PH);
    const off = ph * taps;
    let acc = 0;
    const start = base - half;
    if (start >= 0 && start + taps <= len) {
      for (let j = 0; j < taps; j++) acc += x[start + j] * table[off + j];
    } else {
      for (let j = 0; j < taps; j++) { const idx = start + j; if (idx >= 0 && idx < len) acc += x[idx] * table[off + j]; }
    }
    out[i] = acc;
  }
  return out;
}
function toMono(chans) {
  if (chans.length === 1) return Float32Array.from(chans[0]);
  const n = chans[0].length, out = new Float32Array(n), k = 1 / chans.length;
  for (const c of chans) for (let i = 0; i < n; i++) out[i] += c[i] * k;
  return out;
}
/** min/max pairs, `perSec` pairs per second, for drawing waveforms */
function computePeaks(x, sr, perSec) {
  const spp = Math.max(1, Math.floor(sr / perSec)), n = Math.ceil(x.length / spp);
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    let mn = 1e9, mx = -1e9;
    const e = Math.min(x.length, (i + 1) * spp);
    for (let j = i * spp; j < e; j++) { const v = x[j]; if (v < mn) mn = v; if (v > mx) mx = v; }
    out[i * 2] = mn === 1e9 ? 0 : mn; out[i * 2 + 1] = mx === -1e9 ? 0 : mx;
  }
  return { data: out, perSec: sr / spp };
}

// ---------- music helpers ----------
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
/** Octave offset per naming convention: FL Studio shows MIDI 60 as C5, standard as C4, Ableton/Logic as C3 */
const NAMING = { fl: 1, std: 0, abl: -1 };
function noteName(m, naming, flats) {
  const names = flats ? FLAT : SHARP;
  return names[mod(m, 12)] + (Math.floor(m / 12) - 1 + (NAMING[naming || 'fl'] || 0));
}
function isBlack(m) { return [1, 3, 6, 8, 10].indexOf(mod(m, 12)) >= 0; }
// Keys whose usual spelling uses flats (major tonic pcs / minor tonic pcs)
function keyUsesFlats(tonic, mode) {
  const major = mode === 'minor' ? mod(tonic + 3, 12) : tonic;
  return [5, 10, 3, 8, 1].indexOf(major) >= 0;   // F Bb Eb Ab Db
}
function pcName(pc, flats) { return (flats ? FLAT : SHARP)[mod(pc, 12)]; }

LD.core = { PI2, mulberry32, clamp, lerp, mod, midiToHz, hzToMidi, getFFT, hann, stftMagnitudes, lowpassCoefs, highpassCoefs, biquad, lowpass4, highpass2,
  resample, toMono, computePeaks, SHARP, FLAT, NAMING, noteName, isBlack, keyUsesFlats, pcName };
})(typeof LD !== 'undefined' ? LD : (globalThis.LD = globalThis.LD || {}));
