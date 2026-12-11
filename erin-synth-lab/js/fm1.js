/* =====================================================================
 * fm1.js — the interactive M-VAVE FM-1 drawing (SVG)
 * ---------------------------------------------------------------------
 * Layout is traced from the product photo (viewBox 900 x 540):
 *   left:  MASTER · SELECT / PRESETS · ALGORITHM knobs, OCT− OCT+
 *   centre: the square TFT screen (we draw a live mini-mirror of SLOOP's screen)
 *   right: KNOB 1-4 and two rows of 6 buttons
 *          FX  SEL  ENV LFO EDIT GLO
 *          HOME SAVE ARP SEQ PLAY REC
 *   bottom: 27 keys — 11 "black" (top row, printed OP1…POLY) + 16 "white".
 *
 * Element ids used everywhere else in the app:
 *   keys     w0 … w15 (white, F3 … G5)   b0 … b10 (black, F#3 … F#5)
 *   buttons  FX SEL ENV LFO EDIT GLO HOME SAVE ARP SEQ PLAY REC OCTM OCTP
 *   knobs    MASTER SELECT PRESETS ALGORITHM K1 K2 K3 K4
 *
 * API (window.SynthLab.FM1):
 *   mount(el)                 draw into a container
 *   onInput(fn)               fn({type:'key'|'btn'|'knob', id, down, value, delta, source:'screen'})
 *   setKeyLabels(mode, map)   'drum' (1-16) | 'note' | 'chord' | {id:label}
 *   lightKey(id, color, ms)   flash / light a key   (color null = off)
 *   highlight(actions)        tap / hold / turn guides, see below
 *   setScreen(spec)           mirror of the FM-1 display
 *   setKnob(id, 0..1)         knob pointer position
 *   setButton(id, on)         button pressed/lit look
 * ===================================================================== */
(function (NS) {
  'use strict';

  const F = {};
  NS.FM1 = F;
  const SVGNS = 'http://www.w3.org/2000/svg';

  /* ---------- geometry ---------- */
  const WHITE_NOTES = [53, 55, 57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79];      // F3 … G5
  const BLACK_NOTES = [54, 56, 58, 61, 63, 66, 68, 70, 73, 75, 78];                          // F#3 … F#5
  const BLACK_AFTER = [0, 1, 2, 4, 5, 7, 8, 9, 11, 12, 14];   // black key i sits right of white key BLACK_AFTER[i]
  const BLACK_PRINT = ['OP1', 'OP2', 'OP3', 'OP4', 'OP5', 'OP6', 'PIT', 'GLO', 'MONO', 'POLY', ''];
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  F.WHITE_NOTES = WHITE_NOTES; F.BLACK_NOTES = BLACK_NOTES; F.NOTE_NAMES = NOTE_NAMES;

  const wx = (i) => 72 + 50.5 * i;
  const KNOBS = {
    MASTER: [78, 92, 'MASTER'], SELECT: [171, 92, 'SELECT'], PRESETS: [78, 186, 'PRESETS'], ALGORITHM: [171, 186, 'ALGORITHM'],
    K1: [502, 92, 'KNOB1'], K2: [605, 92, 'KNOB2'], K3: [708, 92, 'KNOB3'], K4: [810, 92, 'KNOB4']
  };
  const BTN_ROW1 = ['FX', 'SEL', 'ENV', 'LFO', 'EDIT', 'GLO'];
  const BTN_ROW2 = ['HOME', 'SAVE', 'ARP', 'SEQ', 'PLAY', 'REC'];
  const BTNS = {};
  BTN_ROW1.forEach((id, i) => (BTNS[id] = [490 + i * 63, 163, 52, 44, id]));
  BTN_ROW2.forEach((id, i) => (BTNS[id] = [490 + i * 63, 221, 52, 44, id === 'PLAY' ? 'PLAY/STOP' : id]));
  BTNS.OCTM = [60, 240, 66, 34, 'OCT-'];
  BTNS.OCTP = [138, 240, 66, 34, 'OCT+'];

  /** Bounding box {x,y,w,h,cx,cy,kind} for any element id — used to place highlights. */
  F.box = function (id) {
    if (KNOBS[id]) { const [x, y] = KNOBS[id]; return { x: x - 21, y: y - 21, w: 42, h: 42, cx: x, cy: y, kind: 'knob' }; }
    if (BTNS[id]) { const [x, y, w, h] = BTNS[id]; return { x, y, w, h, cx: x + w / 2, cy: y + h / 2, kind: 'btn' }; }
    if (id[0] === 'w') { const i = +id.slice(1), x = wx(i); return { x: x - 21, y: 414, w: 42, h: 92, cx: x, cy: 460, kind: 'white' }; }
    if (id[0] === 'b') { const i = +id.slice(1), x = wx(BLACK_AFTER[i] + 0.5); return { x: x - 19, y: 314, w: 38, h: 80, cx: x, cy: 354, kind: 'black' }; }
    if (id === 'SCREEN') return { x: 237, y: 42, w: 208, h: 210, cx: 341, cy: 147, kind: 'screen' };
    return null;
  };
  F.noteOfKey = (id) => (id[0] === 'w' ? WHITE_NOTES[+id.slice(1)] : BLACK_NOTES[+id.slice(1)]);
  F.keyOfNote = function (midi) { // exact key on the keyboard, or null
    let i = WHITE_NOTES.indexOf(midi); if (i >= 0) return 'w' + i;
    i = BLACK_NOTES.indexOf(midi); if (i >= 0) return 'b' + i;
    return null;
  };
  /** Nearest key with the same pitch class (for notes outside F3…G5, e.g. after OCT−). */
  F.keyForPitch = function (midi) {
    const pc = ((midi % 12) + 12) % 12;
    let best = null, bestD = 1e9;
    WHITE_NOTES.concat(BLACK_NOTES).forEach((n) => {
      if (n % 12 !== pc) return;
      const d = Math.abs(n - (midi < 53 || midi > 79 ? 64 : midi));
      if (d < bestD) { bestD = d; best = F.keyOfNote(n); }
    });
    return best;
  };
  F.noteName = (m) => NOTE_NAMES[m % 12];

  /* ---------- tiny SVG helper ---------- */
  function el(tag, attrs, parent, text) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  F.el = el;

  let svg, gKeys, gHL, gScreen, listeners = [];
  const keyEls = {}, keyLabelEls = {}, btnEls = {}, knobEls = {};
  const knobVal = {};

  F.mount = function (container) {
    svg = el('svg', { viewBox: '0 0 900 540', class: 'fm1', role: 'img', 'aria-label': 'M-VAVE FM-1 synthesiser' });
    const defs = el('defs', {}, svg);
    defs.innerHTML =
      '<linearGradient id="bodyG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1b4ea"/><stop offset="1" stop-color="#dc93d6"/></linearGradient>' +
      '<radialGradient id="knobG" cx="0.4" cy="0.35" r="0.7"><stop offset="0" stop-color="#4a3a55"/><stop offset="1" stop-color="#120c18"/></radialGradient>' +
      '<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
      '<marker id="arrowHead" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#b6ff3b" stroke="#1d2b00" stroke-width="1"/></marker>' +
      '<clipPath id="scrClip"><rect x="252" y="58" width="178" height="178" rx="6"/></clipPath>';

    // body
    el('rect', { x: 2, y: 2, width: 896, height: 536, rx: 36, fill: 'url(#bodyG)', stroke: '#c47cc0', 'stroke-width': 3 }, svg);

    // knobs
    Object.keys(KNOBS).forEach((id) => {
      const [x, y, label] = KNOBS[id];
      el('text', { x, y: y - 32, class: 'fm-print', 'text-anchor': 'middle' }, svg, label);
      const g = el('g', { class: 'fm-knob', 'data-id': id, tabindex: 0 }, svg);
      el('circle', { cx: x, cy: y, r: 30, fill: 'transparent' }, g); // bigger touch target
      el('circle', { cx: x, cy: y, r: 21, fill: 'url(#knobG)', stroke: '#0a0610', 'stroke-width': 2 }, g);
      for (let a = 0; a < 360; a += 30) {
        const r1 = 19, r2 = 21, rad = (a * Math.PI) / 180;
        el('line', { x1: x + r1 * Math.cos(rad), y1: y + r1 * Math.sin(rad), x2: x + r2 * Math.cos(rad), y2: y + r2 * Math.sin(rad), stroke: '#3a2c44', 'stroke-width': 2 }, g);
      }
      const ptr = el('line', { x1: x, y1: y, x2: x, y2: y - 15, stroke: '#fff', 'stroke-width': 3.5, 'stroke-linecap': 'round' }, g);
      knobEls[id] = { g, ptr, x, y };
      knobVal[id] = id === 'MASTER' ? 0.7 : 0.5;
      drawKnob(id);
    });

    // OCT panel
    el('rect', { x: 50, y: 231, width: 164, height: 52, rx: 12, fill: '#b67ad8' }, svg);
    // screen
    el('rect', { x: 237, y: 42, width: 208, height: 210, rx: 26, fill: '#141018' }, svg);
    el('rect', { x: 250, y: 56, width: 182, height: 182, rx: 8, fill: '#000' }, svg);
    gScreen = el('g', { 'clip-path': 'url(#scrClip)' }, svg);
    el('text', { x: 341, y: 287, class: 'fm-logo', 'text-anchor': 'middle' }, svg, 'M-VAVE');

    // button panel
    el('rect', { x: 478, y: 150, width: 392, height: 128, rx: 16, fill: '#b67ad8' }, svg);
    Object.keys(BTNS).forEach((id) => {
      const [x, y, w, h, label] = BTNS[id];
      const g = el('g', { class: 'fm-btn', 'data-id': id, tabindex: 0 }, svg);
      el('rect', { x: x - 3, y: y - 3, width: w + 6, height: h + 6, fill: 'transparent' }, g);
      const r = el('rect', { x, y, width: w, height: h, rx: 10, class: 'fm-btn-face' }, g);
      if (label === 'PLAY/STOP') {
        el('text', { x: x + w / 2, y: y + h / 2 - 3, class: 'fm-btn-txt small', 'text-anchor': 'middle' }, g, 'PLAY');
        el('text', { x: x + w / 2, y: y + h / 2 + 10, class: 'fm-btn-txt small', 'text-anchor': 'middle' }, g, 'STOP');
      } else {
        el('text', { x: x + w / 2, y: y + h / 2 + 5, class: 'fm-btn-txt', 'text-anchor': 'middle' }, g, label);
      }
      btnEls[id] = { g, r };
    });

    // keyboard
    el('rect', { x: 28, y: 300, width: 844, height: 222, rx: 22, fill: '#a466da' }, svg);
    gKeys = el('g', {}, svg);
    BLACK_NOTES.forEach((n, i) => {
      const b = F.box('b' + i);
      const g = el('g', { class: 'fm-key black', 'data-id': 'b' + i }, gKeys);
      const face = el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 19, class: 'fm-key-face' }, g);
      el('rect', { x: b.cx - 2.5, y: b.y + 14, width: 5, height: 22, rx: 2.5, class: 'fm-key-slot' }, g);
      el('text', { x: b.cx, y: b.y + 70, class: 'fm-key-print', 'text-anchor': 'middle' }, g, BLACK_PRINT[i]);
      const lab = el('text', { x: b.cx, y: b.y + 54, class: 'fm-key-lab', 'text-anchor': 'middle' }, g, '');
      keyEls['b' + i] = face; keyLabelEls['b' + i] = lab;
    });
    WHITE_NOTES.forEach((n, i) => {
      const b = F.box('w' + i);
      const g = el('g', { class: 'fm-key white', 'data-id': 'w' + i }, gKeys);
      const face = el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 20, class: 'fm-key-face' }, g);
      el('rect', { x: b.cx - 2.5, y: b.y + 16, width: 5, height: 26, rx: 2.5, class: 'fm-key-slot' }, g);
      const lab = el('text', { x: b.cx, y: b.y + 72, class: 'fm-key-lab', 'text-anchor': 'middle' }, g, '');
      keyEls['w' + i] = face; keyLabelEls['w' + i] = lab;
    });
    // row landmarks (SLOOP lights keys 1, 5, 9, 13 dimly while a layer is held)
    [0, 4, 8, 12].forEach((i) => { if (i) el('circle', { cx: wx(i - 0.5), cy: 404, r: 3, fill: '#4b2370' }, gKeys); });

    gHL = el('g', { class: 'fm-hl', 'pointer-events': 'none' }, svg);

    container.innerHTML = '';
    container.appendChild(svg);
    wireInput();
    F.setKeyLabels('drum');
  };

  F.onInput = (fn) => listeners.push(fn);
  function emit(ev) { ev.source = ev.source || 'screen'; listeners.forEach((fn) => fn(ev)); }
  F.emit = emit; // MIDI module re-uses the same event stream

  /* ---------- pointer / touch input (multi-touch safe) ---------- */
  function wireInput() {
    const active = {}; // pointerId -> {id, kind, startY, startX, startVal}
    svg.addEventListener('pointerdown', (e) => {
      const t = e.target.closest('[data-id]');
      if (!t) return;
      e.preventDefault();
      const id = t.getAttribute('data-id');
      const kind = t.classList.contains('fm-key') ? 'key' : t.classList.contains('fm-btn') ? 'btn' : 'knob';
      try { svg.setPointerCapture(e.pointerId); } catch (err) {}
      active[e.pointerId] = { id, kind, x: e.clientX, y: e.clientY, val: knobVal[id], moved: 0 };
      if (kind === 'key') { pressKey(id, true); emit({ type: 'key', id, down: true }); }
      if (kind === 'btn') { F.setButton(id, true); emit({ type: 'btn', id, down: true }); }
    });
    svg.addEventListener('pointermove', (e) => {
      const a = active[e.pointerId];
      if (!a || a.kind !== 'knob') return;
      const scale = 900 / svg.getBoundingClientRect().width;
      const d = ((e.clientX - a.x) - (e.clientY - a.y)) * scale / 220;
      const v = Math.max(0, Math.min(1, a.val + d));
      const delta = v - knobVal[a.id];
      if (Math.abs(delta) < 0.002) return;
      knobVal[a.id] = v; a.moved += Math.abs(delta);
      drawKnob(a.id);
      emit({ type: 'knob', id: a.id, value: v, delta });
    });
    const end = (e) => {
      const a = active[e.pointerId];
      if (!a) return;
      delete active[e.pointerId];
      if (a.kind === 'key') { pressKey(a.id, false); emit({ type: 'key', id: a.id, down: false }); }
      if (a.kind === 'btn') { F.setButton(a.id, false); emit({ type: 'btn', id: a.id, down: false }); }
      if (a.kind === 'knob' && a.moved < 0.01) emit({ type: 'knobtap', id: a.id });
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function pressKey(id, on) { keyEls[id].parentNode.classList.toggle('pressed', on); }
  F.pressKey = pressKey;

  /* ---------- knobs ---------- */
  function drawKnob(id) {
    const k = knobEls[id], a = (-135 + 270 * knobVal[id]) * Math.PI / 180;
    k.ptr.setAttribute('x2', k.x + 15 * Math.sin(a));
    k.ptr.setAttribute('y2', k.y - 15 * Math.cos(a));
  }
  F.setKnob = (id, v) => { knobVal[id] = v; drawKnob(id); };
  F.getKnob = (id) => knobVal[id];
  F.setButton = (id, on) => { if (btnEls[id]) btnEls[id].g.classList.toggle('on', !!on); };
  F.setLatched = (id, on) => { if (btnEls[id]) btnEls[id].g.classList.toggle('latched', !!on); };

  /* ---------- key labels ---------- */
  F.setKeyLabels = function (mode, custom) {
    Object.keys(keyLabelEls).forEach((id) => {
      let t = '';
      const n = F.noteOfKey(id);
      if (mode === 'drum') t = id[0] === 'w' ? String(+id.slice(1) + 1) : '';
      else if (mode === 'note') t = NOTE_NAMES[n % 12];
      else if (mode === 'fx') t = id[0] === 'w' ? String(+id.slice(1) + 1) : '•';
      if (custom && custom[id] != null) t = custom[id];
      keyLabelEls[id].textContent = t;
      keyLabelEls[id].classList.toggle('long', t.length > 3);
    });
  };

  /* ---------- lighting ---------- */
  const litTimers = {};
  F.lightKey = function (id, color, ms) {
    const face = keyEls[id];
    if (!face) return;
    clearTimeout(litTimers[id]);
    if (!color) { face.style.fill = ''; face.parentNode.classList.remove('lit'); return; }
    face.style.fill = color;
    face.parentNode.classList.add('lit');
    if (ms) litTimers[id] = setTimeout(() => F.lightKey(id, null), ms);
  };
  F.clearLights = () => Object.keys(keyEls).forEach((id) => F.lightKey(id, null));

  /* ---------- guide highlights ----------
   * actions: [{t:'tap'|'hold'|'turn'|'look', id, dir:'cw'|'ccw', n:1, label:'…'}]
   * Every guide has a SHAPE + ICON + WORD, never colour alone:
   *   TAP  = pulsing circle rings + 👆 "TAP"
   *   HOLD = steady thick square outline + ✋ "HOLD" badge
   *   TURN = curved arrow around the knob + 🔄 "TURN ↻/↺"
   */
  F.highlight = function (actions) {
    gHL.innerHTML = '';
    (actions || []).forEach((a) => {
      const b = F.box(a.id);
      if (!b) return;
      const g = el('g', { class: 'hl hl-' + a.t }, gHL);
      if (a.t === 'tap') {
        const r = Math.max(b.w, b.h) / 2 + 8;
        el('circle', { cx: b.cx, cy: b.cy, r, class: 'ring ring1' }, g);
        el('circle', { cx: b.cx, cy: b.cy, r, class: 'ring ring2' }, g);
        el('circle', { cx: b.cx, cy: b.cy, r: r - 2, class: 'ring-solid' }, g);
      } else if (a.t === 'hold') {
        el('rect', { x: b.x - 7, y: b.y - 7, width: b.w + 14, height: b.h + 14, rx: 12, class: 'hold-box' }, g);
      } else if (a.t === 'turn') {
        const r = 33, cw = a.dir !== 'ccw';
        const a0 = cw ? -160 : 160, a1 = cw ? 70 : -70;
        const p = (deg) => [b.cx + r * Math.sin(deg * Math.PI / 180), b.cy - r * Math.cos(deg * Math.PI / 180)];
        const [x0, y0] = p(a0), [x1, y1] = p(a1);
        el('path', { d: `M${x0},${y0} A${r},${r} 0 1 ${cw ? 1 : 0} ${x1},${y1}`, class: 'turn-arc-bg' }, g);
        el('path', { d: `M${x0},${y0} A${r},${r} 0 1 ${cw ? 1 : 0} ${x1},${y1}`, class: 'turn-arc', 'marker-end': 'url(#arrowHead)' }, g);
      } else if (a.t === 'look') {
        el('rect', { x: b.x - 5, y: b.y - 5, width: b.w + 10, height: b.h + 10, rx: 28, class: 'look-box' }, g);
      }
      // the word badge
      const word = a.label || ({ tap: '👆 TAP', hold: '✋ HOLD', turn: a.dir === 'ccw' ? '↺ TURN LEFT' : '↻ TURN RIGHT', look: '👀 LOOK' })[a.t];
      const below = b.kind === 'white';
      const bw = Math.max(58, word.length * 8.4 + (a.n ? 22 : 10)), bh = 24;
      let bx = b.cx - bw / 2, by = below ? b.y + b.h + 6 : b.y - bh - (b.kind === 'knob' ? 34 : 10);
      if (b.kind === 'knob' && by < 2) by = b.y + b.h + 16;
      bx = Math.max(4, Math.min(896 - bw, bx)); by = Math.max(2, Math.min(538 - bh, by));
      const bg = el('g', { class: 'badge badge-' + a.t }, g);
      el('rect', { x: bx, y: by, width: bw, height: bh, rx: 12 }, bg);
      let tx = bx + bw / 2;
      if (a.n) {
        el('circle', { cx: bx + 12, cy: by + 12, r: 9, class: 'badge-n' }, bg);
        el('text', { x: bx + 12, y: by + 16.5, 'text-anchor': 'middle', class: 'badge-n-txt' }, bg, a.n);
        tx += 8;
      }
      el('text', { x: tx, y: by + 17, 'text-anchor': 'middle' }, bg, word);
    });
  };

  /* ---------- the mini TFT screen ----------
   * spec: { track:1-4, title, badge:'REC'|'PLAY'|'READY'|'LOCK', big, sub,
   *         lines:[...], tiles:{labels:[16], lit:[i…]}, dials:[4 labels], note }
   */
  const TRACK_COL = { 1: '#3da5ff', 2: '#3ddc84', 3: '#ffd23f', 4: '#ff8a3d' };
  const DIAL_COL = ['#3da5ff', '#3ddc84', '#ffd23f', '#ff8a3d'];
  F.TRACK_COL = TRACK_COL;
  F.setScreen = function (s) {
    s = s || {};
    gScreen.innerHTML = '';
    const X = 252, Y = 58, W = 178;
    const col = s.color || TRACK_COL[s.track] || '#d9d9ff';
    el('rect', { x: X, y: Y, width: W, height: 22, fill: col }, gScreen);
    el('text', { x: X + 6, y: Y + 16, class: 'scr-title' }, gScreen, (s.track ? 'T' + s.track + ' ' : '') + (s.title || 'SLOOP'));
    if (s.badge) {
      const red = s.badge === 'REC' || s.badge === 'READY';
      el('rect', { x: X + W - 52, y: Y + 3, width: 48, height: 16, rx: 8, fill: red ? '#ff3355' : '#111' }, gScreen);
      el('text', { x: X + W - 28, y: Y + 15, class: 'scr-badge', 'text-anchor': 'middle' }, gScreen,
        (s.badge === 'REC' ? '● ' : s.badge === 'PLAY' ? '▶ ' : '') + s.badge);
    }
    let bodyBottom = s.dials ? Y + 140 : Y + 172;
    if (s.tiles) {
      const tw = 41, th = s.dials ? 26 : 34, gx = X + 5, gy = Y + 28;
      for (let i = 0; i < 16; i++) {
        const r = Math.floor(i / 4), c = i % 4, lit = (s.tiles.lit || []).indexOf(i) >= 0;
        el('rect', { x: gx + c * (tw + 2.5), y: gy + r * (th + 2.5), width: tw, height: th, rx: 4,
          fill: lit ? (s.tiles.color || col) : '#1e1e2a', stroke: lit ? '#fff' : '#33334a', 'stroke-width': lit ? 1.5 : 1 }, gScreen);
        const lab = (s.tiles.labels || [])[i] || String(i + 1);
        el('text', { x: gx + c * (tw + 2.5) + tw / 2, y: gy + r * (th + 2.5) + th / 2 + 3.5, 'text-anchor': 'middle',
          class: 'scr-tile' + (lit ? ' lit' : '') + (lab.length > 6 ? ' tiny' : '') }, gScreen, lab);
      }
    } else if (s.big) {
      el('text', { x: X + W / 2, y: Y + (s.dials ? 82 : 96), 'text-anchor': 'middle', class: 'scr-big' + (s.big.length > 7 ? ' mid' : '') }, gScreen, s.big);
      if (s.sub) el('text', { x: X + W / 2, y: Y + (s.dials ? 108 : 124), 'text-anchor': 'middle', class: 'scr-sub' }, gScreen, s.sub);
    } else if (s.lines) {
      s.lines.forEach((ln, i) => el('text', { x: X + 8, y: Y + 42 + i * 18, class: 'scr-line' }, gScreen, ln));
    }
    if (s.note) el('text', { x: X + W / 2, y: bodyBottom - 2, 'text-anchor': 'middle', class: 'scr-note' }, gScreen, s.note);
    if (s.dials) {
      s.dials.forEach((d, i) => {
        const cx = X + 23 + i * 44, cy = Y + 152;
        el('circle', { cx, cy, r: 10, fill: 'none', stroke: DIAL_COL[i], 'stroke-width': 3 }, gScreen);
        el('line', { x1: cx, y1: cy, x2: cx, y2: cy - 8, stroke: '#fff', 'stroke-width': 2 }, gScreen);
        el('text', { x: cx, y: cy + 21, 'text-anchor': 'middle', class: 'scr-dial' }, gScreen, d || '');
      });
    }
  };
})(window.SynthLab = window.SynthLab || {});
