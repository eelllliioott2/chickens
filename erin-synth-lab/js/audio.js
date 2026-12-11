/* =====================================================================
 * audio.js — Web Audio preview engine (no samples, everything synthesised)
 * ---------------------------------------------------------------------
 * Gives Erin a *pleasant approximation* of what the FM-1 / SLOOP sounds
 * like: a 16-sound drum kit (same order as SLOOP's white keys), a warm
 * 2-operator FM bass, lush detuned 7th-chord pads, a plucky arp lead,
 * a step sequencer for "Hear the Goal" loops, SLOOP-style punch-in FX
 * and the three master knobs (DJ FILTER, DUST, DUCK).
 *
 * Everything hangs off window.SynthLab.Audio. Classic <script> (not an
 * ES module) so the app also works when opened straight from file://.
 * ===================================================================== */
(function (NS) {
  'use strict';

  const A = {};
  NS.Audio = A;

  /* SLOOP drum track: 16 sounds on the 16 white keys, F3 … G5.
   * (Source: SLOOP.md, "The drum track".)  Index = white key 0-15.  */
  A.DRUM_NAMES = ['KICK', 'KICK 2', 'SNARE', 'CLAP', 'HAT', 'OPEN HAT', 'PEDAL', 'RIM',
                  'SNARE 2', 'LOW TOM', 'HI TOM', 'CRASH', 'RIDE', 'SHAKER', 'CONGA', 'COWBELL'];

  let ctx = null;
  const N = {};          // audio nodes of the master chain
  let noiseBuf = null;
  let openHat = null;    // for hat choke
  const knobs = { filter: 0, dust: 0, duck: 0 }; // filter: -1 (LP) .. 0 (off) .. +1 (HP)
  let volume = 0.8;

  A.isReady = () => !!ctx;

  /** Must be called from a user gesture (tap) — browsers keep audio locked until then. */
  A.unlock = function () {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      buildChain();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return true;
  };
  A.now = () => (ctx ? ctx.currentTime : 0);
  A.setVolume = (v) => { volume = v; if (N.master) N.master.gain.value = v; };

  /* ---------- master chain ----------------------------------------------
   * synthBus (ducked by the kick) ─┐
   * drumBus ───────────────────────┼─► mix ─► fxFilter ─► djFilter ─► crusher
   *   reverb / echo sends ─────────┘        ─► panner ─► gate ─► master ─► comp ─► out
   * --------------------------------------------------------------------- */
  function buildChain() {
    const c = ctx;
    N.mix = c.createGain();
    N.synthBus = c.createGain(); N.synthBus.connect(N.mix);
    N.drumBus = c.createGain(); N.drumBus.gain.value = 0.9; N.drumBus.connect(N.mix);

    N.fxFilter = c.createBiquadFilter(); N.fxFilter.type = 'lowpass'; N.fxFilter.frequency.value = 20000;
    N.djFilter = c.createBiquadFilter(); N.djFilter.type = 'lowpass'; N.djFilter.frequency.value = 20000;
    N.crusher = c.createWaveShaper(); N.crusher.oversample = 'none';
    N.panner = c.createStereoPanner ? c.createStereoPanner() : c.createGain();
    N.gate = c.createGain();
    N.master = c.createGain(); N.master.gain.value = volume;
    N.comp = c.createDynamicsCompressor();
    N.comp.threshold.value = -14; N.comp.ratio.value = 4; N.comp.attack.value = 0.004; N.comp.release.value = 0.2;

    N.mix.connect(N.fxFilter); N.fxFilter.connect(N.djFilter); N.djFilter.connect(N.crusher);
    N.crusher.connect(N.panner); N.panner.connect(N.gate); N.gate.connect(N.master);
    N.master.connect(N.comp); N.comp.connect(c.destination);

    // Reverb (generated impulse response — no files needed)
    N.reverb = c.createConvolver(); N.reverb.buffer = makeImpulse(2.4, 2.8);
    N.revSend = c.createGain(); N.revSend.gain.value = 0.35;
    N.revSend.connect(N.reverb); N.reverb.connect(N.mix);

    // Echo (punch-in FX 15 and the arp's sparkle)
    N.echo = c.createDelay(2); N.echo.delayTime.value = 0.35;
    N.echoFb = c.createGain(); N.echoFb.gain.value = 0.35;
    N.echoSend = c.createGain(); N.echoSend.gain.value = 0.0;
    N.echoSend.connect(N.echo); N.echo.connect(N.echoFb); N.echoFb.connect(N.echo); N.echo.connect(N.mix);
    N.arpEcho = c.createGain(); N.arpEcho.gain.value = 0.3; N.arpEcho.connect(N.echo);
    N.mix.connect(N.echoSend);

    // DUST crackle
    noiseBuf = makeNoise(2);
    N.crackle = c.createBufferSource(); N.crackle.buffer = makeCrackle(3); N.crackle.loop = true;
    N.crackleGain = c.createGain(); N.crackleGain.gain.value = 0;
    N.crackle.connect(N.crackleGain); N.crackleGain.connect(N.master); N.crackle.start();

    setCrush(0);
  }

  function makeNoise(sec) {
    const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function makeCrackle(sec) {
    const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      d[i] = (Math.random() * 2 - 1) * 0.02;                     // hiss
      if (Math.random() < 0.0006) d[i] += (Math.random() - 0.5) * 1.4; // pops
    }
    return b;
  }
  function makeImpulse(sec, decay) {
    const len = ctx.sampleRate * sec;
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return b;
  }
  /** bits: 0 = clean, otherwise quantise to that many bits. */
  function setCrush(bits) {
    const n = 2048, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      if (!bits) curve[i] = Math.tanh(x * 1.1);
      else { const q = Math.pow(2, bits); curve[i] = Math.round(x * q) / q; }
    }
    N.crusher.curve = curve;
  }

  /* ---------- small helpers ---------- */
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function env(param, t, peak, a, d, sustain, rel, end) {
    param.cancelScheduledValues(t);
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(peak, t + a);
    if (sustain === undefined) { param.exponentialRampToValueAtTime(0.0001, t + a + d); return t + a + d; }
    param.setTargetAtTime(peak * sustain, t + a, d / 3);
    param.setTargetAtTime(0.0001, end, rel / 4);
    return end + rel;
  }
  function noise(t, dur, out, filterType, freq, q, gainPeak, decay, attack) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    s.playbackRate.value = 1; const f = ctx.createBiquadFilter();
    f.type = filterType; f.frequency.value = freq; f.Q.value = q || 0.7;
    const g = ctx.createGain();
    s.connect(f); f.connect(g); g.connect(out);
    env(g.gain, t, gainPeak, attack || 0.001, decay);
    s.start(t, Math.random()); s.stop(t + dur);
    return g;
  }
  function tone(t, type, f0, f1, sweep, peak, decay, out) {
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0 * fx.pitchMul, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1 * fx.pitchMul, t + sweep);
    const g = ctx.createGain(); o.connect(g); g.connect(out);
    env(g.gain, t, peak, 0.001, decay);
    o.start(t); o.stop(t + decay + 0.05);
    return o;
  }

  /* ---------- DRUMS (index = SLOOP white key 0-15) ---------- */
  A.drum = function (idx, t, vel) {
    if (!ctx) return;
    t = t || ctx.currentTime; vel = vel == null ? 1 : vel;
    const out = ctx.createGain(); out.gain.value = vel; out.connect(N.drumBus);
    switch (idx) {
      case 0: // KICK — 808-ish with drive so small speakers hear it
        tone(t, 'sine', 160, 48, 0.11, 1.0, 0.5, out);
        tone(t, 'triangle', 320, 60, 0.03, 0.35, 0.05, out);
        duckNow(t); break;
      case 1: // KICK 2 — punchier, shorter
        tone(t, 'sine', 210, 55, 0.06, 1.0, 0.3, out);
        noise(t, 0.02, out, 'lowpass', 3000, 1, 0.4, 0.015);
        duckNow(t); break;
      case 2: // SNARE
        noise(t, 0.25, out, 'bandpass', 1900, 0.8, 0.8, 0.18);
        tone(t, 'triangle', 200, 160, 0.06, 0.5, 0.1, out); break;
      case 3: // CLAP — three quick bursts then a tail
        [0, 0.011, 0.022].forEach((o) => noise(t + o, 0.03, out, 'bandpass', 1200, 1.2, 0.7, 0.02));
        noise(t + 0.03, 0.3, out, 'bandpass', 1300, 1, 0.6, 0.18); break;
      case 4: // HAT (closed) — chokes the open hat
        chokeOpenHat(t); noise(t, 0.08, out, 'highpass', 7500, 0.8, 0.45, 0.045); break;
      case 5: // OPEN HAT
        chokeOpenHat(t); openHat = noise(t, 0.5, out, 'highpass', 7000, 0.8, 0.4, 0.38); break;
      case 6: // PEDAL HAT
        chokeOpenHat(t); noise(t, 0.05, out, 'highpass', 6000, 1.2, 0.3, 0.03); break;
      case 7: // RIM
        tone(t, 'square', 1700, 0, 0, 0.25, 0.02, out); tone(t, 'triangle', 420, 0, 0, 0.4, 0.04, out); break;
      case 8: // SNARE 2 — fatter, lower
        noise(t, 0.35, out, 'lowpass', 5000, 0.7, 0.7, 0.26);
        tone(t, 'sine', 180, 140, 0.1, 0.6, 0.16, out); break;
      case 9: tone(t, 'sine', 130, 85, 0.25, 0.9, 0.35, out); break;   // LOW TOM
      case 10: tone(t, 'sine', 210, 150, 0.2, 0.85, 0.28, out); break; // HI TOM
      case 11: noise(t, 1.6, out, 'highpass', 4000, 0.5, 0.45, 1.3); break; // CRASH
      case 12: // RIDE
        noise(t, 1.0, out, 'bandpass', 8000, 2, 0.25, 0.8);
        tone(t, 'square', 1250, 0, 0, 0.05, 0.6, out); break;
      case 13: noise(t, 0.12, out, 'highpass', 6000, 1, 0.3, 0.07, 0.015); break; // SHAKER
      case 14: tone(t, 'sine', 340, 300, 0.05, 0.7, 0.22, out); break; // CONGA
      case 15: { // COWBELL
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 2; bp.connect(out);
        tone(t, 'square', 540, 0, 0, 0.35, 0.3, bp); tone(t, 'square', 800, 0, 0, 0.35, 0.3, bp); break;
      }
    }
  };
  function chokeOpenHat(t) {
    if (openHat) { openHat.gain.cancelScheduledValues(t); openHat.gain.setTargetAtTime(0.0001, t, 0.01); openHat = null; }
  }

  /* DUCK: every kick pumps the synth bus down and back over an 1/8 note. */
  function duckNow(t) {
    if (!knobs.duck) return;
    const g = N.synthBus.gain, depth = 1 - knobs.duck * 0.85, back = 60 / seq.bpm / 2;
    g.cancelScheduledValues(t);
    g.setValueAtTime(depth, t);
    g.linearRampToValueAtTime(1, t + back);
  }

  /* ---------- BASS: warm 2-operator FM + sub ---------- */
  A.bass = function (midi, t, dur) {
    if (!ctx) return;
    t = t || ctx.currentTime; dur = dur || 0.4;
    const f = mtof(midi - 12) * fx.pitchMul * wobble(t), end = t + dur;
    const car = ctx.createOscillator(); car.type = 'sine'; car.frequency.value = f;
    const mod = ctx.createOscillator(); mod.type = 'sine'; mod.frequency.value = f;
    const modG = ctx.createGain();
    modG.gain.setValueAtTime(f * 2.2, t); modG.gain.exponentialRampToValueAtTime(f * 0.4, t + 0.25);
    mod.connect(modG); modG.connect(car.frequency);
    const sub = ctx.createOscillator(); sub.type = 'sine'; sub.frequency.value = f / 2;
    const subG = ctx.createGain(); subG.gain.value = 0.5; sub.connect(subG);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    const g = ctx.createGain();
    car.connect(lp); subG.connect(lp); lp.connect(g); g.connect(N.synthBus);
    const stop = env(g.gain, t, 0.55, 0.006, 0.3, 0.7, 0.12, end);
    [car, mod, sub].forEach((o) => { o.start(t); o.stop(stop + 0.1); });
  };

  /* ---------- PAD: lush detuned saws, for one-finger 7th chords ---------- */
  A.pad = function (midis, t, dur) {
    if (!ctx) return;
    t = t || ctx.currentTime; dur = dur || 0.8;
    const end = t + dur;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(700, t); lp.frequency.linearRampToValueAtTime(2600, t + 0.15);
    lp.frequency.setTargetAtTime(1400, t + 0.2, 0.4); lp.Q.value = 2;
    const g = ctx.createGain(); lp.connect(g); g.connect(N.synthBus); g.connect(N.revSend);
    const stop = env(g.gain, t, 0.16, 0.03, 0.4, 0.65, 0.6, end);
    midis.forEach((m) => {
      [-8, 7].forEach((cents) => {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.value = mtof(m) * fx.pitchMul * wobble(t); o.detune.value = cents;
        o.connect(lp); o.start(t); o.stop(stop + 0.1);
      });
    });
  };

  /* ---------- PLUCK / LEAD: track 3 arp ---------- */
  A.pluck = function (midi, t, dur) {
    if (!ctx) return;
    t = t || ctx.currentTime; dur = dur || 0.18;
    const f = mtof(midi) * fx.pitchMul * wobble(t);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(5000, t); lp.frequency.exponentialRampToValueAtTime(700, t + 0.25);
    const g = ctx.createGain(); lp.connect(g); g.connect(N.synthBus); g.connect(N.arpEcho);
    const stop = env(g.gain, t, 0.22, 0.003, 0.35);
    ['triangle', 'square'].forEach((type, i) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f * (i ? 2 : 1);
      const og = ctx.createGain(); og.gain.value = i ? 0.15 : 1; o.connect(og); og.connect(lp);
      o.start(t); o.stop(stop + 0.05);
    });
  };

  /* Count-in / metronome click */
  A.click = function (t, accent) {
    if (!ctx) return;
    tone(t || ctx.currentTime, 'square', accent ? 2000 : 1400, 0, 0, 0.12, 0.03, N.master);
  };
  /* Little "yay" arpeggio for celebrations */
  A.cheer = function () {
    if (!A.unlock()) return;
    const t = ctx.currentTime;
    [76, 79, 83, 88].forEach((m, i) => A.pluck(m, t + i * 0.09, 0.2));
  };
  A.boop = function () { if (A.unlock()) A.pluck(64, ctx.currentTime, 0.1); };

  /* ======================================================================
   *  SEQUENCER — plays the "Hear the Goal" loops (16 steps per bar)
   *  Pattern format (see lessons.js):
   *   { bpm, bars, drums:{keyIdx:'x...x...'}, bass:[[step,midi,len]],
   *     chords:[[step,[midis],len,keyId]], arp:[[step,midi,len]], demoFx:[[step,'fxName',lenSteps]] }
   * ====================================================================== */
  const seq = { playing: false, bpm: 120, pat: null, step: 0, abs: 0, next: 0, timer: null, onStep: null };
  A.seq = seq;

  A.play = function (pattern, onStep) {
    if (!A.unlock()) return;
    A.stop();
    seq.pat = compile(pattern);
    seq.bpm = pattern.bpm || 120;
    seq.onStep = onStep || null;
    seq.step = 0; seq.abs = 0; seq.next = ctx.currentTime + 0.06; seq.playing = true;
    seq.timer = setInterval(schedule, 25);
  };
  A.stop = function () {
    seq.playing = false;
    if (seq.timer) clearInterval(seq.timer);
    seq.timer = null;
    A.fxOff();
  };
  A.isPlaying = () => seq.playing;

  function compile(p) {
    const len = 16 * (p.bars || 1), steps = Array.from({ length: len }, () => []);
    if (p.drums) Object.keys(p.drums).forEach((k) => {
      const s = p.drums[k].replace(/\s/g, '');
      for (let i = 0; i < len; i++) {
        const ch = s[i % s.length];
        if (ch === 'x' || ch === 'X' || ch === 'o') steps[i].push({ i: 'drum', k: +k, v: ch === 'X' ? 1.15 : ch === 'o' ? 0.4 : 0.9 });
      }
    });
    (p.bass || []).forEach(([s, m, l]) => steps[s % len].push({ i: 'bass', m, l }));
    (p.chords || []).forEach(([s, ms, l, key]) => steps[s % len].push({ i: 'pad', ms, l, key }));
    (p.arp || []).forEach(([s, m, l]) => steps[s % len].push({ i: 'pluck', m, l }));
    (p.demoFx || []).forEach(([s, name, l]) => steps[s % len].push({ i: 'fx', name, l }));
    return { len, steps };
  }

  function schedule() {
    if (!seq.playing) return;
    const ahead = ctx.currentTime + 0.12;
    while (seq.next < ahead) {
      const stepDur = 60 / seq.bpm / 4 / fx.tempoMul;
      let dur = stepDur;
      let idx = seq.step;
      // punch-in FX that bend time / repeat steps
      if (fx.name) {
        const w = fx.loopLen;
        if (w) idx = (fx.from + (fx.count % w) + seq.pat.len) % seq.pat.len;
        if (fx.name === 'reverse' || fx.name === 'rewind') idx = ((fx.from - fx.count) % seq.pat.len + seq.pat.len) % seq.pat.len;
        if (fx.sub) dur = stepDur * fx.sub;
        fx.count++;
      }
      playStep(idx, seq.next, stepDur);
      if (fx.name === 'gate') { N.gate.gain.setValueAtTime(1, seq.next); N.gate.gain.setValueAtTime(0.05, seq.next + dur / 2); }
      if (fx.name === 'tapestop') { fx.tempoMul = Math.max(0.12, fx.tempoMul * 0.82); fx.pitchMul = fx.tempoMul; }
      seq.next += dur;
      seq.step = (seq.step + 1) % seq.pat.len;
      seq.abs++;
    }
  }
  function playStep(idx, t, stepDur) {
    const evs = seq.pat.steps[idx], lit = [];
    evs.forEach((e) => {
      if (e.i === 'drum') { A.drum(e.k, t, e.v); lit.push({ inst: 'drum', key: 'w' + e.k }); }
      else if (e.i === 'bass') { A.bass(e.m, t, e.l * stepDur * 0.95); lit.push({ inst: 'bass', midi: e.m, dur: e.l * stepDur }); }
      else if (e.i === 'pad') { A.pad(e.ms, t, e.l * stepDur * 0.95); lit.push({ inst: 'pad', key: e.key, dur: e.l * stepDur }); }
      else if (e.i === 'pluck') { A.pluck(e.m, t, e.l * stepDur); lit.push({ inst: 'pluck', midi: e.m }); }
      else if (e.i === 'fx' && !fx.manual) {
        const lenSec = e.l * stepDur;
        later(t, () => { A.fxOn(e.name); if (seq.onStep) seq.onStep({ fx: e.name }); });
        later(t + lenSec, () => { if (!fx.manual) A.fxOff(); if (seq.onStep) seq.onStep({ fx: null }); });
      }
    });
    if (seq.onStep) later(t, () => seq.onStep({ step: idx, lit, stepDur }));
  }
  function later(t, fn) { setTimeout(fn, Math.max(0, (t - ctx.currentTime) * 1000)); }

  /* ======================================================================
   *  PUNCH-IN FX  (hold FX + key on SLOOP).  Names follow SLOOP.md:
   *  white 1-16: loop4 loop8 loop16 loop32 stutter reverse tapestop halfspeed
   *              lpsweep hpsweep phone crush alias gate echo wobble
   *  black 1-11: killlow rewind?  (see FX_BLACK below for the order used)
   * ====================================================================== */
  A.FX_WHITE = ['loop4', 'loop8', 'loop16', 'loop32', 'stutter', 'reverse', 'tapestop', 'halfspeed',
                'lpsweep', 'hpsweep', 'phone', 'crush', 'alias', 'gate', 'echo', 'wobble'];
  A.FX_BLACK = ['killlow', 'killmid', 'killhigh', 'rewind', 'octup', 'flanger', 'autopan', 'freeze', 'loop8t', 'mono', 'fadeout'];
  A.FX_LABELS = {
    loop4: 'LOOP 1/4', loop8: 'LOOP 1/8', loop16: 'LOOP 1/16', loop32: 'LOOP 1/32', stutter: 'STUTTER',
    reverse: 'REVERSE', tapestop: 'TAPE STOP', halfspeed: 'HALF SPEED', lpsweep: 'LP SWEEP', hpsweep: 'HP SWEEP',
    phone: 'PHONE', crush: 'BIT CRUSH', alias: 'ALIAS', gate: 'GATE', echo: 'ECHO', wobble: 'WOBBLE',
    killlow: 'KILL LOW', killmid: 'KILL MID', killhigh: 'KILL HIGH', rewind: 'REWIND', octup: 'OCT UP',
    flanger: 'FLANGER', autopan: 'AUTO-PAN', freeze: 'FREEZE', loop8t: 'LOOP 8T', mono: 'MONO', fadeout: 'FADE OUT'
  };

  const fx = { name: null, manual: false, from: 0, count: 0, loopLen: 0, sub: 0, tempoMul: 1, pitchMul: 1, wob: false, lfo: null };
  function wobble(t) { return fx.wob ? 1 + 0.025 * Math.sin(t * 7) : 1; }

  A.fxOn = function (name, manual) {
    if (!ctx) return;
    A.fxOff(true);
    fx.name = name; fx.manual = !!manual; fx.count = 0; fx.from = seq.step;
    const t = ctx.currentTime, F = N.fxFilter, beat = 60 / seq.bpm;
    switch (name) {
      case 'loop4': fx.loopLen = 4; break;
      case 'loop8': fx.loopLen = 2; break;
      case 'loop16': fx.loopLen = 1; break;
      case 'loop32': fx.loopLen = 1; fx.sub = 0.5; break;
      case 'stutter': case 'loop8t': fx.loopLen = 1; fx.sub = 2 / 3; break;
      case 'freeze': fx.loopLen = 1; N.revSend.gain.setTargetAtTime(1.2, t, 0.05); break;
      case 'reverse': break;
      case 'rewind': fx.pitchMul = 1.5; fx.tempoMul = 2; break;
      case 'tapestop': break;
      case 'halfspeed': fx.tempoMul = 0.5; fx.pitchMul = 0.5; break;
      case 'octup': fx.pitchMul = 2; break;
      case 'lpsweep': F.type = 'lowpass'; F.frequency.setValueAtTime(16000, t); F.frequency.exponentialRampToValueAtTime(250, t + beat * 3); F.Q.value = 6; break;
      case 'hpsweep': F.type = 'highpass'; F.frequency.setValueAtTime(30, t); F.frequency.exponentialRampToValueAtTime(3500, t + beat * 3); F.Q.value = 6; break;
      case 'phone': F.type = 'bandpass'; F.frequency.value = 1600; F.Q.value = 2.5; setCrush(7); break;
      case 'crush': setCrush(3); break;
      case 'alias': setCrush(2); F.type = 'lowpass'; F.frequency.value = 3500; break;
      case 'gate': break;
      case 'echo': N.echo.delayTime.setValueAtTime(beat * 0.75, t); N.echoSend.gain.setTargetAtTime(0.7, t, 0.02); N.echoFb.gain.value = 0.55; break;
      case 'wobble': case 'flanger': fx.wob = true; break;
      case 'killlow': F.type = 'highpass'; F.frequency.value = 250; F.Q.value = 0.7; break;
      case 'killmid': F.type = 'peaking'; F.frequency.value = 1000; F.Q.value = 0.8; F.gain.value = -30; break;
      case 'killhigh': F.type = 'lowpass'; F.frequency.value = 2200; F.Q.value = 0.7; break;
      case 'autopan':
        if (N.panner.pan) { fx.lfo = ctx.createOscillator(); fx.lfo.frequency.value = seq.bpm / 60 / 2; fx.lfo.connect(N.panner.pan); fx.lfo.start(); }
        break;
      case 'mono': break;
      case 'fadeout': N.gate.gain.setValueAtTime(1, t); N.gate.gain.linearRampToValueAtTime(0.0001, t + beat * 4); break;
    }
  };
  A.fxOff = function (quiet) {
    if (!ctx) return;
    const t = ctx.currentTime, F = N.fxFilter;
    fx.name = null; fx.manual = false; fx.loopLen = 0; fx.sub = 0; fx.tempoMul = 1; fx.pitchMul = 1; fx.wob = false;
    if (fx.lfo) { try { fx.lfo.stop(); } catch (e) {} fx.lfo = null; if (N.panner.pan) N.panner.pan.value = 0; }
    F.type = 'lowpass'; F.frequency.cancelScheduledValues(t); F.frequency.setValueAtTime(20000, t); F.Q.value = 0.7; F.gain.value = 0;
    N.echoSend.gain.setTargetAtTime(0, t, 0.05); N.echoFb.gain.value = 0.35;
    N.revSend.gain.setTargetAtTime(0.35, t, 0.1);
    N.gate.gain.cancelScheduledValues(t); N.gate.gain.setValueAtTime(1, t);
    applyDust();
    if (!quiet && seq.playing) seq.next = Math.max(seq.next, t + 0.01);
  };

  /* ---------- the three master knobs (hold FX + KNOB 1/2/3 on SLOOP) ---------- */
  A.setKnob = function (which, v) {
    knobs[which] = v;
    if (!ctx) return;
    const t = ctx.currentTime;
    if (which === 'filter') {
      const D = N.djFilter;
      if (v < -0.04) { D.type = 'lowpass'; D.frequency.setTargetAtTime(20000 * Math.pow(0.012, -v), t, 0.02); D.Q.value = 4; }
      else if (v > 0.04) { D.type = 'highpass'; D.frequency.setTargetAtTime(20 * Math.pow(200, v), t, 0.02); D.Q.value = 4; }
      else { D.type = 'lowpass'; D.frequency.setTargetAtTime(20000, t, 0.02); D.Q.value = 0.7; }
    }
    if (which === 'dust') applyDust();
  };
  A.getKnob = (w) => knobs[w];
  function applyDust() {
    if (!ctx) return;
    const d = knobs.dust;
    if (!fx.name || !/crush|alias|phone/.test(fx.name)) setCrush(d > 0.05 ? Math.round(12 - d * 8) : 0);
    N.crackleGain.gain.setTargetAtTime(d * 0.9, ctx.currentTime, 0.05);
  }

  /* ---------- live (tap-to-play) helpers ---------- */
  A.mtof = mtof;
})(window.SynthLab = window.SynthLab || {});
