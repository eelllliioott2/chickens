/* =====================================================================
 * midi.js — USB-MIDI Live Mode (Web MIDI API)
 * ---------------------------------------------------------------------
 * When the FM-1 is plugged in (USB-C OTG cable) the browser can read the
 * notes Erin plays. We turn them into the SAME events the on-screen keys
 * send (FM1.emit), so lessons tick themselves off automatically.
 *
 * What SLOOP sends on USB MIDI (SLOOP manual, GLO → SYSTEM → OUT = KEYS):
 *   - each track on its own channel: CH1 = track 1, CH2 = 2, CH3 = 3, CH4 = drums
 *   - synth tracks: the real note numbers (they move with OCT− / OCT+)
 *   - drum track: General-MIDI drum notes (table GM_DRUMS below)
 *
 * ➜ Tweak mappings here:
 *   GM_DRUMS          GM note -> white key index (0-15)
 *   DRUM_CHANNELS     channels treated as drums (0-based: 3 = CH4, 9 = CH10)
 *   CC_TO_KNOB        incoming CC number -> on-screen knob to wiggle
 * ===================================================================== */
(function (NS) {
  'use strict';

  const M = {};
  NS.MIDI = M;

  // SLOOP drum order: KICK, KICK2, SNARE, CLAP, HAT, OPEN HAT, PEDAL, RIM, SNARE2, LO TOM, HI TOM, CRASH, RIDE, SHAKER, CONGA, COWBELL
  const GM_DRUMS = { 36: 0, 35: 1, 38: 2, 39: 3, 42: 4, 46: 5, 44: 6, 37: 7, 40: 8, 43: 9, 41: 9, 45: 10, 47: 10, 48: 10, 50: 10, 49: 11, 57: 11, 51: 12, 59: 12, 70: 13, 69: 13, 63: 14, 64: 14, 62: 14, 56: 15 };
  const DRUM_CHANNELS = [3, 9];
  const CC_TO_KNOB = { 74: 'K1', 71: 'K2', 7: 'MASTER', 91: 'K3', 94: 'K4' };
  M.GM_DRUMS = GM_DRUMS;

  let access = null;
  M.status = 'off';     // off | unsupported | denied | waiting | connected
  M.deviceName = '';
  M.preferDrums = false; // set by the app from the current lesson (track 4 => true)
  const listeners = [];
  M.onStatus = (fn) => listeners.push(fn);
  function setStatus(s, name) { M.status = s; M.deviceName = name || ''; listeners.forEach((fn) => fn(s, M.deviceName)); }

  M.supported = () => typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';

  M.start = function () {
    if (!M.supported()) { setStatus('unsupported'); return Promise.resolve(false); }
    if (access) { scan(); return Promise.resolve(true); }
    return navigator.requestMIDIAccess({ sysex: false }).then((a) => {
      access = a;
      access.onstatechange = scan;
      scan();
      return true;
    }).catch((err) => { console.warn('MIDI denied', err); setStatus('denied'); return false; });
  };
  M.stop = function () {
    if (access) access.inputs.forEach((inp) => { inp.onmidimessage = null; });
    setStatus('off');
  };

  function scan() {
    if (!access) return;
    let found = null;
    access.inputs.forEach((inp) => {
      inp.onmidimessage = onMessage;
      // Prefer something that looks like the FM-1 / SLOOP / Felucca, but accept any input
      if (!found || /fm-?1|m-?vave|sloop|felucca/i.test(inp.name || '')) found = inp;
    });
    if (found) setStatus('connected', found.name || 'MIDI device');
    else setStatus('waiting');
  }

  const held = {}; // note -> key id (so Note Off releases the same key)
  function onMessage(msg) {
    const [st, d1, d2] = msg.data;
    const type = st & 0xf0, ch = st & 0x0f;
    if (type === 0x90 && d2 > 0) noteOn(ch, d1, d2);
    else if (type === 0x80 || (type === 0x90 && d2 === 0)) noteOff(ch, d1);
    else if (type === 0xb0) cc(ch, d1, d2);
  }
  function keyFor(ch, note) {
    const FM1 = NS.FM1;
    const drum = DRUM_CHANNELS.includes(ch) || (M.preferDrums && GM_DRUMS[note] != null && FM1.keyOfNote(note) == null);
    if (drum && GM_DRUMS[note] != null) return 'w' + GM_DRUMS[note];
    return FM1.keyOfNote(note) || FM1.keyForPitch(note);
  }
  function noteOn(ch, note, vel) {
    const id = keyFor(ch, note);
    if (!id) return;
    held[ch + ':' + note] = id;
    NS.FM1.pressKey(id, true);
    NS.FM1.emit({ type: 'key', id, down: true, source: 'midi', note, channel: ch + 1, velocity: vel });
  }
  function noteOff(ch, note) {
    const id = held[ch + ':' + note];
    if (!id) return;
    delete held[ch + ':' + note];
    NS.FM1.pressKey(id, false);
    NS.FM1.emit({ type: 'key', id, down: false, source: 'midi', note, channel: ch + 1 });
  }
  function cc(ch, num, val) {
    const knob = CC_TO_KNOB[num];
    if (!knob) return;
    const v = val / 127, old = NS.FM1.getKnob(knob);
    NS.FM1.setKnob(knob, v);
    NS.FM1.emit({ type: 'knob', id: knob, value: v, delta: v - old, source: 'midi', cc: num });
  }
})(window.SynthLab = window.SynthLab || {});
