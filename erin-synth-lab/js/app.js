/* =====================================================================
 * app.js — the app controller: views, lesson flow, sandbox, parent gate
 * ---------------------------------------------------------------------
 * Views:  MAP (levels, stats, badges)  ·  STUDIO (FM-1 + side panel)
 * The side panel shows either a LESSON (mission steps) or the CHEAT SHEET.
 *
 * All input — on-screen taps AND USB-MIDI notes — arrives through
 * FM1.onInput(ev) as {type:'key'|'btn'|'knob'|'knobtap', id, down, source}.
 * ===================================================================== */
(function (NS) {
  'use strict';

  const { Audio, FM1, Progress, MIDI, LEVELS, LAYERS, Music } = NS;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

  const TRACK_COL = FM1.TRACK_COL;
  const TRACK_NAME = { 1: 'Bass', 2: 'Chords', 3: 'Lead', 4: 'Drums' };

  /* ---------------- app state ---------------- */
  const st = {
    view: 'map',            // map | studio
    panel: null,            // lesson | sandbox
    mode: 'companion',      // companion | midi
    mission: null, stepIdx: 0,
    mistakes: 0, skipped: 0, solvedSteps: {},
    progressIdx: 0, anyCount: 0, turnAcc: 0, stepDone: false,
    heldBtns: new Set(), downKeys: new Set(),
    goalPlaying: false, loopPlaying: false,
    sandbox: { layer: null, track: 4 },
    lastInteract: Date.now()
  };

  /* =====================================================================
   *  BOOT
   * ===================================================================== */
  function boot() {
    Progress.load();
    Audio.setVolume(Progress.get().settings.volume);
    FM1.mount($('#fm1'));
    FM1.onInput(onInput);
    MIDI.onStatus(renderMidiPill);

    // Unlock audio on the first touch anywhere (browser rule)
    document.addEventListener('pointerdown', () => { Audio.unlock(); st.lastInteract = Date.now(); }, { capture: true });

    $('#homeBtn').onclick = showMap;
    $('#sandboxBtn').onclick = openSandbox;
    $$('.mode-toggle button').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
    wireParentGate();

    // Practice log: every 15 s of *active* use counts as a quarter minute.
    setInterval(() => {
      if (document.visibilityState !== 'visible' || st.view !== 'studio') return;
      if (Date.now() - st.lastInteract > 90000) return;
      Progress.addMinutes(0.25);
      toastBadges(Progress.checkBadges());
      renderMini();
    }, 15000);

    renderMini();
    showMap();

    // Offline cache when served over http(s) (ignored on file:// and inside Capacitor)
    if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  /* =====================================================================
   *  TOP BAR
   * ===================================================================== */
  function renderMini() {
    $('#streakMini').textContent = '🔥 ' + Progress.streak();
    $('#starsMini').textContent = '⭐ ' + Progress.totalStars();
  }

  function setMode(mode) {
    $$('.mode-toggle button').forEach((b) => { const on = b.dataset.mode === mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    st.mode = mode;
    if (mode === 'midi') {
      MIDI.start().then((ok) => {
        if (!ok) {
          toast(MIDI.status === 'unsupported'
            ? '🙂 This browser can’t hear USB-MIDI. No problem — Companion mode works great!'
            : '🙂 MIDI wasn’t allowed. Staying in Companion mode.');
          setTimeout(() => setMode('companion'), 50);
        } else {
          toastBadges(Progress.markMidi());
        }
      });
    } else {
      if (MIDI.status !== 'unsupported' && MIDI.status !== 'denied') MIDI.stop();
      renderMidiPill(MIDI.status);
    }
    if (st.panel === 'lesson') renderStep();
  }

  function renderMidiPill(status) {
    const pill = $('#midiPill');
    let txt, cls;
    if (st.mode === 'companion') {
      if (status === 'unsupported') { txt = '🚫 No USB-MIDI here · Companion'; cls = 'warn'; }
      else if (status === 'denied') { txt = '🙅 MIDI blocked · Companion'; cls = 'warn'; }
      else { txt = '📱 No cable needed'; cls = 'companion'; }
    } else if (status === 'connected') { txt = '✅ ' + shortName(MIDI.deviceName) + ' connected'; cls = 'ok'; }
    else if (status === 'waiting') { txt = '🔌 Plug in your FM-1…'; cls = 'wait'; }
    else { txt = '⏳ Starting MIDI…'; cls = 'wait'; }
    pill.textContent = txt;
    pill.className = 'pill pill-' + cls;
    if (st.panel === 'lesson') renderListenChip();
  }
  const shortName = (n) => (n || 'FM-1').replace(/\s*(MIDI|Port).*$/i, '').slice(0, 16) || 'FM-1';

  /* =====================================================================
   *  MAP VIEW
   * ===================================================================== */
  function showMap() {
    stopAllSound();
    st.view = 'map'; st.panel = null; st.mission = null;
    $('#viewMap').classList.add('on'); $('#viewStudio').classList.remove('on');
    $('#homeBtn').classList.remove('back');
    renderMap();
  }

  function isUnlocked(mission) {
    if (Progress.get().settings.unlockAll) return true;
    const all = NS.allMissions(), i = all.findIndex((m) => m.id === mission.id);
    return i === 0 || Progress.missionDone(all[i - 1].id);
  }

  function starsHTML(n, size) {
    return '<span class="stars ' + (size || '') + '" aria-label="' + n + ' of 3 stars">' +
      [1, 2, 3].map((i) => '<b class="' + (i <= n ? 'on' : 'off') + '">' + (i <= n ? '★' : '☆') + '</b>').join('') + '</span>';
  }

  function renderMap() {
    const wrap = $('#mapLevels');
    wrap.innerHTML = '';
    let nextUp = null;
    LEVELS.forEach((L, li) => {
      const done = L.missions.filter((m) => Progress.missionDone(m.id)).length;
      const col = h(`<div class="level" style="--lc:${L.color}">
        <div class="level-head"><span class="level-icon">${L.icon}</span>
          <div><div class="level-num">LEVEL ${li + 1}</div><div class="level-name">${L.name}</div></div></div>
        <div class="level-blurb">${L.blurb}</div>
        <div class="level-bar" aria-label="${done} of ${L.missions.length} done"><i style="width:${(100 * done) / L.missions.length}%"></i></div>
        <div class="nodes"></div></div>`);
      const nodes = $('.nodes', col);
      L.missions.forEach((m, mi) => {
        const unlocked = isUnlocked(m), isDone = Progress.missionDone(m.id);
        if (unlocked && !isDone && !nextUp) nextUp = m.id;
        const node = h(`<button class="node ${isDone ? 'done' : ''} ${unlocked ? '' : 'locked'}" ${unlocked ? '' : 'aria-disabled="true"'}>
          <span class="node-badge">${unlocked ? (isDone ? '✔' : m.icon) : '🔒'}</span>
          <span class="node-txt"><span class="node-title">${m.title}</span>
          ${isDone ? starsHTML(Progress.stars(m.id), 'sm') : `<span class="node-sub">${unlocked ? '⏱ ' + m.mins + ' min' : 'Locked'}</span>`}</span></button>`);
        node.dataset.id = m.id;
        node.onclick = () => { if (unlocked) openMission(m.id); else { node.classList.add('shake'); setTimeout(() => node.classList.remove('shake'), 500); toast('🔒 Finish the mission before this one first!'); } };
        nodes.appendChild(node);
      });
      wrap.appendChild(col);
    });
    if (nextUp) { const n = $(`.node[data-id="${nextUp}"]`, wrap); if (n) n.classList.add('next'); }
    renderMapSide(nextUp);
  }

  function renderMapSide(nextUp) {
    const side = $('#mapSide');
    const days = Progress.lastDays(7), maxMin = Math.max(10, ...days.map((d) => d.min));
    const total = Math.round(Progress.totalMinutes()), count = NS.allMissions().length;
    const data = Progress.get();
    side.innerHTML = `
      <div class="hello">Hi ${escapeHTML(data.name)}! 👋</div>
      ${nextUp ? '<button class="big-go" id="goNext">▶ Next mission</button>' : '<div class="all-done">🏆 You finished everything! Try the Cheat Sheet!</div>'}
      <div class="stat-row">
        <div class="stat"><b>${Progress.doneCount()}<small>/${count}</small></b><span>🎯 missions</span></div>
        <div class="stat"><b>${total}</b><span>⏱ minutes</span></div>
        <div class="stat"><b>${Progress.streak()}</b><span>🔥 days</span></div>
      </div>
      <div class="week" aria-label="Minutes practised this week">
        ${days.map((d) => `<div class="wk"><i style="height:${Math.max(4, (d.min / maxMin) * 100)}%" class="${d.min ? 'has' : ''}"></i><span>${d.label}</span></div>`).join('')}
      </div>
      <div class="badges-title">Sound Explorer badges</div>
      <div class="badges">${Progress.BADGES.map((b) => {
        const got = !!data.badges[b.id];
        return `<div class="badge ${got ? 'got' : ''}" title="${b.name}: ${b.how}"><span>${got ? b.icon : '🔒'}</span><small>${b.name}</small></div>`;
      }).join('')}</div>`;
    const go = $('#goNext', side);
    if (go) go.onclick = () => openMission(nextUp);
  }

  /* =====================================================================
   *  STUDIO helpers
   * ===================================================================== */
  function showStudio() {
    st.view = 'studio';
    $('#viewMap').classList.remove('on'); $('#viewStudio').classList.add('on');
    $('#homeBtn').classList.add('back');
  }
  function stopAllSound() {
    Audio.stop(); arpStop();
    st.goalPlaying = false; st.loopPlaying = false;
    FM1.clearLights();
    FM1.setButton('PLAY', false);
  }
  function resetKnobs(fxMission) {
    ['K1', 'K2', 'K3', 'K4', 'SELECT', 'PRESETS', 'ALGORITHM'].forEach((k) => FM1.setKnob(k, 0.5));
    if (fxMission) { FM1.setKnob('K2', 0); FM1.setKnob('K3', 0); }
    Audio.setKnob('filter', 0); Audio.setKnob('dust', 0); Audio.setKnob('duck', 0);
  }

  /** The device state for the current step (mission defaults + step overrides). */
  function device() {
    if (st.panel === 'sandbox') {
      const t = st.sandbox.track;
      return { track: t, keys: t === 4 ? 'drum' : t === 2 ? 'chord' : 'note', scale: 'Em', octave: t === 1 ? -1 : 0, arp: false, bpm: 120 };
    }
    if (!st.mission) return { track: 4, keys: 'drum' };
    const step = st.mission.steps[st.stepIdx] || {};
    return Object.assign({ octave: 0, bpm: 110 }, st.mission.device, step.device || {});
  }
  function applyKeyLabels() {
    const d = device();
    if (st.panel === 'sandbox' && st.sandbox.layer) {
      FM1.setKeyLabels(st.sandbox.layer === 'SEL' ? 'note' : 'fx');
      return;
    }
    if (d.keys === 'chord') FM1.setKeyLabels('note', NS.CHORD_KEY_LABELS);
    else if (d.keys === 'note') FM1.setKeyLabels('note');
    else FM1.setKeyLabels('drum');
  }

  /* =====================================================================
   *  LESSON PANEL
   * ===================================================================== */
  function openMission(id) {
    const m = NS.allMissions().find((x) => x.id === id);
    if (!m) return;
    stopAllSound();
    st.mission = m; st.stepIdx = 0; st.mistakes = 0; st.skipped = 0; st.solvedSteps = {};
    st.panel = 'lesson'; st.heldBtns.clear(); st.downKeys.clear();
    resetKnobs(m.device.keys === 'fx');
    showStudio();
    renderStep();
  }

  function renderStep() {
    const m = st.mission, step = m.steps[st.stepIdx], d = device();
    st.progressIdx = 0; st.anyCount = 0; st.turnAcc = 0; st.stepDone = false;
    MIDI.preferDrums = d.track === 4;

    const panel = $('#sidePanel');
    panel.className = 'panel lesson';
    panel.style.setProperty('--lc', m.level.color);
    panel.innerHTML = `
      <div class="lesson-head">
        <span class="lvl-chip" style="background:${m.level.color}">${m.level.icon} L${LEVELS.indexOf(m.level) + 1}</span>
        <span class="trk-chip" style="--tc:${TRACK_COL[d.track]}">T${d.track} · ${TRACK_NAME[d.track]}</span>
        <h2>${m.title}</h2>
      </div>
      <div class="dots">${m.steps.map((_, i) => `<i class="${i < st.stepIdx ? 'done' : i === st.stepIdx ? 'cur' : ''}">${i < st.stepIdx ? '✓' : i + 1}</i>`).join('')}</div>
      <div class="step-card" id="stepCard">
        <div class="step-icon">${step.icon || '🎵'}</div>
        <div class="step-say">${step.say}</div>
        ${step.tip ? `<div class="step-tip">💡 ${step.tip}</div>` : ''}
        <div class="chips" id="actionChips">${actionChips(step)}</div>
        <div class="expect" id="expectChips">${expectChips(step)}</div>
        <div id="listenChip"></div>
        <div class="step-ok" aria-hidden="true">🎉 Yes!</div>
      </div>
      <div class="lesson-btns">
        <button class="btn ghost" id="backBtn" ${st.stepIdx === 0 ? 'disabled' : ''} aria-label="Back">◀</button>
        <button class="btn goal ${st.goalPlaying ? 'playing' : ''}" id="goalBtn">${st.goalPlaying ? '⏹ Stop' : '🔊 Hear the Goal'}</button>
        <button class="btn next" id="nextBtn">${st.stepIdx === m.steps.length - 1 ? '🏁 Finish!' : '✔ Got it! Next'}</button>
      </div>`;
    $('#backBtn').onclick = () => { if (st.stepIdx > 0) { st.stepIdx--; renderStep(); } };
    $('#nextBtn').onclick = () => nextStep(false);
    $('#goalBtn').onclick = toggleGoal;
    renderListenChip();

    FM1.highlight(step.do || []);
    FM1.setScreen(step.screen || { track: d.track, title: TRACK_NAME[d.track].toUpperCase() });
    applyKeyLabels();
    ['FX', 'SEL', 'EDIT', 'SAVE', 'GLO', 'SEQ', 'ARP'].forEach((b) => FM1.setLatched(b, false));
    if (d.startLoop && !st.loopPlaying && !st.goalPlaying) startLoop();
  }

  function keyLabel(id, d) {
    if (/^[wb]\d+$/.test(id)) {
      const n = FM1.noteOfKey(id);
      if (d.keys === 'chord' && id[0] === 'w') return NS.CHORD_KEY_LABELS[id] + ' key';
      if (d.keys === 'note') return FM1.noteName(n);
      if (id[0] === 'w') return 'Key ' + (+id.slice(1) + 1);
      return 'black key';
    }
    return ({ OCTM: 'OCT−', OCTP: 'OCT+', K1: 'KNOB 1', K2: 'KNOB 2', K3: 'KNOB 3', K4: 'KNOB 4', SCREEN: 'the screen', PLAY: 'PLAY' })[id] || id;
  }
  function actionChips(step) {
    const d = device();
    const acts = (step.do || []).filter((a) => a.t !== 'look' && (a.n || (step.do || []).length <= 3));
    if (!acts.length) return '';
    return acts.map((a, i) => {
      const word = a.t === 'tap' ? '👆 TAP' : a.t === 'hold' ? '✋ HOLD' : a.dir === 'ccw' ? '↺ TURN LEFT' : '↻ TURN RIGHT';
      return (i ? '<span class="plus">+</span>' : '') + `<span class="act act-${a.t}"><em>${word}</em> ${keyLabel(a.id, d)}</span>`;
    }).join('');
  }
  function expectChips(step) {
    const e = step.expect;
    if (!e) return '';
    const d = device();
    if (e.keys && e.keys.length > 1) {
      return e.keys.map((k, i) => `<span class="ex" data-i="${i}">${shortKeyLabel(k, d)}</span>`).join('');
    }
    if (e.any) return `<span class="ex-count">🎹 <b id="anyCount">0</b> / ${e.any} notes</span>`;
    return '';
  }
  function shortKeyLabel(id, d) {
    if (d.keys === 'chord' && id[0] === 'w') return NS.CHORD_KEY_LABELS[id];
    if (d.keys === 'note') return FM1.noteName(FM1.noteOfKey(id));
    return id[0] === 'w' ? String(+id.slice(1) + 1) : '•';
  }
  function renderListenChip() {
    const el = $('#listenChip');
    if (!el || !st.mission) return;
    const e = st.mission.steps[st.stepIdx].expect || {};
    const midiHears = e.keys || e.chord || e.any;
    if (st.mode === 'midi' && MIDI.status === 'connected' && midiHears) el.innerHTML = '<span class="listen">👂 Listening to your FM-1…</span>';
    else if (st.mode === 'midi' && midiHears) el.innerHTML = '<span class="listen off">🔌 Plug in to auto-check — or tap Next</span>';
    else if (midiHears) el.innerHTML = '<span class="listen off">🖐 Practise on the screen keys, or play on your FM-1 and tap Next</span>';
    else el.innerHTML = '';
  }

  function nextStep(auto) {
    const m = st.mission, step = m.steps[st.stepIdx];
    if (!auto && step.practice && !st.solvedSteps[st.stepIdx]) st.skipped++;
    if (st.stepIdx < m.steps.length - 1) { st.stepIdx++; renderStep(); }
    else finishMission();
  }

  /** A step's expectation was met: celebrate a little and move on. */
  function stepSuccess() {
    if (st.stepDone) return;
    st.stepDone = true; st.solvedSteps[st.stepIdx] = true;
    const card = $('#stepCard');
    if (card) card.classList.add('ok');
    Audio.cheer();
    setTimeout(() => { if (st.panel === 'lesson' && st.stepDone) nextStep(true); }, 1100);
  }
  function stepMistake(id) {
    st.mistakes++;
    const card = $('#stepCard');
    if (card) { card.classList.remove('nope'); void card.offsetWidth; card.classList.add('nope'); }
    FM1.lightKey(id, '#ff3355', 350);
  }

  function checkExpect(ev) {
    if (st.panel !== 'lesson' || st.stepDone) return;
    const step = st.mission.steps[st.stepIdx], e = step.expect;
    if (!e) return;
    const isKey = ev.type === 'key' && ev.down;
    const d = device();

    if (e.keys && isKey) {
      if (d.keys === 'steps') { // drum grid: any order
        const left = e.keys.filter((k, i) => !$(`.ex[data-i="${i}"].hit`));
        const i = e.keys.indexOf(ev.id);
        if (i >= 0 && left.includes(ev.id)) { markChip(i); if (left.length === 1 || e.keys.length === 1) stepSuccess(); }
        else if (i < 0) stepMistake(ev.id);
        return;
      }
      if (ev.id === e.keys[st.progressIdx]) {
        markChip(st.progressIdx); st.progressIdx++;
        if (st.progressIdx >= e.keys.length) stepSuccess();
      } else if (ev.id === e.keys[0] && e.keys.length > 1) { // restarting is fine, not a mistake
        $$('.ex').forEach((c) => c.classList.remove('hit')); st.progressIdx = 1; markChip(0);
      } else stepMistake(ev.id);
    }
    if (e.any && isKey) {
      st.anyCount++;
      const c = $('#anyCount'); if (c) c.textContent = Math.min(st.anyCount, e.any);
      if (st.anyCount >= e.any) stepSuccess();
    }
    if (e.chord && isKey) {
      if (e.chord.every((k) => st.downKeys.has(k))) stepSuccess();
      else if (!e.chord.includes(ev.id)) stepMistake(ev.id);
    }
    if (e.btn && ev.type === 'btn' && ev.down && ev.id === e.btn && !e.combo) stepSuccess();
    if (e.turn && ev.type === 'knob' && ev.id === e.turn) {
      const sign = e.dir === 'ccw' ? -1 : 1;
      st.turnAcc += ev.delta * sign;
      if (st.turnAcc > 0.14) stepSuccess();
    }
    if (e.combo && ev.down && (ev.type === 'key' || ev.type === 'btn')) {
      const c = e.combo;
      if (ev.id === c.hold) return;
      if (st.heldBtns.has(c.hold) && (c.key === '*' ? ev.type === 'key' : ev.id === c.key)) {
        // a held punch-in effect should be heard for a moment before we move on
        if (c.hold === 'FX') setTimeout(stepSuccess, 700); else stepSuccess();
      }
    }
  }
  function markChip(i) { const c = $(`.ex[data-i="${i}"]`); if (c) c.classList.add('hit'); }

  /* ---------- Hear the Goal ---------- */
  function toggleGoal() {
    if (st.goalPlaying) { stopAllSound(); renderGoalBtn(); return; }
    stopAllSound();
    Audio.unlock();
    st.goalPlaying = true;
    Audio.play(st.mission.goal, visualStep);
    renderGoalBtn();
  }
  function renderGoalBtn() {
    const b = $('#goalBtn');
    if (b) { b.textContent = st.goalPlaying ? '⏹ Stop' : '🔊 Hear the Goal'; b.classList.toggle('playing', st.goalPlaying); }
  }
  /** Light keys in time with the preview so she SEES the pattern too. */
  function visualStep(info) {
    if (info.fx !== undefined) { showFx(info.fx); return; }
    (info.lit || []).forEach((l) => {
      if (l.inst === 'drum') FM1.lightKey(l.key, TRACK_COL[4], 160);
      if (l.inst === 'bass') { const k = FM1.keyForPitch(l.midi); if (k) FM1.lightKey(k, TRACK_COL[1], Math.min(400, l.dur * 900)); }
      if (l.inst === 'pad' && l.key) FM1.lightKey(l.key, TRACK_COL[2], Math.min(600, l.dur * 900));
      if (l.inst === 'pluck') { const k = FM1.keyForPitch(l.midi); if (k) FM1.lightKey(k, TRACK_COL[3], 120); }
    });
  }
  function showFx(name) {
    const t = $('#fxToast');
    if (!name) { t.classList.remove('on'); return; }
    t.textContent = '💫 ' + (Audio.FX_LABELS[name] || name);
    t.classList.add('on');
  }

  /* ---------- the background loop (PLAY on screen) ---------- */
  function loopPattern() {
    const d = device();
    if (st.panel === 'sandbox') return NS.PATTERNS.glueFull;
    return NS.PATTERNS[d.loop] || st.mission.goal;
  }
  function startLoop() {
    Audio.unlock();
    if (!Audio.isReady()) return;
    Audio.stop(); st.goalPlaying = false; renderGoalBtn();
    st.loopPlaying = true;
    Audio.play(loopPattern(), visualStep);
    FM1.setButton('PLAY', true);
  }
  function toggleLoop() {
    if (st.loopPlaying || st.goalPlaying) stopAllSound(); else startLoop();
    renderGoalBtn();
  }

  /* =====================================================================
   *  INPUT — on-screen keys/buttons/knobs and USB-MIDI notes
   * ===================================================================== */
  function onInput(ev) {
    st.lastInteract = Date.now();
    if (st.view !== 'studio') return;
    if (ev.source === 'midi' && st.mode !== 'midi') return;

    if (ev.type === 'btn') {
      if (ev.down) st.heldBtns.add(ev.id); else st.heldBtns.delete(ev.id);
      if (ev.down) onButton(ev.id);
    }
    if (ev.type === 'key') {
      if (ev.down) st.downKeys.add(ev.id); else st.downKeys.delete(ev.id);
      if (ev.source === 'screen') playKey(ev.id, ev.down);
      else if (ev.down) FM1.lightKey(ev.id, TRACK_COL[device().track], 220);
    }
    if (ev.type === 'knob') onKnob(ev);
    if (st.panel === 'lesson') checkExpect(ev);
  }

  function layerHeld(name) {
    return st.heldBtns.has(name) || (st.panel === 'sandbox' && st.sandbox.layer === name);
  }

  function onButton(id) {
    if (id === 'PLAY') toggleLoop();
    if (id === 'REC') FM1.setScreen(Object.assign({}, (st.mission && st.mission.steps[st.stepIdx].screen) || {}, { badge: 'REC' }));
    if (st.panel === 'sandbox') {
      if (LAYERS[id]) selectLayer(st.sandbox.layer === id ? null : id);
      if (id === 'HOME') selectLayer(null);
    }
  }

  function onKnob(ev) {
    const fxOn = layerHeld('FX') || (st.panel === 'lesson' && (st.mission.steps[st.stepIdx].expect || {}).knob);
    if (fxOn && ev.id === 'K1') { Audio.setKnob('filter', (ev.value - 0.5) * 2); showKnobToast('DJ FILTER', ev.value < 0.46 ? '🌊 low-pass' : ev.value > 0.54 ? '📻 high-pass' : '🎯 off'); }
    if (fxOn && ev.id === 'K2') { Audio.setKnob('dust', ev.value); showKnobToast('DUST', Math.round(ev.value * 100) + '%'); }
    if (fxOn && ev.id === 'K3') { Audio.setKnob('duck', ev.value); showKnobToast('DUCK', Math.round(ev.value * 100) + '%'); }
    if (ev.id === 'MASTER') Audio.setVolume(Progress.get().settings.volume * ev.value * 1.4);
    if (st.panel === 'sandbox' && ev.id === 'ALGORITHM') {
      const t = Math.min(4, Math.floor(ev.value * 4) + 1);
      if (t !== st.sandbox.track) { st.sandbox.track = t; renderSandbox(); }
    }
  }
  let knobToastT;
  function showKnobToast(name, val) {
    const t = $('#fxToast');
    t.textContent = '🎛️ ' + name + ' · ' + val; t.classList.add('on');
    clearTimeout(knobToastT); knobToastT = setTimeout(() => t.classList.remove('on'), 900);
  }

  /** Make a sound for an on-screen key, the way the real FM-1 would in this state. */
  const whiteLeftOf = (id) => { const n = FM1.noteOfKey(id); return FM1.keyOfNote(n - 1); };
  function playKey(id, down) {
    const d = device();
    Audio.unlock();
    const col = TRACK_COL[d.track];

    // Punch-in FX while FX is held
    if (layerHeld('FX')) {
      if (down) {
        if (!st.loopPlaying && !st.goalPlaying) startLoop();
        const i = +id.slice(1), name = id[0] === 'w' ? Audio.FX_WHITE[i] : Audio.FX_BLACK[i];
        Audio.fxOn(name, true); showFx(name);
        FM1.lightKey(id, '#ff5fd2');
      } else { Audio.fxOff(); showFx(null); FM1.lightKey(id, null); }
      return;
    }
    if (!down) {
      FM1.lightKey(id, null);
      if (d.arp && d.track === 3) arpRelease(id);
      return;
    }
    FM1.lightKey(id, col);
    const sandboxLayer = st.panel === 'sandbox' && st.sandbox.layer;
    if (sandboxLayer && sandboxLayer !== 'SEL') { flashSandboxTile(id); if (sandboxLayer !== 'ARP') return; }

    if (d.keys === 'drum' || d.keys === 'fx' || d.keys === 'steps') {
      let wid = id[0] === 'w' ? id : whiteLeftOf(id);
      let idx = +wid.slice(1);
      if (d.keys === 'steps') { const s = (st.mission.steps[st.stepIdx].screen || {}).dials || []; idx = { KICK: 0, SNARE: 2, HAT: 4 }[s[0]] || 0; }
      const vel = st.heldBtns.has('OCTP') ? 1.25 : st.heldBtns.has('OCTM') ? 0.4 : 0.95;
      Audio.drum(idx, 0, vel);
      return;
    }
    if (d.keys === 'chord') {
      const wid = id[0] === 'w' ? id : whiteLeftOf(id);
      Audio.pad(Music.chordNotes(+wid.slice(1)), 0, 1.1);
      return;
    }
    // note mode
    let midi = FM1.noteOfKey(id) + 12 * (d.octave || 0);
    if (d.scale === 'Em') midi = Music.snapToEMinor(midi);
    if (d.track === 1) Audio.bass(midi, 0, 0.45);
    else if (d.track === 2) Audio.pad([midi, midi + 7], 0, 0.9);
    else if (d.arp) arpPress(id, midi);
    else Audio.pluck(midi, 0, 0.3);
  }

  /* ---------- a tiny arpeggiator for on-screen practice (Track 3) ---------- */
  const arp = { notes: [], timer: null, i: 0 };
  function arpPress(id, midi) {
    arp.notes.push({ id, midi: midi + 12 });
    arp.notes.sort((a, b) => a.midi - b.midi);
    if (!arp.timer) {
      const ms = 60000 / (device().bpm || 120) / 4;
      arp.i = 0;
      const tick = () => {
        if (!arp.notes.length) return arpStop();
        const n = arp.notes[arp.i++ % arp.notes.length];
        Audio.pluck(n.midi, 0, 0.16);
        FM1.lightKey(n.id, '#fff4a8', ms * 0.8);
        setTimeout(() => FM1.lightKey(n.id, st.downKeys.has(n.id) ? TRACK_COL[3] : null), ms * 0.85);
      };
      tick(); arp.timer = setInterval(tick, ms);
    }
  }
  function arpRelease(id) { arp.notes = arp.notes.filter((n) => n.id !== id); if (!arp.notes.length) arpStop(); }
  function arpStop() { clearInterval(arp.timer); arp.timer = null; arp.notes = []; }

  /* =====================================================================
   *  CELEBRATION
   * ===================================================================== */
  function finishMission() {
    const m = st.mission;
    const practice = m.steps.filter((s) => s.practice).length;
    let stars = 3;
    if (st.mistakes >= 3) stars = 2;
    if (st.mistakes >= 7) stars = 1;
    if (st.skipped > 0) stars = Math.min(stars, 2);
    if (practice && st.skipped >= Math.ceil(practice / 2)) stars = 1;
    const badges = Progress.completeMission(m.id, stars);
    renderMini();
    stopAllSound();
    FM1.highlight([]);

    const all = NS.allMissions(), i = all.findIndex((x) => x.id === m.id), next = all[i + 1];
    const words = ['', 'You did it! 🎉', 'Awesome work! 🎶', 'PERFECT! 🤩'][stars];
    const ov = $('#celebrate');
    ov.innerHTML = `<div class="cele-card" role="dialog" aria-label="Mission complete">
      <div class="cele-icon">${m.icon}</div>
      <div class="cele-title">Mission complete!</div>
      <div class="cele-name">${m.title}</div>
      <div class="cele-stars">${starsHTML(stars, 'xl')}</div>
      <div class="cele-words">${words}</div>
      ${badges.map((b) => `<div class="cele-badge"><span>${b.icon}</span> New badge: <b>${b.name}</b></div>`).join('')}
      <div class="cele-btns">
        <button class="btn ghost" id="celeAgain">🔁 Again</button>
        <button class="btn ghost" id="celeMap">🗺️ Map</button>
        ${next ? '<button class="btn next" id="celeNext">➡️ Next mission</button>' : ''}
      </div></div>`;
    ov.hidden = false;
    confetti();
    Audio.cheer(); setTimeout(Audio.cheer, 350);
    $('#celeAgain').onclick = () => { ov.hidden = true; openMission(m.id); };
    $('#celeMap').onclick = () => { ov.hidden = true; showMap(); };
    if (next) $('#celeNext').onclick = () => { ov.hidden = true; openMission(next.id); };
  }

  function confetti() {
    const box = $('#confetti');
    box.innerHTML = '';
    const shapes = ['★', '●', '▲', '♪', '■', '♫'];
    const cols = ['#ff8a3d', '#3da5ff', '#3ddc84', '#ffd23f', '#ff5fd2', '#ffffff'];
    for (let i = 0; i < 70; i++) {
      const s = document.createElement('i');
      s.textContent = shapes[i % shapes.length];
      s.style.left = Math.random() * 100 + '%';
      s.style.color = cols[i % cols.length];
      s.style.animationDelay = Math.random() * 0.6 + 's';
      s.style.animationDuration = 1.8 + Math.random() * 1.4 + 's';
      s.style.fontSize = 14 + Math.random() * 22 + 'px';
      box.appendChild(s);
    }
    setTimeout(() => (box.innerHTML = ''), 3800);
  }

  /* =====================================================================
   *  CHEAT SHEET / SANDBOX
   * ===================================================================== */
  function openSandbox() {
    stopAllSound();
    st.panel = 'sandbox'; st.mission = null; st.heldBtns.clear();
    st.sandbox.layer = null;
    resetKnobs(true);
    FM1.setKnob('ALGORITHM', (st.sandbox.track - 0.5) / 4);
    showStudio();
    renderSandbox();
  }
  function selectLayer(layer) {
    st.sandbox.layer = layer;
    if (layer) toastBadges(Progress.explore(layer));
    if (layer !== 'FX') { Audio.fxOff(); showFx(null); }
    renderSandbox();
  }

  function renderSandbox() {
    const L = st.sandbox.layer ? LAYERS[st.sandbox.layer] : null, t = st.sandbox.track;
    const explored = Progress.get().explored;
    MIDI.preferDrums = t === 4;
    const panel = $('#sidePanel');
    panel.className = 'panel sandbox';
    panel.style.setProperty('--lc', L ? L.color : '#9b7bff');
    panel.innerHTML = `
      <h2>🧭 Cheat Sheet</h2>
      <div class="sb-hint">Tap a button to see what it does when you <b>✋ HOLD</b> it.</div>
      <div class="layer-btns">${Object.keys(LAYERS).map((k) => `<button class="layer-btn ${st.sandbox.layer === k ? 'on' : ''}" data-l="${k}" style="--c:${LAYERS[k].color}">
        <span class="lb-icon">${LAYERS[k].icon}</span><span class="lb-name">${k}</span><span class="lb-nick">${LAYERS[k].nick}</span>${explored[k] ? '<i class="seen">✓</i>' : ''}</button>`).join('')}</div>
      <div class="sb-row">
        <div class="tracks">${[1, 2, 3, 4].map((n) => `<button class="trk ${n === t ? 'on' : ''}" data-t="${n}" style="--tc:${TRACK_COL[n]}">T${n}<small>${TRACK_NAME[n]}</small></button>`).join('')}</div>
        <button class="btn goal sm ${st.loopPlaying ? 'playing' : ''}" id="sbLoop">${st.loopPlaying ? '⏹ Stop' : '▶ Loop'}</button>
      </div>
      <div class="layer-detail">${L ? layerDetail(L) : '<div class="sb-empty">👇 No button held: the keys play <b>Track ' + t + ' · ' + TRACK_NAME[t] + '</b>.<br>Turn <b>ALGORITHM</b> or tap T1–T4 to switch.</div>'}</div>`;
    $$('.layer-btn', panel).forEach((b) => (b.onclick = () => selectLayer(st.sandbox.layer === b.dataset.l ? null : b.dataset.l)));
    $$('.trk', panel).forEach((b) => (b.onclick = () => { st.sandbox.track = +b.dataset.t; FM1.setKnob('ALGORITHM', (st.sandbox.track - 0.5) / 4); renderSandbox(); }));
    $('#sbLoop').onclick = () => { toggleLoop(); renderSandbox(); };

    // the FM-1 drawing mirrors the selection
    Object.keys(LAYERS).forEach((k) => FM1.setLatched(k, st.sandbox.layer === k));
    FM1.highlight(L ? [{ t: 'hold', id: st.sandbox.layer }] : [{ t: 'turn', id: 'ALGORITHM', dir: 'cw', label: '🎛️ TRACK' }]);
    applyKeyLabels();
    if (L) FM1.setScreen({ title: L.name + ' · ' + L.nick.toUpperCase(), color: L.color, tiles: { labels: L.keys.map(shortTile), lit: [], color: L.color }, dials: L.knobs.map((k) => k.split(' ')[0].slice(0, 6)) });
    else FM1.setScreen({ track: t, title: TRACK_NAME[t].toUpperCase(), big: t === 4 ? '808' : t === 1 ? 'FM BASS' : t === 2 ? 'GLASS PAD' : 'KALIMBA', sub: 'TRACK ' + t });
  }
  const shortTile = (s) => (s || '').replace('LOOP ', '').replace('STEP ', '').replace(' SPEED', '').replace('SWEEP', 'SW').slice(0, 7);

  function layerDetail(L) {
    const tiles = L.keys.map((k, i) => `<div class="tile" data-i="${i}" style="--c:${L.color}"><b>${i + 1}</b><span>${k || '—'}</span></div>`).join('');
    const black = L.black ? `<div class="black-row">${L.black.map((k) => `<span>${k}</span>`).join('')}</div>` : '';
    return `<div class="ld-what">${L.icon} ${L.what}</div>
      <div class="tiles">${tiles}</div>${black}
      <div class="knob-row">${L.knobs.map((k, i) => `<div class="kn" style="--kc:${['#3da5ff', '#3ddc84', '#ffd23f', '#ff8a3d'][i]}"><i></i><b>K${i + 1}</b><span>${k}</span></div>`).join('')}</div>
      <div class="ld-tap">👆 ${L.tap}</div>`;
  }
  function flashSandboxTile(id) {
    if (id[0] !== 'w') return;
    const tile = $(`.tile[data-i="${id.slice(1)}"]`);
    if (tile) { tile.classList.add('hit'); setTimeout(() => tile.classList.remove('hit'), 300); }
  }

  /* =====================================================================
   *  PARENT GATE  (hold the ⚙️ button for 2 seconds)
   * ===================================================================== */
  function wireParentGate() {
    const btn = $('#parentBtn');
    let timer = null;
    const start = (e) => {
      e.preventDefault();
      btn.classList.add('holding');
      timer = setTimeout(() => { btn.classList.remove('holding'); openParent(); }, 2000);
    };
    const cancel = () => {
      if (timer && btn.classList.contains('holding')) toast('⚙️ Grown-ups: press and hold for 2 seconds');
      clearTimeout(timer); timer = null; btn.classList.remove('holding');
    };
    btn.addEventListener('pointerdown', start);
    btn.addEventListener('pointerup', cancel);
    btn.addEventListener('pointerleave', cancel);
    btn.addEventListener('pointercancel', cancel);
  }

  function openParent() {
    const data = Progress.get(), ov = $('#parentModal');
    ov.innerHTML = `<div class="parent-card" role="dialog" aria-label="Grown-up settings">
      <div class="pc-head"><h2>⚙️ Grown-up corner</h2><button class="btn ghost sm" id="pcClose">✕ Close</button></div>
      <div class="pc-grid">
        <section>
          <h3>Progress</h3>
          <p>${Progress.doneCount()} of ${NS.allMissions().length} missions · ${Progress.totalStars()} stars · ${Math.round(Progress.totalMinutes())} min practised · best streak ${data.streak.best || 0} days</p>
          <label class="row">Player name <input id="pcName" value="${escapeHTML(data.name)}" maxlength="16"></label>
          <label class="row">App volume <input id="pcVol" type="range" min="0" max="1" step="0.05" value="${data.settings.volume}"></label>
          <label class="row"><input id="pcUnlock" type="checkbox" ${data.settings.unlockAll ? 'checked' : ''}> Unlock all missions</label>
        </section>
        <section>
          <h3>Backup</h3>
          <div class="row-btns">
            <button class="btn ghost sm" id="pcExport">⬇️ Save backup file</button>
            <button class="btn ghost sm" id="pcImportBtn">⬆️ Load backup file</button>
            <input type="file" id="pcFile" accept="application/json,.json" hidden>
          </div>
          <textarea id="pcText" rows="5" placeholder="Backup text appears here (copy it somewhere safe), or paste a backup here and press Load text."></textarea>
          <div class="row-btns">
            <button class="btn ghost sm" id="pcShow">📋 Show backup text</button>
            <button class="btn ghost sm" id="pcLoadText">📥 Load text</button>
          </div>
          <h3>Danger zone</h3>
          <button class="btn danger sm" id="pcReset">🗑️ Reset all progress</button>
        </section>
      </div>
      <p class="pc-note">USB-MIDI needs Chrome-based browsers (and an OTG cable). On the FM-1 set GLO → SYSTEM → OUT to KEYS so it sends the notes you play.</p>
    </div>`;
    ov.hidden = false;
    const close = () => { ov.hidden = true; renderMini(); if (st.view === 'map') renderMap(); };
    $('#pcClose').onclick = close;
    ov.onclick = (e) => { if (e.target === ov) close(); };
    $('#pcName').onchange = (e) => { data.name = e.target.value.trim() || 'Erin'; Progress.save(); };
    $('#pcVol').oninput = (e) => { data.settings.volume = +e.target.value; Audio.setVolume(data.settings.volume); Progress.save(); };
    $('#pcUnlock').onchange = (e) => { data.settings.unlockAll = e.target.checked; Progress.save(); };
    $('#pcExport').onclick = () => {
      const json = Progress.exportJSON();
      $('#pcText').value = json;
      // Browsers download the file. Inside a Capacitor WebView downloads may be blocked —
      // the text box above is the fallback (or add @capacitor/filesystem + share here).
      try {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        a.download = 'synth-lab-backup-' + Progress.today() + '.json';
        document.body.appendChild(a); a.click(); a.remove();
        toast('⬇️ Backup saved');
      } catch (e) { toast('Copy the text in the box to keep a backup'); }
    };
    $('#pcShow').onclick = () => { $('#pcText').value = Progress.exportJSON(); $('#pcText').select(); };
    $('#pcImportBtn').onclick = () => $('#pcFile').click();
    $('#pcFile').onchange = (e) => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => doImport(r.result);
      r.readAsText(f);
    };
    $('#pcLoadText').onclick = () => doImport($('#pcText').value);
    let resetArmed = false;
    $('#pcReset').onclick = (e) => {
      if (!resetArmed) { resetArmed = true; e.target.textContent = '⚠️ Tap again to really reset'; setTimeout(() => { resetArmed = false; e.target.textContent = '🗑️ Reset all progress'; }, 4000); return; }
      Progress.reset(); toast('Progress reset'); close(); showMap();
    };
    function doImport(text) {
      try { Progress.importJSON(text); toast('✅ Backup loaded'); close(); showMap(); }
      catch (err) { toast('😕 ' + err.message); }
    }
  }

  /* =====================================================================
   *  small UI helpers
   * ===================================================================== */
  let toastT;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3200);
  }
  function toastBadges(list) {
    (list || []).forEach((b, i) => setTimeout(() => { toast(b.icon + ' New badge: ' + b.name + '!'); Audio.cheer(); }, i * 3400));
    if (list && list.length && st.view === 'map') renderMap();
  }
  function escapeHTML(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

  // Debug / expansion hook: window.SynthLab.App.openMission('m3-1') from the console
  NS.App = { openMission, openSandbox, showMap, state: st };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window.SynthLab = window.SynthLab || {});
