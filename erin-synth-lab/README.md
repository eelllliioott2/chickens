# Erin's Synth Lab 🎛️

A touch-friendly, fully offline learning companion for the **M-VAVE FM-1** running the
**SLOOP** groovebox firmware ([isod89/sloop-fm1](https://github.com/isod89/sloop-fm1)).
Built for an 8-year-old beginner: 18 short missions that end in a *Glue*-style
130 BPM E-minor track (Bicep).

No build step, no CDN, no fonts to download. Plain HTML + CSS + JavaScript.

## Run it

- **Quickest:** open `index.html` in Chrome or Silk. It works straight from `file://`.
- **On the Kindle Fire:** copy the whole `erin-synth-lab/` folder to the tablet and open
  `index.html`, or serve it from any static host. Over http(s) a small service worker
  (`sw.js`) caches it so it keeps working offline.
- Turn the tablet **landscape**. The layout is tuned for 1024×600 and 1280×800 and doesn't scroll.

## Two ways to play

| Mode | What happens |
| --- | --- |
| 📱 **Companion** (default) | Erin follows the animated FM-1 and presses the real buttons, then taps **Got it! Next**. She can also tap the on-screen keys to practise. Practice steps tick themselves off. |
| 🔌 **USB-MIDI** | Uses the Web MIDI API with an FM-1 plugged in through a USB-C OTG cable. Her key presses light up on screen and finish the playing steps automatically. If the browser has no Web MIDI, a friendly message appears and the app stays in Companion. |

**For USB-MIDI on the FM-1, set:** `GLO` → `SYSTEM` → **OUT = KEYS**. SLOOP then sends
each track on its own channel (CH1–3 synths, CH4 drums with General MIDI drum notes).
Silk may not support Web MIDI. Chrome on Android does.

Buttons don't send MIDI, so steps like "Hold FX + key 3" always use **Got it! Next**.

## What's inside

```
index.html            page shell (top bar, map, studio, overlays)
css/app.css           all styling, including the FM-1 guide animations
js/audio.js           Web Audio engine: 16-sound drum kit, FM bass, 7th-chord pads,
                      arp pluck, step sequencer, 27 punch-in FX, FILTER/DUST/DUCK
js/fm1.js             the SVG FM-1: 27 keys, 8 knobs, 14 buttons, mini screen,
                      TAP / HOLD / TURN guides, touch + drag input
js/lessons.js         ⭐ the curriculum, the "Hear the Goal" patterns and the cheat-sheet data
js/progress.js        localStorage: stars, streak, minutes, badges, export/import
js/midi.js            Web MIDI → the same events as screen taps (mappings at the top)
js/app.js             controller: map, lesson flow, sandbox, parent gate, celebrations
sw.js, manifest.webmanifest   optional offline cache and installable app details
```

## Editing lessons

Everything Erin sees is in **`js/lessons.js`**. A mission is a plain object:

```js
{ id: 'm1-2', title: 'Boom · Tss · Crack', icon: '🎵', mins: 4,
  device: { track: 4, keys: 'drum' },          // how on-screen keys sound
  goal: P.fourStep,                             // the "Hear the Goal" loop
  steps: [
    { icon: '🥁', say: 'Play 1 · 5 · 3 · 5 slowly.',
      do: [{ t: 'tap', id: 'w0', n: 1 }, { t: 'tap', id: 'w4', n: 2 }],   // guides
      screen: S.drumTiles([0, 2, 4]),                                     // FM-1 display
      expect: { keys: ['w0', 'w4', 'w2', 'w4'] },                         // auto-check
      practice: true }
  ] }
```

- Element ids: `w0`–`w15` are the white keys (F3–G5) and `b0`–`b10` are the black keys.
  Buttons are `FX SEL ENV LFO EDIT GLO HOME SAVE ARP SEQ PLAY REC OCTM OCTP`.
  Knobs are `MASTER SELECT PRESETS ALGORITHM K1–K4`.
- Guide types: `tap` (pulsing rings), `hold` (steady square and HOLD badge),
  `turn` (curved arrow, `dir: 'cw' | 'ccw'`), `look` (dashed outline).
- Expectations: `keys` (in order), `chord` (held together), `any: n`, `btn`,
  `turn`, `combo: {hold, key}`.
- Patterns: drums are step strings (`'x...x...'`, `X` = hard, `o` = ghost).
  Bass and arp are `[step, midi, length]`, and chords are `[step, [notes], length, keyToLight]`.
- Badges: add one to `BADGES` in `js/progress.js`.
- MIDI mappings: edit `GM_DRUMS`, `DRUM_CHANNELS` and `CC_TO_KNOB` in `js/midi.js`.

## Grown-up corner

Press and **hold ⚙️ for 2 seconds**. From there you can:

- rename the player
- set the app volume
- unlock all missions
- save or load a backup as a JSON file, or as text you copy and paste
- reset all progress

## Wrapping as an Android APK (Capacitor)

```bash
npm init -y && npm i @capacitor/core @capacitor/cli @capacitor/android
npx cap init "Synth Lab" com.example.synthlab --web-dir www
mkdir www && cp -r erin-synth-lab/* www/
npx cap add android && npx cap copy && npx cap open android
```

Lock the activity to landscape in `AndroidManifest.xml`.
Android WebView may not offer Web MIDI, and the app then falls back to Companion mode by itself.
It may also block file downloads, so use the backup text box, or add `@capacitor/filesystem`.
Look for the comment in `openParent()` in `app.js`.

## Accuracy notes

These mappings come from the SLOOP manual:

- the drum key order
- the punch-in FX list
- the SEL, EDIT, SAVE and GLO layers
- REC behaviour, undo/redo and the MIDI output

Preset names in the lessons ("808", "GLASS PAD", "KALIMBA") are suggestions. Kits and
sounds can differ between SLOOP versions, so the lessons say "try…" and the steps still
work with any choice. The sounds in the app are approximations, not the FM-1's real engines.
