/* LOWDOWN app (part 3): piano roll canvas */
const MONO = "'IBM Plex Mono', ui-monospace, Menlo, Consolas, monospace";
const DISP = "'Big Shoulders Display', 'Arial Narrow', Impact, sans-serif";
const R = { box: null, content: null, cv: null, g: null, dpr: 1, vw: 0, vh: 0, keyW: 50, rulerH: 22, chordY: 25, chordH: 26, waveY: 54, waveH: 36, header: 94, rowH: 18, ppb: 20,
  low: 57, high: 72, rows: 16, playBeat: null, drag: null, secDrag: null, pal: null, raf: 0, keyHot: null, base: 20 };
const cssv = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function palette() {
  const p = {};
  const map = { bg: '--bg', bg2: '--bg2', panel: '--panel', panel2: '--panel2', line: '--line', ink: '--ink', dim: '--dim', mute: '--mute', acc: '--acc', acc2: '--acc2', warn: '--warn',
    rollBg: '--roll-bg', rollAlt: '--roll-alt', rollBlack: '--roll-black', grid: '--grid', gridStrong: '--grid-strong', wave: '--wave', note: '--note', noteHi: '--note-hi', noteInk: '--note-ink', ghost: '--ghost', playhead: '--playhead', veil: '--veil' };
  for (const k in map) p[k] = cssv(map[k]);
  return p;
}
function rrect(g, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

const bxOf = (b) => R.keyW + b * R.ppb - R.box.scrollLeft;
const pyOf = (p) => R.header + (R.high - p) * R.rowH - R.box.scrollTop;
const beatAtX = (x) => (x - R.keyW + R.box.scrollLeft) / R.ppb;
const pitchAtY = (y) => clamp(R.high - Math.floor((y - R.header + R.box.scrollTop) / R.rowH), R.low, R.high);
const totalBeats = () => (st.derived ? st.derived.totalBeats : 16);

function layoutRoll() {
  const box = R.box = $('#rollbox'); R.content = $('#content'); R.cv = $('#roll'); if (!R.g) R.g = R.cv.getContext('2d');
  const narrow = window.innerWidth < 640;
  R.rowH = narrow ? 16 : 18; R.keyW = narrow ? 42 : 50;
  const w = effWin(); R.low = w.low; R.high = w.high; R.rows = w.high - w.low + 1;
  const total = totalBeats(), vw0 = Math.max(240, box.clientWidth);
  R.base = Math.max(14, (vw0 - R.keyW - 24) / total);
  R.ppb = clamp(R.base * st.zoom, 3, 260);
  const cw = Math.max(vw0, Math.round(R.keyW + total * R.ppb + 28)), ch = R.header + R.rows * R.rowH + 6;
  R.content.style.width = cw + 'px'; R.content.style.height = ch + 'px';
  box.style.height = Math.min(ch + 2, 640) + 'px';
  let vh = box.clientHeight;
  if (vh < ch && box.offsetHeight < 640) { box.style.height = Math.min(640, box.offsetHeight + (ch - vh)) + 'px'; vh = box.clientHeight; }
  const vw = box.clientWidth; R.dpr = Math.min(3, window.devicePixelRatio || 1); R.vw = vw; R.vh = vh;
  R.cv.width = Math.round(vw * R.dpr); R.cv.height = Math.round(vh * R.dpr); R.cv.style.width = vw + 'px'; R.cv.style.height = vh + 'px';
  $('#zoomVal').textContent = Math.round(st.zoom * 100) + '%';
}
function drawRoll() { if (R.raf || !R.g) return; R.raf = requestAnimationFrame(() => { R.raf = 0; paint(); }); }

function paint() {
  const g = R.g; if (!g || !R.vw) return;
  const pal = R.pal || (R.pal = palette()), vw = R.vw, vh = R.vh, dpr = R.dpr, d = st.derived, total = totalBeats(), ppb = R.ppb, keyW = R.keyW, rowH = R.rowH;
  const sx = R.box.scrollLeft, sy = R.box.scrollTop, sec = curSection(), bx = bxOf, py = pyOf;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, vw, vh);
  g.fillStyle = pal.rollBg; g.fillRect(0, 0, vw, vh);
  const b0 = Math.max(0, Math.floor(sx / ppb)), b1 = Math.min(total, Math.ceil((sx + vw - keyW) / ppb));

  // ---------- roll rows
  g.save(); g.beginPath(); g.rect(keyW, R.header, vw - keyW, vh - R.header); g.clip();
  for (let p = R.high; p >= R.low; p--) {
    const y = py(p); if (y > vh || y + rowH < R.header) continue;
    if (C.isBlack(p)) { g.fillStyle = pal.rollBlack; g.fillRect(keyW, y, vw - keyW, rowH); }
    else if (mod(p, 12) === 0) { g.fillStyle = pal.rollAlt; g.fillRect(keyW, y, vw - keyW, rowH); }
  }
  g.strokeStyle = pal.grid; g.lineWidth = 1; g.globalAlpha = 0.7; g.beginPath();
  for (let p = R.high + 1; p >= R.low; p--) { const y = Math.round(py(p)) + 0.5; g.moveTo(keyW, y); g.lineTo(vw, y); }
  g.stroke(); g.globalAlpha = 1;
  const sub = ppb >= 76 ? 4 : ppb >= 34 ? 2 : 1;
  for (let i = b0 * sub; i <= b1 * sub; i++) {
    const x = Math.round(bx(i / sub)) + 0.5; if (x < keyW) continue;
    const bar = i % (4 * sub) === 0, beat = i % sub === 0;
    g.strokeStyle = bar ? pal.gridStrong : pal.grid; g.globalAlpha = bar ? 1 : beat ? 0.85 : 0.4;
    g.beginPath(); g.moveTo(x, R.header); g.lineTo(x, vh); g.stroke();
  }
  g.globalAlpha = 1;
  // end of the loop and the outside of a chosen section
  const xe = bx(total);
  if (xe < vw) { g.fillStyle = pal.veil; g.fillRect(Math.max(keyW, xe), R.header, vw, vh); }
  if (st.section) {
    g.fillStyle = pal.veil; g.globalAlpha = 0.85;
    const xs = bx(sec.s), xf = bx(sec.e);
    if (xs > keyW) g.fillRect(keyW, R.header, Math.min(xs, vw) - keyW, vh);
    if (xf < vw) g.fillRect(Math.max(xf, keyW), R.header, vw, vh);
    g.globalAlpha = 1;
  }
  // ghost: the bass the detector heard, folded into the window
  if (d && d.bass && d.bass.length) {
    g.lineWidth = 1.25; g.strokeStyle = pal.ghost; g.globalAlpha = 0.75; g.setLineDash([3, 2]);
    const ref = (R.low + R.high) / 2;
    for (const b of d.bass) {
      const x0 = bx(b.s), x1 = bx(b.e); if (x1 < keyW || x0 > vw) continue;
      let r0 = ref; for (const n of st.notes) if (n.start < b.e && n.start + n.len > b.s && mod(n.pitch, 12) === mod(b.midi, 12)) { r0 = n.pitch; break; }
      const p = PT.placeRoot(mod(b.midi, 12), r0, R.low, R.high), y = py(p) + 3.5;
      rrect(g, x0 + 0.5, y, Math.max(2, x1 - x0 - 1), rowH - 7, 2); g.stroke();
    }
    g.setLineDash([]); g.globalAlpha = 1;
  }
  // notes
  const notes = st.notes;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i], x0 = bx(n.start), x1 = bx(n.start + n.len); if (x1 < keyW - 2 || x0 > vw) continue;
    const y = py(n.pitch); if (y + rowH < R.header || y > vh) continue;
    const w = Math.max(3, x1 - x0 - 1), h = rowH - 3, yy = y + 1.5, selected = st.sel.has(n);
    if (n.slide && i > 0) {
      const pv = notes[i - 1], pe = bx(pv.start + pv.len);
      if (pe >= x0 - 6 && pv.pitch !== n.pitch) { g.strokeStyle = pal.note; g.lineWidth = 2; g.globalAlpha = 0.8; g.beginPath(); g.moveTo(pe - 1, py(pv.pitch) + rowH / 2); g.lineTo(x0 + 2, y + rowH / 2); g.stroke(); g.globalAlpha = 1; }
    }
    const grad = g.createLinearGradient(0, yy, 0, yy + h); grad.addColorStop(0, pal.noteHi); grad.addColorStop(1, pal.note);
    rrect(g, x0 + 0.5, yy, w, h, 3); g.fillStyle = grad; g.fill();
    if (n.check) { g.strokeStyle = pal.warn; g.lineWidth = 2; g.setLineDash([4, 3]); rrect(g, x0 + 0.5, yy, w, h, 3); g.stroke(); g.setLineDash([]); }
    if (selected) { g.strokeStyle = pal.ink; g.lineWidth = 2; rrect(g, x0 - 0.5, yy - 1, w + 2, h + 2, 4); g.stroke(); }
    if (w > 26) {
      g.save(); g.beginPath(); g.rect(x0 + 1, yy, w - 2, h); g.clip();
      g.font = '600 10.5px ' + MONO; g.textBaseline = 'middle'; g.fillStyle = pal.noteInk;
      g.fillText(noteLabel(n.pitch) + (n.slide ? ' ~' : '') + (n.check ? ' ?' : ''), x0 + 6, yy + h / 2 + 0.5); g.restore();
    }
  }
  g.restore();

  // ---------- header
  g.fillStyle = pal.panel; g.fillRect(0, 0, vw, R.header);
  g.fillStyle = pal.line; g.fillRect(0, R.header - 1, vw, 1);
  g.save(); g.beginPath(); g.rect(keyW, 0, vw - keyW, R.header); g.clip();
  // ruler
  const nBars = Math.ceil(total / 4), cell = 4 * ppb, every = cell >= 30 ? 1 : cell >= 15 ? 2 : 4;
  let hs = sec; if (R.secDrag && R.secDrag.moved) { const a = Math.min(R.secDrag.a, R.secDrag.b), z = Math.max(R.secDrag.a, R.secDrag.b); hs = { s: a * 4, e: (z + 1) * 4 }; }
  if (st.section || (R.secDrag && R.secDrag.moved)) { g.fillStyle = pal.acc; g.globalAlpha = 0.28; g.fillRect(bx(hs.s), 0, (hs.e - hs.s) * ppb, R.rulerH); g.globalAlpha = 1; }
  g.font = '500 11px ' + MONO; g.textBaseline = 'middle';
  for (let k = Math.floor(b0 / 4); k <= Math.ceil(b1 / 4) && k < nBars; k++) {
    const x = bx(k * 4); g.fillStyle = pal.gridStrong; g.fillRect(Math.round(x), 4, 1, R.rulerH - 4);
    if (k % every === 0) { g.fillStyle = pal.ink; g.fillText(String(k + 1), x + 5, R.rulerH / 2 + 1); }
  }
  if (ppb >= 9) { g.fillStyle = pal.grid; for (let i = b0; i <= b1; i++) if (i % 4) g.fillRect(Math.round(bx(i)), R.rulerH - 6, 1, 6); }
  // chord lane
  g.fillStyle = pal.rollBg; g.fillRect(keyW, R.chordY, vw, R.chordH);
  const chs = st.chordsUsed;
  g.font = '700 13px ' + MONO;
  for (let i = 0; i < chs.length; i++) {
    const c = chs[i]; if (c.root < 0) continue;
    const x0 = bx(c.s) + 1, x1 = bx(c.e) - 1; if (x1 < keyW || x0 > vw) continue;
    rrect(g, x0, R.chordY + 2, Math.max(2, x1 - x0), R.chordH - 4, 4); g.fillStyle = pal.panel2; g.fill();
    g.strokeStyle = c.edited ? pal.acc2 : c.conf < 0.5 ? pal.warn : pal.line; g.lineWidth = c.edited ? 1.6 : 1; if (c.conf < 0.5 && !c.edited) g.setLineDash([3, 2]); g.stroke(); g.setLineDash([]);
    g.save(); g.beginPath(); g.rect(x0 + 1, R.chordY, Math.max(0, x1 - x0 - 2), R.chordH); g.clip();
    g.fillStyle = pal.ink; g.textBaseline = 'middle'; g.fillText(c.label + (c.conf < 0.5 && !c.edited ? ' ?' : ''), x0 + 7, R.chordY + R.chordH / 2 + 1); g.restore();
  }
  // waveform / source notes
  g.fillStyle = pal.bg2; g.fillRect(keyW, R.waveY, vw, R.waveH);
  if (st.src && d) {
    const mid = R.waveY + R.waveH / 2, amp = R.waveH / 2 - 2, bs = 60 / d.bpm;
    if (st.src.kind === 'audio') {
      const pk = st.src.prep.peaks, n = pk.data.length / 2, dur = st.src.prep.duration; g.fillStyle = pal.wave;
      for (let x = Math.max(0, Math.floor(keyW)); x < vw; x++) {
        const beat = (x - keyW + sx) / ppb; if (beat > total + 0.01) break;
        const ta = d.t0 + beat * bs, tb = d.t0 + (beat + 1 / ppb) * bs; if (tb < 0) continue; if (ta > dur) break;
        let i0 = Math.max(0, Math.floor(ta * pk.perSec)), i1 = Math.min(n - 1, Math.max(i0, Math.floor(tb * pk.perSec)));
        let mn = 1e9, mx = -1e9; for (let i = i0; i <= i1; i++) { const lo = pk.data[2 * i], hi = pk.data[2 * i + 1]; if (lo < mn) mn = lo; if (hi > mx) mx = hi; }
        if (mx < mn) continue; mx = Math.min(1, mx); mn = Math.max(-1, mn);
        g.fillRect(x, mid - mx * amp, 1, Math.max(1, (mx - mn) * amp));
      }
    } else if (d.notes && d.notes.length) {
      let lo = 127, hi = 0; for (const n of d.notes) { if (n.pitch < lo) lo = n.pitch; if (n.pitch > hi) hi = n.pitch; }
      g.fillStyle = pal.wave; const span = Math.max(12, hi - lo + 1);
      for (const n of d.notes) { const x0 = bx(n.s), x1 = bx(n.e); if (x1 < keyW || x0 > vw) continue; g.fillRect(x0, R.waveY + R.waveH - 4 - (n.pitch - lo) / span * (R.waveH - 8), Math.max(1.5, x1 - x0 - 0.5), 2); }
    }
  }
  g.restore();
  // section veil in the lanes
  if (st.section) { g.fillStyle = pal.veil; g.globalAlpha = 0.6; const xs = bx(sec.s), xf = bx(sec.e); if (xs > keyW) g.fillRect(keyW, R.rulerH, Math.min(xs, vw) - keyW, R.header - R.rulerH - 1); if (xf < vw) g.fillRect(Math.max(xf, keyW), R.rulerH, vw, R.header - R.rulerH - 1); g.globalAlpha = 1; }

  // ---------- keys
  g.save(); g.beginPath(); g.rect(0, R.header, keyW, vh - R.header); g.clip();
  g.fillStyle = pal.panel2; g.fillRect(0, R.header, keyW, vh - R.header);
  g.font = '500 9.5px ' + MONO; g.textBaseline = 'middle';
  const flats = d ? d.flats : false;
  for (let p = R.high; p >= R.low; p--) {
    const y = py(p); if (y > vh || y + rowH < R.header) continue;
    const hot = R.keyHot && R.keyHot.pitch === p;
    if (C.isBlack(p)) { g.fillStyle = hot ? pal.acc : pal.rollBlack; g.fillRect(0, y + 0.5, keyW * 0.64, rowH - 1); g.fillStyle = hot ? pal.noteInk : pal.dim; g.textAlign = 'left'; g.fillText(noteLabel(p), 5, y + rowH / 2 + 0.5); }
    else {
      if (hot) { g.fillStyle = pal.acc; g.fillRect(0, y, keyW, rowH); }
      g.fillStyle = hot ? pal.noteInk : (mod(p, 12) === 0 ? pal.ink : pal.dim); g.textAlign = 'right'; g.font = (mod(p, 12) === 0 ? '700 ' : '500 ') + '9.5px ' + MONO; g.fillText(noteLabel(p), keyW - 4, y + rowH / 2 + 0.5); g.font = '500 9.5px ' + MONO;
    }
    g.fillStyle = pal.line; g.fillRect(0, Math.round(y + rowH) - 0.5, keyW, 1);
  }
  g.textAlign = 'left'; g.restore();
  g.fillStyle = pal.panel; g.fillRect(0, 0, keyW, R.header);
  g.fillStyle = pal.line; g.fillRect(keyW - 1, 0, 1, vh); g.fillRect(0, R.header - 1, keyW, 1);
  g.font = '500 8.5px ' + MONO; g.fillStyle = pal.mute; g.textBaseline = 'middle';
  g.fillText('BAR', 6, R.rulerH / 2 + 1); g.fillText('CHORD', 6, R.chordY + R.chordH / 2 + 1); g.fillText('SOURCE', 6, R.waveY + R.waveH / 2 + 1);

  // ---------- playhead
  if (R.playBeat != null) {
    const x = bx(R.playBeat);
    if (x >= keyW - 1 && x <= vw) {
      const tr = g.createLinearGradient(x - 46, 0, x, 0); tr.addColorStop(0, 'rgba(0,0,0,0)'); tr.addColorStop(1, pal.acc);
      g.globalAlpha = 0.16; g.fillStyle = tr; g.fillRect(Math.max(keyW, x - 46), R.header, Math.min(46, x - keyW), vh - R.header); g.globalAlpha = 1;
      g.fillStyle = pal.playhead; g.fillRect(Math.round(x) - 0.5, 0, 1.6, vh);
      g.beginPath(); g.moveTo(x - 5, 0); g.lineTo(x + 6, 0); g.lineTo(x + 0.5, 8); g.closePath(); g.fill();
    }
  }
  if (!st.src) { g.fillStyle = pal.mute; g.font = '500 11px ' + MONO; g.textAlign = 'left'; }
}

// ---------------------------------------------------------------- zoom and scrolling
function setZoom(z, ax) {
  z = clamp(z, 0.25, 8); if (Math.abs(z - st.zoom) < 1e-6) return;
  const box = R.box; if (ax == null) ax = R.keyW + (R.vw - R.keyW) / 2;
  const anchor = beatAtX(ax); st.zoom = z; layoutRoll(); box.scrollLeft = Math.max(0, anchor * R.ppb - (ax - R.keyW)); paint();
}
function ensureVisible(beat) {
  const box = R.box, x = R.keyW + beat * R.ppb, l = box.scrollLeft, r = l + R.vw;
  if (x < l + R.keyW + 4 || x > r - 30) box.scrollLeft = Math.max(0, x - R.keyW - (R.vw - R.keyW) * 0.15);
}

// ---------------------------------------------------------------- editing helpers
function snapBeat(b, free) {
  if (free || st.quant <= 0) return Math.round(b * 64) / 64;
  return Math.round(b / st.quant) * st.quant;
}
function sortNotes() { st.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch); }
const MIN_LEN = 1 / 16;
const minLenNow = (free) => (!free && st.quant > 0 ? Math.min(st.quant, 1) : MIN_LEN);
function markEdited() { st.dirty = true; }
function noteRect(n) { const x0 = bxOf(n.start), x1 = bxOf(n.start + n.len), y = pyOf(n.pitch); return { x0, x1: Math.max(x1, x0 + 4), y }; }
function noteAt(x, y) {
  if (x < R.keyW || y < R.header) return null;
  for (let i = st.notes.length - 1; i >= 0; i--) {
    const n = st.notes[i], r = noteRect(n);
    if (x >= r.x0 - 1 && x <= r.x1 + 1 && y >= r.y && y < r.y + R.rowH) return n;
  }
  return null;
}
function region(x, y) {
  if (y < R.rulerH + 1) return 'ruler';
  if (y < R.chordY + R.chordH + 2) return y >= R.chordY ? 'chords' : 'gap';
  if (y < R.header) return 'wave';
  return x < R.keyW ? 'keys' : 'roll';
}
const evPos = (e) => { const r = R.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

let auditionThrottle = 0;
function hotKey(pitch) { R.keyHot = { pitch }; drawRoll(); clearTimeout(hotKey.t); hotKey.t = setTimeout(() => { R.keyHot = null; drawRoll(); }, 380); }

function onRollDown(e) {
  if (e.button > 0) return;
  const p = evPos(e), reg = region(p.x, p.y); R.cv.focus({ preventScroll: true });
  if (reg === 'keys') { const pitch = pitchAtY(p.y); audition(pitch, 105); hotKey(pitch); return; }
  if (!st.src) return;
  if (reg === 'ruler') {
    const bar = clamp(Math.floor(beatAtX(p.x) / 4), 0, Math.ceil(totalBeats() / 4) - 1);
    R.secDrag = { a: bar, b: bar, moved: false, x0: p.x, shift: e.shiftKey }; R.cv.setPointerCapture(e.pointerId); return;
  }
  if (reg === 'chords') { const beat = beatAtX(p.x), i = st.chordsUsed.findIndex((c) => beat >= c.s && beat < c.e); if (i >= 0 && st.chordsUsed[i].root >= 0) openChordPop(i, e.clientX, e.clientY); return; }
  if (reg !== 'roll') return;
  const n = noteAt(p.x, p.y), additive = e.shiftKey || e.ctrlKey || e.metaKey;
  if (!n) { if (!additive && st.sel.size) { st.sel.clear(); drawRoll(); } return; }
  if (additive) { if (st.sel.has(n)) st.sel.delete(n); else st.sel.add(n); }
  else if (!st.sel.has(n)) { st.sel.clear(); st.sel.add(n); }
  const r = noteRect(n), w = r.x1 - r.x0, edge = Math.min(8, Math.max(3.5, w * 0.28));
  const type = !st.sel.has(n) ? null : (p.x - r.x0 <= edge && w > 12 ? 'rl' : r.x1 - p.x <= edge && w > 12 ? 'rr' : 'move');
  R.drag = { type, n, x0: p.x, y0: p.y, started: false, additive, pitch0: n.pitch, lastRows: 0,
    items: Array.from(st.sel).map((m) => ({ n: m, start: m.start, len: m.len, pitch: m.pitch })) };
  if (type) R.cv.setPointerCapture(e.pointerId);
  drawRoll();
}
function onRollMove(e) {
  const p = evPos(e);
  if (R.secDrag) {
    const bar = clamp(Math.floor(beatAtX(p.x) / 4), 0, Math.ceil(totalBeats() / 4) - 1);
    if (Math.abs(p.x - R.secDrag.x0) > 4) R.secDrag.moved = true;
    if (bar !== R.secDrag.b) { R.secDrag.b = bar; } drawRoll(); return;
  }
  const dr = R.drag;
  if (!dr || !dr.type) { updateCursor(p); return; }
  if (!dr.started) { if (Math.abs(p.x - dr.x0) < 3 && Math.abs(p.y - dr.y0) < 3) return; dr.started = true; pushHistory(); markEdited(); }
  const free = e.altKey, dBeats = (p.x - dr.x0) / R.ppb, anchor = dr.items.find((it) => it.n === dr.n) || dr.items[0], total = totalBeats();
  if (dr.type === 'move') {
    let delta = snapBeat(anchor.start + dBeats, free) - anchor.start;
    for (const it of dr.items) delta = Math.max(delta, -it.start);
    for (const it of dr.items) delta = Math.min(delta, total - (it.start + it.len));
    const rows = Math.round(-(p.y - dr.y0) / R.rowH);
    let rr = rows; for (const it of dr.items) rr = clamp(rr, R.low - it.pitch, R.high - it.pitch);
    for (const it of dr.items) { it.n.start = it.start + delta; it.n.pitch = it.pitch + rr; it.n.check = false; }
    if (rr !== dr.lastRows) { dr.lastRows = rr; const now = performance.now(); if (now - auditionThrottle > 70) { auditionThrottle = now; audition(dr.n.pitch, dr.n.vel || 105); hotKey(dr.n.pitch); } }
  } else if (dr.type === 'rr') {
    let d = snapBeat(anchor.start + anchor.len + dBeats, free) - (anchor.start + anchor.len);
    const ml = minLenNow(free); for (const it of dr.items) d = Math.max(d, ml - it.len);
    for (const it of dr.items) d = Math.min(d, total - (it.start + it.len));
    for (const it of dr.items) { it.n.len = it.len + d; it.n.check = false; }
  } else if (dr.type === 'rl') {
    let d = snapBeat(anchor.start + dBeats, free) - anchor.start;
    const ml = minLenNow(free); for (const it of dr.items) { d = Math.min(d, it.len - ml); d = Math.max(d, -it.start); }
    for (const it of dr.items) { it.n.start = it.start + d; it.n.len = it.len - d; it.n.check = false; }
  }
  drawRoll(); refreshCountsSoon();
}
function onRollUp(e) {
  if (R.secDrag) {
    const sd = R.secDrag; R.secDrag = null; const nb = Math.ceil(totalBeats() / 4);
    if (sd.moved) {
      const a = Math.min(sd.a, sd.b), z = Math.max(sd.a, sd.b), s = a * 4, en = Math.min((z + 1) * 4, totalBeats());
      setSection(s <= 0 && en >= totalBeats() ? null : { s, e: en });
    } else if (sd.shift && st.section) {
      const a = Math.min(st.section.s / 4, sd.a), z = Math.max(st.section.e / 4 - 1, sd.a); setSection({ s: a * 4, e: Math.min((z + 1) * 4, totalBeats()) });
    } else {
      const s = sd.a * 4, en = Math.min(s + 4, totalBeats());
      if (st.section && st.section.s === s && st.section.e === en) setSection(null); else if (nb > 1) setSection({ s, e: en }); else setSection(null);
    }
    drawRoll(); return;
  }
  const dr = R.drag; R.drag = null; if (!dr) return;
  if (dr.started) { sortNotes(); onNotesChanged(); return; }
  // plain click: audition, settle the selection and clear the "check" flag
  if (!dr.additive && st.sel.size > 1) { st.sel.clear(); st.sel.add(dr.n); }
  if (dr.n.check && !dr.additive) { dr.n.check = false; onNotesChanged(); } else drawRoll();
  audition(dr.n.pitch, dr.n.vel || 105); hotKey(dr.n.pitch);
}
function onRollDbl(e) {
  const p = evPos(e); if (!st.src || region(p.x, p.y) !== 'roll' || noteAt(p.x, p.y)) return;
  pushHistory(); markEdited();
  const free = e.altKey, start = clamp(snapBeat(beatAtX(p.x) - (st.quant > 0 ? st.quant / 2 : 0.25), free), 0, totalBeats() - MIN_LEN), pitch = pitchAtY(p.y);
  let len = st.quant > 0 ? Math.min(Math.max(st.quant, 0.25), 2) : 0.5; len = Math.min(len, totalBeats() - start);
  const n = { id: st.nextId++, start, len, pitch, vel: 105, slide: false, conf: 1, check: false };
  for (const o of st.notes) if (o.start < start && o.start + o.len > start) o.len = Math.max(MIN_LEN, start - o.start);
  st.notes.push(n); sortNotes(); st.sel.clear(); st.sel.add(n); onNotesChanged(); audition(pitch, 105); hotKey(pitch);
}
function updateCursor(p) {
  let c = 'default'; const reg = region(p.x, p.y);
  if (reg === 'keys' || reg === 'chords') c = 'pointer'; else if (reg === 'ruler') c = 'col-resize';
  else if (reg === 'roll') { const n = noteAt(p.x, p.y); if (n) { const r = noteRect(n), w = r.x1 - r.x0, edge = Math.min(8, Math.max(3.5, w * 0.28)); c = (w > 12 && (p.x - r.x0 <= edge || r.x1 - p.x <= edge)) ? 'ew-resize' : 'grab'; } }
  R.cv.style.cursor = c;
}
let countsTimer = 0;
function refreshCountsSoon() { clearTimeout(countsTimer); countsTimer = setTimeout(() => { st.ver++; renderReadouts(); updateExportTiles(); scheduleAudioRefresh(); }, 120); }

function setSection(sec) {
  if (!st.src) return;
  const same = (!sec && !st.section) || (sec && st.section && sec.s === st.section.s && sec.e === st.section.e); if (same) return;
  pushHistory(); st.section = sec; regenerate(); syncControls(); restartPlaybackIfOn();
}
function deleteSelected() {
  if (!st.sel.size) return; pushHistory(); markEdited();
  st.notes = st.notes.filter((n) => !st.sel.has(n)); st.sel.clear(); onNotesChanged();
}
function nudgeSelected(dBeats, dPitch) {
  if (!st.sel.size) return; pushHistory(); markEdited();
  let dp = dPitch; for (const n of st.sel) dp = clamp(dp, R.low - n.pitch, R.high - n.pitch);
  let db = dBeats; for (const n of st.sel) { db = Math.max(db, -n.start); db = Math.min(db, totalBeats() - n.start - n.len); }
  for (const n of st.sel) { n.start += db; n.pitch += dp; n.check = false; }
  sortNotes(); onNotesChanged(); if (dp) { const n = Array.from(st.sel)[0]; audition(n.pitch, n.vel || 105); hotKey(n.pitch); }
}
function selectStep(dir) {
  if (!st.notes.length) return; sortNotes();
  let i = -1; if (st.sel.size) { const f = Array.from(st.sel)[0]; i = st.notes.indexOf(f); }
  const n = st.notes[clamp(i + dir, 0, st.notes.length - 1)]; st.sel.clear(); st.sel.add(n); ensureVisible(n.start); drawRoll();
  audition(n.pitch, n.vel || 105); hotKey(n.pitch);
}

function bindRoll() {
  R.box = $('#rollbox'); R.cv = $('#roll'); R.content = $('#content');
  R.cv.addEventListener('pointerdown', onRollDown);
  R.cv.addEventListener('pointermove', onRollMove);
  R.cv.addEventListener('pointerup', onRollUp);
  R.cv.addEventListener('pointercancel', () => { R.drag = null; R.secDrag = null; drawRoll(); });
  R.cv.addEventListener('dblclick', onRollDbl);
  R.cv.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(st.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), evPos(e).x); } }, { passive: false });
  // keep a touch drag on a note from scrolling the page
  R.cv.addEventListener('touchmove', (e) => { if (R.drag && R.drag.type || R.secDrag) e.preventDefault(); }, { passive: false });
  R.box.addEventListener('scroll', () => paint());
  R.cv.addEventListener('keydown', (e) => {
    if (e.key === '[') { e.preventDefault(); selectStep(-1); } else if (e.key === ']') { e.preventDefault(); selectStep(1); }
  });
  if (window.ResizeObserver) new ResizeObserver(() => { if (R.box.clientWidth !== R.vw) { layoutRoll(); paint(); } }).observe(R.box);
  window.addEventListener('resize', () => { layoutRoll(); paint(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => drawRoll());
  try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { R.pal = null; drawRoll(); }); } catch (e) { /* old browsers */ }
}
