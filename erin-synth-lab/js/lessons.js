/* =====================================================================
 * lessons.js — ALL the teaching content lives here.
 * ---------------------------------------------------------------------
 * ➜ To add a mission: copy one object in LEVELS[n].missions and edit it.
 * ➜ To add a level: push a new object into LEVELS.
 * Nothing else in the app needs to change.
 *
 * MISSION
 *   { id, title, icon, mins, device:{…}, goal:PATTERN, steps:[STEP…] }
 *
 * DEVICE (what the virtual FM-1 does when keys are tapped on screen)
 *   track 1-4 · keys 'drum'|'note'|'chord' · octave (-1 after OCT−)
 *   arp true/false · bpm   (a step's `device` is merged over the mission's)
 *
 * STEP
 *   icon     big emoji in the step card
 *   say      ONE short instruction (keep it under ~10 words!)
 *   tip      optional tiny helper line
 *   do       guides drawn on the FM-1:  {t:'tap'|'hold'|'turn'|'look', id, dir, n, label}
 *            ids: w0-w15 white keys, b0-b10 black keys, FX SEL ENV LFO EDIT GLO
 *                 HOME SAVE ARP SEQ PLAY REC OCTM OCTP, MASTER SELECT PRESETS
 *                 ALGORITHM K1-K4, SCREEN
 *   screen   what the FM-1 display should show (see fm1.js setScreen)
 *   expect   optional — auto-ticks the step when it happens (on screen or via USB-MIDI):
 *              {keys:['w0','w4']}            these keys, in order
 *              {chord:['w6','w8','w10']}     these keys held down together
 *              {btn:'REC'}                   tap a button (on-screen only)
 *              {turn:'K1', dir:'cw'}         drag a knob on screen
 *              {combo:{hold:'FX', key:'w2'}} key while a button is held
 *   practice true = it's a playing step (counts toward stars)
 *
 * SLOOP facts used below come from the SLOOP manual (isod89/sloop-fm1):
 *   drums = 16 sounds on white keys F3…G5 (1 KICK, 3 SNARE, 5 HAT…)
 *   SEL layer: white key = song key, K1 CHORD, K2 SCALE, K3 KEYS
 *   FX layer: white keys 1-16 punch-ins, K1 FILTER, K2 DUST, K3 DUCK
 *   EDIT + OCT− = undo, EDIT + OCT+ = redo, hold REC ≈2 s = clear track
 *   SAVE layer: keys 1-4 play section A-D, keys 5-8 save into A-D
 * ===================================================================== */
(function (NS) {
  'use strict';

  /* ---------- music helpers (E minor) ---------- */
  const E_MINOR = [0, 2, 3, 5, 7, 8, 10];             // natural minor steps from E
  const CHORD_NAMES = ['Em7', 'F#m7b5', 'Gmaj7', 'Am7', 'Bm7', 'Cmaj7', 'D7'];
  /** SLOOP chord mode: white keys walk the scale from C4 (w4 = chord I). */
  function chordDegree(whiteIdx) { return whiteIdx - 4; }
  function chordNotes(whiteIdx, base) {
    const d = chordDegree(whiteIdx), root = base == null ? 52 : base; // E3
    return [0, 2, 4, 6].map((k) => {
      const s = d + k, oct = Math.floor(s / 7), deg = ((s % 7) + 7) % 7;
      return root + 12 * oct + E_MINOR[deg];
    });
  }
  function chordName(whiteIdx) { const d = chordDegree(whiteIdx); return CHORD_NAMES[((d % 7) + 7) % 7]; }
  function snapToEMinor(midi) { // SLOOP KEYS=SNAP: every key rounded to the scale
    const pcs = E_MINOR.map((s) => (s + 4) % 12);
    for (let d = 0; d < 3; d++) { if (pcs.includes((midi - d + 120) % 12)) return midi - d; }
    return midi;
  }
  NS.Music = { chordNotes, chordName, snapToEMinor, CHORD_NAMES };

  const CHORD_KEY_LABELS = {};
  for (let i = 0; i < 16; i++) CHORD_KEY_LABELS['w' + i] = chordName(i).replace('maj7', 'M7').replace('m7b5', 'ø');
  NS.CHORD_KEY_LABELS = CHORD_KEY_LABELS;

  /* ---------- PATTERNS for "Hear the Goal" ----------
   * drums: { whiteKeyIndex: 16-char step string }  x = hit, X = hard, o = ghost
   * bass/arp: [step, midi, lengthInSteps]   chords: [step, [midis], len, keyIdToLight]
   */
  const BEAT_SIMPLE = { 0: 'x...............', 4: '....x.......x...', 2: '........x.......' };
  const BEAT_REC = { 0: 'x.........x.....', 2: '........x.......', 4: 'x.x.x.x.x.x.x.x.' };
  const BREAKBEAT = { 0: 'x.........x.....', 2: '....x.......x...', 4: 'x.x.x.x.x.x.x.x.', 13: '..o...o...o...oo', 8: '.......o.....o..' };
  const BASS_LINE = [[0, 52, 3], [4, 50, 3], [8, 47, 3], [12, 48, 3]];  // E D B C (after OCT−)
  const CHORD_LINE = [[0, chordNotes(4), 3, 'w4'], [4, chordNotes(10), 3, 'w10'], [8, chordNotes(8), 3, 'w8'], [12, chordNotes(9), 3, 'w9']];

  // The "Glue"-style 4-bar loop: one bass note + one long chord per bar, sparkly arp on top.
  const GLUE_ORDER = [[52, 4, 'w4'], [50, 10, 'w10'], [47, 8, 'w8'], [48, 9, 'w9']];
  const glueBass = [], glueChords = [], glueArp = [];
  GLUE_ORDER.forEach(([bassNote, keyIdx, keyId], bar) => {
    const s = bar * 16, ch = chordNotes(keyIdx);
    glueBass.push([s, bassNote, 5], [s + 6, bassNote, 2], [s + 10, bassNote, 3], [s + 14, bassNote + 12, 2]);
    glueChords.push([s, ch, 14, keyId]);
    const up = ch.map((n) => n + 24);
    for (let i = 0; i < 16; i += 2) glueArp.push([s + i, up[(i / 2) % 4], 2]);
  });

  const P = {
    kick: { bpm: 100, drums: { 0: 'x...x...x...x...' } },
    kitTour: { bpm: 100, drums: { 0: 'x.......x.......', 2: '....x.......x...', 4: 'x.x.x.x.x.x.x.x.' } },
    fourStep: { bpm: 100, drums: BEAT_SIMPLE },
    recorded: { bpm: 100, drums: BEAT_REC },
    undo: { bpm: 100, drums: BEAT_REC },
    bassAlone: { bpm: 100, bass: BASS_LINE },
    bassBeat: { bpm: 100, drums: BEAT_REC, bass: BASS_LINE },
    chords: { bpm: 100, chords: CHORD_LINE },
    chordsBeat: { bpm: 100, drums: BEAT_REC, bass: BASS_LINE, chords: CHORD_LINE },
    fxDemo: { bpm: 110, bars: 2, drums: BEAT_REC, bass: BASS_LINE, chords: CHORD_LINE, demoFx: [[16, 'loop16', 4], [24, 'tapestop', 6]] },
    filterDemo: { bpm: 110, bars: 2, drums: BEAT_REC, bass: BASS_LINE, chords: CHORD_LINE, demoFx: [[0, 'lpsweep', 14], [16, 'hpsweep', 14]] },
    dustDemo: { bpm: 110, bars: 2, drums: BEAT_REC, bass: BASS_LINE, chords: CHORD_LINE, demoFx: [[16, 'crush', 16]] },
    breakbeat: { bpm: 130, drums: BREAKBEAT },
    glueLong: { bpm: 130, bars: 4, drums: BREAKBEAT, bass: glueBass, chords: glueChords },
    glueFull: { bpm: 130, bars: 4, drums: BREAKBEAT, bass: glueBass, chords: glueChords, arp: glueArp },
    glueVerse: { bpm: 130, bars: 4, drums: BREAKBEAT, bass: glueBass },
    glueDrop: { bpm: 130, bars: 4, drums: BREAKBEAT, bass: glueBass, chords: glueChords, arp: glueArp, demoFx: [[56, 'tapestop', 8]] }
  };
  NS.PATTERNS = P;

  /* ---------- screens we re-use ---------- */
  const DRUM_TILES = ['KICK', 'KICK2', 'SNARE', 'CLAP', 'HAT', 'OPENHAT', 'PEDAL', 'RIM', 'SNARE2', 'LO TOM', 'HI TOM', 'CRASH', 'RIDE', 'SHAKER', 'CONGA', 'COWBEL'];
  const S = {
    drums: { track: 4, title: 'DRUMS', big: '808', sub: 'KIT', dials: ['KIT', 'LVL', 'REV', 'PAN'] },
    drumTiles: (lit) => ({ track: 4, title: 'DRUMS', tiles: { labels: DRUM_TILES, lit } }),
    recReady: { track: 4, title: 'DRUMS', badge: 'READY', big: 'REC', sub: 'PLAY TO START', dials: ['MODE', 'BARS', 'START', 'QUANT'] },
    recording: (t) => ({ track: t || 4, title: t === 1 ? 'BASS' : t === 2 ? 'CHORDS' : t === 3 ? 'ARP' : 'DRUMS', badge: 'REC', big: '1 2 3 4', sub: 'RECORDING…' }),
    playing: (t) => ({ track: t || 4, title: t === 1 ? 'BASS' : t === 2 ? 'CHORDS' : t === 3 ? 'ARP' : 'DRUMS', badge: 'PLAY', big: 'LOOP', sub: 'NICE!' }),
    edit: { track: 4, title: 'EDIT', tiles: { labels: ['ERASE'].concat(Array(15).fill('ERASE')), lit: [] }, dials: ['SHIFT', 'LEN', 'TRN', '—'] },
    undo: { track: 4, title: 'EDIT', big: 'UNDO', sub: 'PHEW!' },
    bass: { track: 1, title: 'BASS', big: 'FM BASS', sub: 'TRACK 1', dials: ['', '', '', ''] },
    sel: (sub) => ({ track: 1, title: 'SEL · KEY', big: 'E MINOR', sub: sub || 'KEY', dials: ['CHORD', 'SCALE', 'KEYS', 'TRN'] }),
    chords: (sub) => ({ track: 2, title: 'SEL · KEY', big: 'CHORD 7TH', sub: sub || 'E MINOR', dials: ['7TH', 'MINOR', 'SNAP', 'TRN'] }),
    pad: { track: 2, title: 'CHORDS', big: 'GLASS PAD', sub: 'TRACK 2' },
    fx: (lit) => ({ track: 4, title: 'FX · PUNCH', color: '#ff5fd2', tiles: { labels: ['1/4', '1/8', '1/16', '1/32', 'STUTR', 'REVRS', 'TAPE', 'HALF', 'LP SW', 'HP SW', 'PHONE', 'CRUSH', 'ALIAS', 'GATE', 'ECHO', 'WOBBL'], lit: lit || [], color: '#ff5fd2' }, dials: ['FILTER', 'DUST', 'DUCK', 'T.FILT'] }),
    tempo: { title: 'TRACKS', big: '130 BPM', sub: 'SELECT = TEMPO' },
    grid: (sound, lit) => ({ track: 4, title: 'DRUMS · GRID', tiles: { labels: Array.from({ length: 16 }, (_, i) => String(i + 1)), lit: lit || [] }, dials: [sound, 'STEP', 'HIT', 'LVL'] }),
    arp: (mode) => ({ track: 3, title: 'ARP', big: mode || 'UP', sub: 'MODE', dials: ['MODE', 'RATE', 'OCT', 'GATE'] }),
    save: (lit) => ({ title: 'SAVE · SONG', color: '#c9a2ff', tiles: { labels: ['PLAY A', 'PLAY B', 'PLAY C', 'PLAY D', 'SAVE A', 'SAVE B', 'SAVE C', 'SAVE D', '', '', '', '', 'LOOP', 'SONG R', '', 'SONG'], lit: lit || [], color: '#c9a2ff' } }),
    sections: (ab) => ({ title: 'TRACKS', big: 'SECTION ' + ab, sub: ab === 'A' ? 'VERSE' : 'THE DROP!' })
  };
  NS.SCREENS = S;

  /* =====================================================================
   *  THE CURRICULUM
   * ===================================================================== */
  const LEVELS = [
    {
      id: 'L1', name: 'First Beat', icon: '🥁', color: '#ff8a3d', track: 4,
      blurb: 'Track 4 — Drums',
      missions: [
        {
          id: 'm1-1', title: 'Wake Up the Drums', icon: '⚡', mins: 3, device: { track: 4, keys: 'drum' }, goal: P.kitTour,
          steps: [
            { icon: '🎛️', say: 'Turn ALGORITHM to Track 4.', tip: 'Track 4 is the orange drum track.', do: [{ t: 'turn', id: 'ALGORITHM', dir: 'cw' }], screen: S.drums, expect: { turn: 'ALGORITHM', dir: 'cw' } },
            { icon: '🎚️', say: 'Turn PRESETS to pick a drum kit.', tip: 'Try 808 — it’s a classic!', do: [{ t: 'turn', id: 'PRESETS', dir: 'cw' }], screen: S.drums, expect: { turn: 'PRESETS', dir: 'cw' } },
            { icon: '💥', say: 'Tap key 1. BOOM — that’s the kick!', do: [{ t: 'tap', id: 'w0' }], screen: S.drumTiles([0]), expect: { keys: ['w0'] }, practice: true },
            { icon: '✨', say: 'Tap key 5. Tss — the hi-hat!', do: [{ t: 'tap', id: 'w4' }], screen: S.drumTiles([4]), expect: { keys: ['w4'] }, practice: true },
            { icon: '👏', say: 'Tap key 3. Crack — the snare!', do: [{ t: 'tap', id: 'w2' }], screen: S.drumTiles([2]), expect: { keys: ['w2'] }, practice: true }
          ]
        },
        {
          id: 'm1-2', title: 'Boom · Tss · Crack', icon: '🎵', mins: 4, device: { track: 4, keys: 'drum' }, goal: P.fourStep,
          steps: [
            { icon: '👀', say: 'Press Hear the Goal and listen first.', tip: 'Count along: 1 · 2 · 3 · 4', do: [{ t: 'look', id: 'w0' }, { t: 'look', id: 'w4' }, { t: 'look', id: 'w2' }], screen: S.drumTiles([0, 2, 4]) },
            { icon: '🥁', say: 'Play 1 · 5 · 3 · 5 slowly.', tip: 'Kick, hat, snare, hat.', do: [{ t: 'tap', id: 'w0', n: 1 }, { t: 'tap', id: 'w4', n: 2 }, { t: 'tap', id: 'w2', n: 3 }], screen: S.drumTiles([0, 2, 4]), expect: { keys: ['w0', 'w4', 'w2', 'w4'] }, practice: true },
            { icon: '🔁', say: 'Again! Play it twice in a row.', tip: 'Keep a steady walk, not a run.', do: [{ t: 'tap', id: 'w0', n: 1 }, { t: 'tap', id: 'w4', n: 2 }, { t: 'tap', id: 'w2', n: 3 }], screen: S.drumTiles([0, 2, 4]), expect: { keys: ['w0', 'w4', 'w2', 'w4', 'w0', 'w4', 'w2', 'w4'] }, practice: true }
          ]
        },
        {
          id: 'm1-3', title: 'Record Your Loop', icon: '🔴', mins: 4, device: { track: 4, keys: 'drum' }, goal: P.recorded,
          steps: [
            { icon: '🔴', say: 'Tap REC. The FM-1 gets ready.', tip: 'It waits for your first hit.', do: [{ t: 'tap', id: 'REC' }], screen: S.recReady, expect: { btn: 'REC' } },
            { icon: '🥁', say: 'Play 1 · 5 · 3 · 5 two times.', tip: 'Recording starts on your first note.', do: [{ t: 'tap', id: 'w0', n: 1 }, { t: 'tap', id: 'w4', n: 2 }, { t: 'tap', id: 'w2', n: 3 }], screen: S.recording(4), expect: { keys: ['w0', 'w4', 'w2', 'w4', 'w0', 'w4', 'w2', 'w4'] }, practice: true },
            { icon: '🎯', say: 'Tap REC on the next “1”. Loop!', tip: 'It closes the loop and plays it.', do: [{ t: 'tap', id: 'REC' }], screen: S.playing(4), expect: { btn: 'REC' } },
            { icon: '➕', say: 'Tap REC again and add more hats (5).', tip: 'Every pass adds on top. Tap REC to stop.', do: [{ t: 'tap', id: 'REC', n: 1 }, { t: 'tap', id: 'w4', n: 2 }], screen: S.recording(4), expect: { keys: ['w4', 'w4', 'w4', 'w4'] }, practice: true }
          ]
        },
        {
          id: 'm1-4', title: 'The Oops Button', icon: '↩️', mins: 3, device: { track: 4, keys: 'drum' }, goal: P.undo,
          steps: [
            { icon: '🙈', say: 'Mistakes are fine! Hold EDIT…', tip: 'Keep your finger down.', do: [{ t: 'hold', id: 'EDIT' }], screen: S.edit, expect: { btn: 'EDIT' } },
            { icon: '↩️', say: '…and tap OCT−. Undo!', tip: 'Your last recording pass is gone.', do: [{ t: 'hold', id: 'EDIT', n: 1 }, { t: 'tap', id: 'OCTM', n: 2 }], screen: S.undo, expect: { combo: { hold: 'EDIT', key: 'OCTM' } } },
            { icon: '↪️', say: 'Changed your mind? EDIT + OCT+ = redo.', do: [{ t: 'hold', id: 'EDIT', n: 1 }, { t: 'tap', id: 'OCTP', n: 2 }], screen: { track: 4, title: 'EDIT', big: 'REDO', sub: 'IT’S BACK' }, expect: { combo: { hold: 'EDIT', key: 'OCTP' } } },
            { icon: '💪', say: 'Hold OCT+ while you hit = a HARD hit.', tip: 'Hold OCT− for soft ghost notes.', do: [{ t: 'hold', id: 'OCTP', n: 1 }, { t: 'tap', id: 'w2', n: 2 }], screen: S.drumTiles([2]), expect: { combo: { hold: 'OCTP', key: 'w2' } } }
          ]
        }
      ]
    },
    {
      id: 'L2', name: 'No Wrong Notes', icon: '🎸', color: '#3da5ff', track: 1,
      blurb: 'Track 1 — Bass in E minor',
      missions: [
        {
          id: 'm2-1', title: 'Meet the Bass', icon: '🔊', mins: 3, device: { track: 1, keys: 'note', octave: -1 }, goal: P.bassAlone,
          steps: [
            { icon: '🎛️', say: 'Turn ALGORITHM to Track 1.', tip: 'Track 1 is blue — the bass.', do: [{ t: 'turn', id: 'ALGORITHM', dir: 'ccw' }], screen: S.bass, expect: { turn: 'ALGORITHM', dir: 'ccw' } },
            { icon: '🎚️', say: 'Turn PRESETS to a bass sound.', tip: 'Anything that says BASS!', do: [{ t: 'turn', id: 'PRESETS', dir: 'cw' }], screen: S.bass, expect: { turn: 'PRESETS', dir: 'cw' } },
            { icon: '⬇️', say: 'Tap OCT− once. Now it’s deep!', do: [{ t: 'tap', id: 'OCTM' }], screen: { track: 1, title: 'BASS', big: 'OCT -1', sub: 'DEEP' }, expect: { btn: 'OCTM' } },
            { icon: '🎵', say: 'Find E and play it. That’s home!', tip: 'E is the 7th white key.', do: [{ t: 'tap', id: 'w6' }], screen: S.bass, expect: { keys: ['w6'] }, practice: true }
          ]
        },
        {
          id: 'm2-2', title: 'Lock to E Minor', icon: '🔒', mins: 4, device: { track: 1, keys: 'note', octave: -1 }, goal: P.bassAlone,
          steps: [
            { icon: '✋', say: 'Hold SEL and tap E.', tip: 'SEL is next to FX. Not the SELECT knob!', do: [{ t: 'hold', id: 'SEL', n: 1 }, { t: 'tap', id: 'w6', n: 2 }], screen: S.sel('KEY = E'), expect: { combo: { hold: 'SEL', key: 'w6' } } },
            { icon: '🌙', say: 'Still holding SEL, turn KNOB 2 to MINOR.', do: [{ t: 'hold', id: 'SEL', n: 1 }, { t: 'turn', id: 'K2', dir: 'cw', n: 2 }], screen: S.sel('SCALE = MINOR'), expect: { turn: 'K2', dir: 'cw' } },
            { icon: '🧲', say: 'Turn KNOB 3 to SNAP.', tip: 'SNAP = every key fits. No wrong notes!', do: [{ t: 'hold', id: 'SEL', n: 1 }, { t: 'turn', id: 'K3', dir: 'cw', n: 2 }], screen: S.sel('KEYS = SNAP'), expect: { turn: 'K3', dir: 'cw' }, device: { scale: 'Em' } },
            { icon: '🎹', say: 'Let go. Play ANY keys — it all fits!', tip: 'Try black keys too.', do: [{ t: 'look', id: 'w6' }, { t: 'look', id: 'w9' }, { t: 'look', id: 'b5' }], screen: S.bass, device: { scale: 'Em' }, expect: { any: 6 }, practice: true }
          ]
        },
        {
          id: 'm2-3', title: 'The Glue Bassline', icon: '🧪', mins: 5, device: { track: 1, keys: 'note', octave: -1, scale: 'Em' }, goal: P.bassBeat,
          steps: [
            { icon: '🎵', say: 'Play E · D · B · C.', tip: 'Down, down, up a little.', do: [{ t: 'tap', id: 'w6', n: 1 }, { t: 'tap', id: 'w5', n: 2 }, { t: 'tap', id: 'w3', n: 3 }, { t: 'tap', id: 'w4', n: 4 }], screen: S.bass, expect: { keys: ['w6', 'w5', 'w3', 'w4'] }, practice: true },
            { icon: '▶️', say: 'Tap PLAY. Your drums start!', do: [{ t: 'tap', id: 'PLAY' }], screen: S.playing(1), expect: { btn: 'PLAY' } },
            { icon: '🔴', say: 'Tap REC, then play E · D · B · C on the beats.', tip: 'One note for each count: 1 · 2 · 3 · 4.', do: [{ t: 'tap', id: 'REC', n: 1 }, { t: 'tap', id: 'w6', n: 2 }, { t: 'tap', id: 'w5', n: 3 }, { t: 'tap', id: 'w3', n: 4 }, { t: 'tap', id: 'w4', n: 5 }], screen: S.recording(1), expect: { keys: ['w6', 'w5', 'w3', 'w4'] }, practice: true },
            { icon: '🎉', say: 'Tap REC to stop. Bass + drums!', do: [{ t: 'tap', id: 'REC' }], screen: S.playing(1), expect: { btn: 'REC' } }
          ]
        }
      ]
    },
    {
      id: 'L3', name: 'Instant Big Chords', icon: '🌈', color: '#3ddc84', track: 2,
      blurb: 'Track 2 — One-finger chords',
      missions: [
        {
          id: 'm3-1', title: 'Magic Chord Keys', icon: '🪄', mins: 4, device: { track: 2, keys: 'chord', scale: 'Em' }, goal: P.chords,
          steps: [
            { icon: '🎛️', say: 'Turn ALGORITHM to Track 2.', tip: 'Track 2 is green.', do: [{ t: 'turn', id: 'ALGORITHM', dir: 'cw' }], screen: S.pad, expect: { turn: 'ALGORITHM', dir: 'cw' } },
            { icon: '☁️', say: 'Turn PRESETS to a PAD sound.', tip: 'Soft and dreamy, like clouds.', do: [{ t: 'turn', id: 'PRESETS', dir: 'cw' }], screen: S.pad, expect: { turn: 'PRESETS', dir: 'cw' } },
            { icon: '✋', say: 'Hold SEL and turn KNOB 1 to 7TH.', tip: '7TH chords sound dreamy and grown-up.', do: [{ t: 'hold', id: 'SEL', n: 1 }, { t: 'turn', id: 'K1', dir: 'cw', n: 2 }], screen: S.chords('CHORD = 7TH'), expect: { turn: 'K1', dir: 'cw' } },
            { icon: '🌈', say: 'Let go. Tap the 5th white key. WOW!', tip: 'One finger, four notes!', do: [{ t: 'tap', id: 'w4' }], screen: S.chords('Em7'), expect: { keys: ['w4'] }, practice: true }
          ]
        },
        {
          id: 'm3-2', title: 'The Four Chords', icon: '🎨', mins: 4, device: { track: 2, keys: 'chord', scale: 'Em' }, goal: P.chords,
          steps: [
            { icon: '👀', say: 'These 4 keys match your bassline.', tip: 'Em7 · D7 · Bm7 · Cmaj7', do: [{ t: 'look', id: 'w4' }, { t: 'look', id: 'w10' }, { t: 'look', id: 'w8' }, { t: 'look', id: 'w9' }], screen: S.chords('Em7 D7 Bm7 C') },
            { icon: '🎨', say: 'Play them in order: 1 → 4.', do: [{ t: 'tap', id: 'w4', n: 1 }, { t: 'tap', id: 'w10', n: 2 }, { t: 'tap', id: 'w8', n: 3 }, { t: 'tap', id: 'w9', n: 4 }], screen: S.chords(), expect: { keys: ['w4', 'w10', 'w8', 'w9'] }, practice: true },
            { icon: '🔁', say: 'Once more, slow and dreamy.', do: [{ t: 'tap', id: 'w4', n: 1 }, { t: 'tap', id: 'w10', n: 2 }, { t: 'tap', id: 'w8', n: 3 }, { t: 'tap', id: 'w9', n: 4 }], screen: S.chords(), expect: { keys: ['w4', 'w10', 'w8', 'w9'] }, practice: true }
          ]
        },
        {
          id: 'm3-3', title: 'Chords on the Beat', icon: '🎶', mins: 5, device: { track: 2, keys: 'chord', scale: 'Em' }, goal: P.chordsBeat,
          steps: [
            { icon: '▶️', say: 'Tap PLAY. Drums and bass start.', do: [{ t: 'tap', id: 'PLAY' }], screen: S.playing(2), expect: { btn: 'PLAY' } },
            { icon: '🔴', say: 'Tap REC. Play the 4 chords on 1 · 2 · 3 · 4.', do: [{ t: 'tap', id: 'REC', n: 1 }, { t: 'tap', id: 'w4', n: 2 }, { t: 'tap', id: 'w10', n: 3 }, { t: 'tap', id: 'w8', n: 4 }, { t: 'tap', id: 'w9', n: 5 }], screen: S.recording(2), expect: { keys: ['w4', 'w10', 'w8', 'w9'] }, practice: true },
            { icon: '🎉', say: 'Tap REC to stop. Listen to that!', tip: 'Oops? EDIT + OCT− undoes it.', do: [{ t: 'tap', id: 'REC' }], screen: S.playing(2), expect: { btn: 'REC' } }
          ]
        }
      ]
    },
    {
      id: 'L4', name: 'DJ Magic', icon: '🎧', color: '#ff5fd2', track: 4,
      blurb: 'Punch-in FX & filters',
      missions: [
        {
          id: 'm4-1', title: 'Punch-In Effects', icon: '💫', mins: 4, device: { track: 4, keys: 'fx', loop: 'chordsBeat' }, goal: P.fxDemo,
          steps: [
            { icon: '▶️', say: 'Tap PLAY so your loop is running.', do: [{ t: 'tap', id: 'PLAY' }], screen: S.playing(4), expect: { btn: 'PLAY' }, device: { startLoop: true } },
            { icon: '🌀', say: 'Hold FX, then hold key 3. Stutter!', tip: 'Let go of the key to stop it.', do: [{ t: 'hold', id: 'FX', n: 1 }, { t: 'hold', id: 'w2', n: 2 }], screen: S.fx([2]), expect: { combo: { hold: 'FX', key: 'w2' } } },
            { icon: '📼', say: 'Hold FX + key 7: tape stop!', tip: 'Like a record slowing down.', do: [{ t: 'hold', id: 'FX', n: 1 }, { t: 'hold', id: 'w6', n: 2 }], screen: S.fx([6]), expect: { combo: { hold: 'FX', key: 'w6' } } },
            { icon: '👾', say: 'Hold FX + key 12: bit crush robot!', do: [{ t: 'hold', id: 'FX', n: 1 }, { t: 'hold', id: 'w11', n: 2 }], screen: S.fx([11]), expect: { combo: { hold: 'FX', key: 'w11' } } },
            { icon: '🧪', say: 'Your turn: try any FX key!', tip: 'Black keys have 11 more effects.', do: [{ t: 'hold', id: 'FX', n: 1 }], screen: S.fx([]), expect: { combo: { hold: 'FX', key: '*' } } }
          ]
        },
        {
          id: 'm4-2', title: 'DJ Filter Sweep', icon: '🌊', mins: 3, device: { track: 4, keys: 'fx', loop: 'chordsBeat' }, goal: P.filterDemo,
          steps: [
            { icon: '🌊', say: 'Hold FX, turn KNOB 1 LEFT. Underwater!', do: [{ t: 'hold', id: 'FX', n: 1 }, { t: 'turn', id: 'K1', dir: 'ccw', n: 2 }], screen: S.fx(), expect: { turn: 'K1', dir: 'ccw', knob: 'filter' }, device: { startLoop: true } },
            { icon: '🎯', say: 'Back to the middle: normal again.', do: [{ t: 'hold', id: 'FX', n: 1 }, { t: 'turn', id: 'K1', dir: 'cw', n: 2 }], screen: S.fx(), expect: { turn: 'K1', dir: 'cw', knob: 'filter' } },
            { icon: '📻', say: 'Keep turning RIGHT. Thin and tiny!', tip: 'DJs do this before the drop.', do: [{ t: 'hold', id: 'FX', n: 1 }, { t: 'turn', id: 'K1', dir: 'cw', n: 2 }], screen: S.fx(), expect: { turn: 'K1', dir: 'cw', knob: 'filter' } }
          ]
        },
        {
          id: 'm4-3', title: 'Dust & Duck', icon: '📀', mins: 4, device: { track: 4, keys: 'fx', loop: 'chordsBeat' }, goal: P.dustDemo,
          steps: [
            { icon: '📀', say: 'Hold FX, turn KNOB 2: old record DUST.', do: [{ t: 'hold', id: 'FX', n: 1 }, { t: 'turn', id: 'K2', dir: 'cw', n: 2 }], screen: S.fx(), expect: { turn: 'K2', dir: 'cw', knob: 'dust' }, device: { startLoop: true } },
            { icon: '🫀', say: 'Turn KNOB 3: DUCK makes it pump!', tip: 'The kick pushes the chords down.', do: [{ t: 'hold', id: 'FX', n: 1 }, { t: 'turn', id: 'K3', dir: 'cw', n: 2 }], screen: S.fx(), expect: { turn: 'K3', dir: 'cw', knob: 'duck' } },
            { icon: '🔐', say: 'Hands-free trick: hold FX + tap HOME.', tip: 'FX stays open. Any button closes it.', do: [{ t: 'hold', id: 'FX', n: 1 }, { t: 'tap', id: 'HOME', n: 2 }], screen: { title: 'FX · LOCK', color: '#ff5fd2', big: 'LOCK', sub: 'BOTH HANDS FREE' }, expect: { combo: { hold: 'FX', key: 'HOME' } } }
          ]
        }
      ]
    },
    {
      id: 'L5', name: 'The Glue Challenge', icon: '🏆', color: '#ffd23f', track: 3,
      blurb: 'Your own 4-track mini-song',
      missions: [
        {
          id: 'm5-1', title: 'Breakbeat at 130', icon: '🥁', mins: 5, device: { track: 4, keys: 'drum', bpm: 130 }, goal: P.breakbeat,
          steps: [
            { icon: '⏱️', say: 'Tap HOME. Turn SELECT to 130.', tip: 'SELECT is the tempo knob on HOME.', do: [{ t: 'tap', id: 'HOME', n: 1 }, { t: 'turn', id: 'SELECT', dir: 'cw', n: 2 }], screen: S.tempo, expect: { turn: 'SELECT', dir: 'cw' } },
            { icon: '🧱', say: 'On Track 4, tap SEQ for the drum grid.', tip: 'Keys = the 16 steps now.', do: [{ t: 'tap', id: 'SEQ' }], screen: S.grid('KICK'), expect: { btn: 'SEQ' } },
            { icon: '💥', say: 'Kick: tap steps 1 and 11.', tip: 'KNOB 1 picks the sound: KICK.', do: [{ t: 'tap', id: 'w0', n: 1 }, { t: 'tap', id: 'w10', n: 2 }], screen: S.grid('KICK', [0, 10]), expect: { keys: ['w0', 'w10'] }, device: { keys: 'steps' }, practice: true },
            { icon: '👏', say: 'KNOB 1 to SNARE. Tap steps 5 and 13.', do: [{ t: 'turn', id: 'K1', dir: 'cw', n: 1 }, { t: 'tap', id: 'w4', n: 2 }, { t: 'tap', id: 'w12', n: 3 }], screen: S.grid('SNARE', [4, 12]), expect: { keys: ['w4', 'w12'] }, device: { keys: 'steps' }, practice: true },
            { icon: '✨', say: 'KNOB 1 to HAT. Tap every odd step.', tip: '1 · 3 · 5 · 7 · 9 · 11 · 13 · 15', do: [{ t: 'turn', id: 'K1', dir: 'cw', n: 1 }, { t: 'look', id: 'w0' }, { t: 'look', id: 'w2' }, { t: 'look', id: 'w4' }, { t: 'look', id: 'w6' }, { t: 'look', id: 'w8' }, { t: 'look', id: 'w10' }, { t: 'look', id: 'w12' }, { t: 'look', id: 'w14' }], screen: S.grid('HAT', [0, 2, 4, 6, 8, 10, 12, 14]), expect: { keys: ['w0', 'w2', 'w4', 'w6', 'w8', 'w10', 'w12', 'w14'] }, device: { keys: 'steps' }, practice: true }
          ]
        },
        {
          id: 'm5-2', title: 'Long Dreamy Chords', icon: '☁️', mins: 5, device: { track: 2, keys: 'chord', scale: 'Em', bpm: 130 }, goal: P.glueLong,
          steps: [
            { icon: '🎛️', say: 'Track 1. Tap REC (stopped) for the REC screen.', do: [{ t: 'turn', id: 'ALGORITHM', dir: 'ccw', n: 1 }, { t: 'tap', id: 'REC', n: 2 }], screen: { track: 1, title: 'BASS', badge: 'READY', big: 'REC', sub: 'SETUP', dials: ['MODE', 'BARS', 'START', 'QUANT'] }, expect: { btn: 'REC' } },
            { icon: '📏', say: 'Turn KNOB 2 to 4 BARS.', tip: 'Longer loops sound more like Glue.', do: [{ t: 'turn', id: 'K2', dir: 'cw' }], screen: { track: 1, title: 'BASS', badge: 'READY', big: '4 BARS', sub: 'LENGTH', dials: ['TEMPO', '4 BAR', 'COUNT', 'QUANT'] }, expect: { turn: 'K2', dir: 'cw' } },
            { icon: '🎸', say: 'Play E · D · B · C — one per bar.', tip: 'Count 1-2-3-4 between each note.', do: [{ t: 'tap', id: 'w6', n: 1 }, { t: 'tap', id: 'w5', n: 2 }, { t: 'tap', id: 'w3', n: 3 }, { t: 'tap', id: 'w4', n: 4 }], screen: S.recording(1), device: { track: 1, keys: 'note', octave: -1 }, expect: { keys: ['w6', 'w5', 'w3', 'w4'] }, practice: true },
            { icon: '🌈', say: 'Now Track 2: same with long chords.', tip: 'Hold each chord for a whole bar.', do: [{ t: 'turn', id: 'ALGORITHM', dir: 'cw', n: 1 }, { t: 'tap', id: 'w4', n: 2 }, { t: 'tap', id: 'w10', n: 3 }, { t: 'tap', id: 'w8', n: 4 }, { t: 'tap', id: 'w9', n: 5 }], screen: S.recording(2), expect: { keys: ['w4', 'w10', 'w8', 'w9'] }, practice: true }
          ]
        },
        {
          id: 'm5-3', title: 'Save the Verse (A)', icon: '💾', mins: 3, device: { track: 4, keys: 'drum', bpm: 130 }, goal: P.glueLong,
          steps: [
            { icon: '✋', say: 'Hold SAVE…', tip: 'SAVE has song powers when held.', do: [{ t: 'hold', id: 'SAVE' }], screen: S.save([]), expect: { btn: 'SAVE' } },
            { icon: '💾', say: '…and tap key 5. Saved as A!', tip: 'A = your verse.', do: [{ t: 'hold', id: 'SAVE', n: 1 }, { t: 'tap', id: 'w4', n: 2 }], screen: S.save([4]), expect: { combo: { hold: 'SAVE', key: 'w4' } } },
            { icon: '🔒', say: 'A is safe. Now we can add more!', screen: S.sections('A'), do: [{ t: 'look', id: 'SCREEN' }] }
          ]
        },
        {
          id: 'm5-4', title: 'Sparkle Arp (Track 3)', icon: '✨', mins: 5, device: { track: 3, keys: 'note', scale: 'Em', arp: true, bpm: 130 }, goal: P.glueFull,
          steps: [
            { icon: '🎛️', say: 'Turn ALGORITHM to Track 3.', tip: 'Track 3 is yellow.', do: [{ t: 'turn', id: 'ALGORITHM', dir: 'cw' }], screen: { track: 3, title: 'LEAD', big: 'KALIMBA', sub: 'TRY A PLUCK OR BELL' }, expect: { turn: 'ALGORITHM', dir: 'cw' } },
            { icon: '🔁', say: 'Tap ARP. Turn KNOB 1 to UP.', do: [{ t: 'tap', id: 'ARP', n: 1 }, { t: 'turn', id: 'K1', dir: 'cw', n: 2 }], screen: S.arp('UP'), expect: { turn: 'K1', dir: 'cw' } },
            { icon: '✨', say: 'Hold E + G + B together!', tip: 'Three fingers. It sparkles by itself.', do: [{ t: 'hold', id: 'w6', n: 1 }, { t: 'hold', id: 'w8', n: 2 }, { t: 'hold', id: 'w10', n: 3 }], screen: S.arp('UP'), expect: { chord: ['w6', 'w8', 'w10'] }, practice: true },
            { icon: '🔴', say: 'PLAY, REC, hold E+G+B for a bar. REC!', do: [{ t: 'tap', id: 'PLAY', n: 1 }, { t: 'tap', id: 'REC', n: 2 }, { t: 'hold', id: 'w6', n: 3 }, { t: 'hold', id: 'w8' }, { t: 'hold', id: 'w10' }], screen: S.recording(3), expect: { chord: ['w6', 'w8', 'w10'] }, practice: true }
          ]
        },
        {
          id: 'm5-5', title: 'Verse → The Drop!', icon: '🚀', mins: 5, device: { track: 4, keys: 'fx', bpm: 130, loop: 'glueDrop' }, goal: P.glueDrop,
          steps: [
            { icon: '💾', say: 'Hold SAVE + tap key 6. Saved as B!', tip: 'B = the drop, with the sparkle.', do: [{ t: 'hold', id: 'SAVE', n: 1 }, { t: 'tap', id: 'w5', n: 2 }], screen: S.save([5]), expect: { combo: { hold: 'SAVE', key: 'w5' } } },
            { icon: '🅰️', say: 'Hold SAVE + key 1: play the verse.', tip: 'It switches on the next bar.', do: [{ t: 'hold', id: 'SAVE', n: 1 }, { t: 'tap', id: 'w0', n: 2 }], screen: S.sections('A'), expect: { combo: { hold: 'SAVE', key: 'w0' } } },
            { icon: '🅱️', say: 'Hold SAVE + key 2: THE DROP!', do: [{ t: 'hold', id: 'SAVE', n: 1 }, { t: 'tap', id: 'w1', n: 2 }], screen: S.sections('B'), expect: { combo: { hold: 'SAVE', key: 'w1' } } },
            { icon: '📼', say: 'Big finish: hold FX + key 7.', tip: 'Tape stop… and bow! 🙇', do: [{ t: 'hold', id: 'FX', n: 1 }, { t: 'hold', id: 'w6', n: 2 }], screen: S.fx([6]), expect: { combo: { hold: 'FX', key: 'w6' } }, device: { startLoop: true } }
          ]
        }
      ]
    }
  ];
  NS.LEVELS = LEVELS;
  NS.allMissions = () => LEVELS.reduce((a, L) => a.concat(L.missions.map((m) => Object.assign({ level: L }, m))), []);

  /* =====================================================================
   *  CHEAT SHEET — what keys & knobs do while a SLOOP layer button is HELD
   * ===================================================================== */
  NS.LAYERS = {
    FX: {
      name: 'FX', nick: 'Punch', icon: '💫', color: '#ff5fd2',
      what: 'Hold FX, then hold a key: an effect on the whole song.',
      keys: ['LOOP 1/4', 'LOOP 1/8', 'LOOP 1/16', 'LOOP 1/32', 'STUTTER', 'REVERSE', 'TAPE STOP', 'HALF SPEED',
             'LP SWEEP', 'HP SWEEP', 'PHONE', 'BIT CRUSH', 'ALIAS', 'GATE', 'ECHO', 'WOBBLE'],
      black: ['KILL LOW', 'KILL MID', 'KILL HIGH', 'REWIND', 'OCT UP', 'FLANGER', 'AUTO-PAN', 'FREEZE', 'LOOP 8T', 'MONO', 'FADE OUT'],
      knobs: ['DJ FILTER', 'DUST', 'DUCK', 'TRACK FILTER'],
      tap: 'Tap FX: effect pages'
    },
    SEL: {
      name: 'SEL', nick: 'Key', icon: '🔑', color: '#7fd1ff',
      what: 'Hold SEL, tap a key: that’s your song’s key.',
      keys: ['F', 'G', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'A', 'B', 'C', 'D', 'E', 'F', 'G'],
      knobs: ['CHORD', 'SCALE', 'KEYS', 'TRANSPOSE'],
      tap: 'Tap SEL: key & chord pages'
    },
    EDIT: {
      name: 'EDIT', nick: 'Erase', icon: '🧽', color: '#ff6b6b',
      what: 'Hold EDIT + a key: erase that sound. EDIT + OCT− = UNDO.',
      keys: Array(16).fill('ERASE'),
      black: Array(11).fill('MUTE MODE'),
      knobs: ['SHIFT', 'LENGTH', 'TRANSPOSE', '—'],
      tap: 'Tap EDIT: edit pages (drums: grid)'
    },
    ARP: {
      name: 'ARP', nick: 'Roll', icon: '🔁', color: '#ffd23f',
      what: 'Hold ARP + a key: the note repeats fast (drum rolls!).',
      keys: Array(16).fill('ROLL'),
      knobs: ['RATE', '—', '—', '—'],
      tap: 'Tap ARP: arpeggiator (MODE, RATE, OCT, GATE)'
    },
    SEQ: {
      name: 'SEQ', nick: 'Steps', icon: '🧱', color: '#3ddc84',
      what: 'Hold SEQ: the 16 keys are the 16 steps. Tap to add or remove.',
      keys: Array.from({ length: 16 }, (_, i) => 'STEP ' + (i + 1)),
      knobs: ['SOUND', 'DIV', 'SWING', 'LENGTH'],
      tap: 'Tap SEQ: step pages (drums: grid)'
    },
    GLO: {
      name: 'GLO', nick: 'Mix', icon: '🎚️', color: '#a98bff',
      what: 'Hold GLO: mute, solo, fills and tap tempo.',
      keys: ['MUTE 1', 'MUTE 2', 'MUTE 3', 'MUTE 4', 'SOLO 1', 'SOLO 2', 'SOLO 3', 'SOLO 4', 'FILL', 'FILL BAR', '', '', '', '', '', 'TAP TEMPO'],
      knobs: ['LEVEL T1', 'LEVEL T2', 'LEVEL T3', 'LEVEL T4'],
      tap: 'Tap GLO: global pages'
    },
    SAVE: {
      name: 'SAVE', nick: 'Song', icon: '💾', color: '#c9a2ff',
      what: 'Hold SAVE: play and save song sections A–D.',
      keys: ['PLAY A', 'PLAY B', 'PLAY C', 'PLAY D', 'SAVE A', 'SAVE B', 'SAVE C', 'SAVE D', '', '', '', '', 'LOOP/SONG', 'SONG REC', '', 'CHAIN'],
      knobs: ['—', '—', '—', '—'],
      tap: 'Tap SAVE: song / save pages'
    }
  };
})(window.SynthLab = window.SynthLab || {});
